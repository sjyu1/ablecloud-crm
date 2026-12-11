import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

const setupCookie = "otp_setup_status";
const setupCookieAge = 600;

function signSetupStatus(payload, secret) {
  return createHmac("sha256", secret).update(`otp-setup-status:${payload}`).digest("base64url");
}

function readSetupSubject(ticket, username, token, secret) {
  const [payload, signature, ...extra] = (ticket || "").split(".");
  if (!payload || !signature || extra.length || !secret) {
    return null;
  }

  const expected = Buffer.from(signSetupStatus(payload, secret));
  const received = Buffer.from(signature);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return null;
  }

  try {
    const setup = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (
      setup.username === username &&
      setup.tokenHash === createHash("sha256").update(token).digest("base64url") &&
      setup.expiresAt > Date.now()
    ) {
      return setup.sub;
    }
  } catch {
    return null;
  }
  return null;
}

async function checkSetupCompletion(req, res, username, token) {
  const secret = process.env.CLIENT_SECRET;
  const sub = readSetupSubject(req.cookies?.[setupCookie], username, token, secret);
  if (!sub) {
    return res.status(401).end();
  }

  // Keycloak can revoke the CRM login token when the user signs out of other devices at setup.
  try {
    const base = process.env.KEYCLOAK_API_URL.replace(/\/+$/, "");
    const realm = encodeURIComponent(process.env.KEYCLOAK_REALM);
    const response = await fetch(`${base}/realms/${realm}/protocol/openid-connect/token`, {
      method: "POST",
      body: new URLSearchParams({
        client_id: process.env.CLIENT_ID,
        client_secret: secret,
        grant_type: "client_credentials",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return res.status(502).end();
    }
    const { access_token: accessToken } = await response.json();
    if (!accessToken) {
      return res.status(502).end();
    }

    const credentialsResponse = await fetch(`${base}/admin/realms/${realm}/users/${encodeURIComponent(sub)}/credentials`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!credentialsResponse.ok) {
      return res.status(502).end();
    }
    const credentials = await credentialsResponse.json();
    return res.status(200).json({ complete: credentials.some((credential) => credential?.type === "otp") });
  } catch {
    return res.status(502).end();
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).end();
  }

  const checkingStatus = req.method === "GET";
  let crmOrigin;
  if (checkingStatus) {
    if (!["status", "completion"].includes(req.query.action)) {
      res.setHeader("Allow", "POST");
      return res.status(405).end();
    }
  } else {
    try {
      crmOrigin = new URL(req.headers.origin);
      const fetchSite = req.headers["sec-fetch-site"];
      if (
        crmOrigin.host !== req.headers.host ||
        !["http:", "https:"].includes(crmOrigin.protocol) ||
        (fetchSite && fetchSite !== "same-origin")
      ) {
        return res.status(403).send("CRM 화면에서 OTP 설정을 요청해 주세요.");
      }
    } catch {
      return res.status(403).send("CRM 화면에서 OTP 설정을 요청해 주세요.");
    }
  }

  const token = req.cookies?.token;
  if (!token) {
    return res.status(401).send("로그인이 필요합니다.");
  }

  const { username } = (checkingStatus ? req.query : req.body) || {};
  if (typeof username !== "string" || !username) {
    return res.status(400).send("사용자 아이디가 필요합니다.");
  }
  if (checkingStatus && req.query.action === "completion") {
    return checkSetupCompletion(req, res, username, token);
  }
  if (checkingStatus) {
    const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    let credentialIds;
    let credentialLabels;
    try {
      const response = await fetch(`${apiBaseUrl.replace(/\/+$/, "")}/users/${encodeURIComponent(username)}/otp-credentials`, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (response.status === 401 || response.status === 403) {
        return res.status(response.status).send("로그인 상태와 사용자 계정을 확인해 주세요.");
      }
      if (!response.ok) {
        throw new Error("OTP credential request failed");
      }
      ({ credentialIds, credentialLabels } = await response.json());
      if (!Array.isArray(credentialIds)) {
        throw new Error("Invalid OTP credentials response");
      }
    } catch {
      return res.status(502).send("OTP 등록 상태를 확인하지 못했습니다.");
    }

    return res.status(200).json({
      hasOtp: credentialIds.length > 0,
      credentials: credentialIds.map((id) => ({ id, label: credentialLabels?.[id] || "" })),
    });
  }

  const keycloakApiUrl = process.env.KEYCLOAK_API_URL;
  const keycloakBrowserUrl = process.env.KEYCLOAK_BROWSER_URL || keycloakApiUrl;
  const keycloakRealm = process.env.KEYCLOAK_REALM;

  if (!keycloakApiUrl || !keycloakRealm) {
    return res.status(500).send("Keycloak 환경변수가 설정되지 않았습니다.");
  }

  const realmPath = `/realms/${encodeURIComponent(keycloakRealm)}`;
  const realmUrl = `${keycloakApiUrl.replace(/\/+$/, "")}${realmPath}`;
  const browserRealmUrl = `${keycloakBrowserUrl.replace(/\/+$/, "")}${realmPath}`;
  let authorizationUrl;

  try {
    authorizationUrl = new URL(`${browserRealmUrl}/protocol/openid-connect/auth`);
    if (!["http:", "https:"].includes(authorizationUrl.protocol)) {
      throw new Error("Invalid Keycloak URL protocol");
    }
  } catch {
    return res.status(500).send("Keycloak 서버 주소를 확인해 주세요.");
  }

  let userInfo;
  try {
    const response = await fetch(`${realmUrl}/protocol/openid-connect/userinfo`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 401 || response.status === 403) {
      return res.status(401).send("로그인 세션이 만료되었습니다. 다시 로그인해 주세요.");
    }
    if (!response.ok) {
      return res.status(502).send("Keycloak에서 로그인 정보를 확인하지 못했습니다.");
    }
    userInfo = await response.json();
  } catch {
    return res.status(502).send("Keycloak에서 로그인 정보를 확인하지 못했습니다.");
  }

  if (userInfo?.preferred_username !== username) {
    return res.status(403).send("본인 계정의 OTP만 설정할 수 있습니다.");
  }

  const crmLoginId = req.cookies?.username?.trim();
  const isOwnLoginId = crmLoginId && [userInfo.preferred_username, userInfo.email].some(
    (identifier) => typeof identifier === "string" && identifier.toLowerCase() === crmLoginId.toLowerCase()
  );

  // The account console can start its own login after the action. This request does not redeem the code.
  const codeChallenge = createHash("sha256").update(randomBytes(32).toString("base64url")).digest("base64url");
  authorizationUrl.search = new URLSearchParams({
    client_id: "account-console",
    redirect_uri: `${browserRealmUrl}/account/account-security/signing-in`,
    response_type: "code",
    response_mode: "query",
    scope: "openid",
    state: randomBytes(32).toString("base64url"),
    prompt: "login",
    login_hint: isOwnLoginId ? crmLoginId : userInfo.preferred_username,
    kc_action: "CONFIGURE_TOTP",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  }).toString();

  const cookies = [];
  const secure = crmOrigin.protocol === "https:" ? "; Secure" : "";
  const clientSecret = process.env.CLIENT_SECRET;
  if (process.env.CLIENT_ID && clientSecret && userInfo.sub) {
    const payload = Buffer.from(JSON.stringify({
      sub: userInfo.sub,
      username,
      tokenHash: createHash("sha256").update(token).digest("base64url"),
      expiresAt: Date.now() + setupCookieAge * 1000,
    })).toString("base64url");
    const ticket = `${payload}.${signSetupStatus(payload, clientSecret)}`;
    cookies.push(`${setupCookie}=${ticket}; Path=/api/auth/configure-otp; Max-Age=${setupCookieAge}; HttpOnly; SameSite=Lax${secure}`);
  }

  // Cookies are scoped to the host and path, so this also works across ports on the same host.
  if (crmOrigin.hostname === authorizationUrl.hostname && crmOrigin.protocol === authorizationUrl.protocol) {
    const path = new URL(`${browserRealmUrl}/`).pathname;
    const sessionCookies = ["KEYCLOAK_IDENTITY", "KEYCLOAK_IDENTITY_LEGACY", "KEYCLOAK_SESSION", "KEYCLOAK_SESSION_LEGACY"];
    cookies.push(...sessionCookies.map((name) => `${name}=; Path=${path}; Max-Age=0; HttpOnly; SameSite=Lax${secure}`));
  }
  if (cookies.length) {
    res.setHeader("Set-Cookie", cookies);
  }
  res.setHeader("Referrer-Policy", "no-referrer");
  return res.redirect(303, authorizationUrl.toString());
}
