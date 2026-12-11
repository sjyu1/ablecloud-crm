export default async function handler(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ message: "Method not allowed" });
  }

  const token = req.cookies?.token || "";
  const authorization = req.headers?.authorization || (token ? `Bearer ${token}` : "");
  const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    if (authorization) {
      const response = await fetch(`${apiBaseUrl.replace(/\/$/, "")}/logout`, {
        method: "POST",
        headers: { authorization },
        signal: controller.signal,
      });
      if (!response.ok) {
        console.error(`[auth/logout] backend request failed: status=${response.status}`);
      }
    }
  } catch {
    console.error("[auth/logout] backend request failed");
  } finally {
    clearTimeout(timeout);
  }

  const expiredCookies = [
    "token=; Path=/; Max-Age=0; SameSite=Lax",
    "username=; Path=/; Max-Age=0; SameSite=Lax",
    "role=; Path=/; Max-Age=0; SameSite=Lax",
  ];

  res.setHeader("Set-Cookie", expiredCookies);
  if (req.method === "POST") {
    return res.status(200).json({ message: "로그아웃되었습니다." });
  }
  res.writeHead(302, {
    Location: "/login",
  });
  res.end();
}
