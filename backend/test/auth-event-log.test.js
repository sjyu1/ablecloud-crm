const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Test } = require("@nestjs/testing");
const { IncomingMessage, ServerResponse } = require("node:http");
const { Duplex } = require("node:stream");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const ts = require("typescript");
const envModule = require("../src/env");
const { AppModule } = require("../src/app.module");
const { AuthService } = require("../src/auth/auth.service");
const { AuthGuard } = require("../src/auth/auth.guard");
const { EventLogService } = require("../src/event-log/event-log.service");
const { DatabaseService } = require("../src/database/database.service");

const authEnv = {
  KEYCLOAK_API_URL: "http://auth.example", KEYCLOAK_REALM: "crm", CLIENT_ID: "crm",
  CLIENT_SECRET: "secret-client", GRANT_TYPE: "password", SCOPE: "openid profile email",
};

function tokenFor(payload) {
  return `header.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;
}

async function dispatch(app, method, url, body, authorization) {
  const socket = new Duplex({ read() {}, write(chunk, encoding, callback) { callback(); } });
  const request = new IncomingMessage(socket);
  request.method = method;
  request.url = url;
  request.headers = authorization ? { authorization } : {};
  request.body = body;
  const response = new ServerResponse(request);
  let timer;
  try {
    return await new Promise((resolveResponse, reject) => {
      timer = setTimeout(() => reject(new Error("controller request timed out")), 3000);
      response.end = function (data) {
        resolveResponse({ status: this.statusCode, body: JSON.parse(String(data)) });
        return this;
      };
      app.getHttpAdapter().getInstance()(request, response);
      request.push(null);
    });
  } finally {
    clearTimeout(timer);
    socket.destroy();
  }
}

test("login preserves tokens, expiry and realm/client roles returned by Keycloak", async (t) => {
  t.mock.method(envModule, "getEnv", () => authEnv);
  for (const roleClaims of [
    { realm_access: { roles: ["Admin"] } },
    { resource_access: { crm: { roles: ["Admin"] } } },
    {},
  ]) {
    const token = tokenFor({ sub: "user-id", preferred_username: "alice", ...roleClaims });
    const service = new AuthService();
    t.mock.method(service, "requestForm", async () => ({
      access_token: token, refresh_token: "secret-refresh", expires_in: 300,
    }));
    const result = await service.login("alice", "secret-password");
    assert.equal(result.token, token);
    assert.equal(result.refreshToken, "secret-refresh");
    assert.equal(result.expiresIn, 300);
    assert.deepEqual(result.user, {
      id: "user-id", username: "alice", role: Object.keys(roleClaims).length ? "admin" : "user",
    });
  }
});

test("login success/failure and authenticated logout produce one safe event each", async (t) => {
  t.mock.method(envModule, "getEnv", () => authEnv);
  const token = tokenFor({ sub: "user-id", preferred_username: "alice" });
  t.mock.method(AuthService.prototype, "requestForm", async (url, form) => {
    if (form.password !== "secret-password") throw new Error("invalid credentials");
    return { access_token: token, refresh_token: "secret-refresh", expires_in: 300 };
  });
  t.mock.method(AuthGuard.prototype, "getUserInfo", async () => ({ sub: "user-id", preferred_username: "alice" }));
  const queries = [];
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DatabaseService).useValue({ runMysqlQuery: async (query) => { queries.push(query); return ""; } })
    .compile();
  const app = module.createNestApplication(undefined, { logger: false });
  const events = [];
  const logService = app.get(EventLogService);
  const record = logService.record.bind(logService);
  t.mock.method(logService, "record", (event) => { events.push(event); return record(event); });
  try {
    await app.init();
    const loggedIn = await dispatch(app, "POST", "/login", { username: "alice", password: "secret-password" });
    assert.equal(loggedIn.status, 200);
    assert.equal(loggedIn.body.token, token);
    assert.deepEqual(events[0], {
      eventType: "login", entityType: "auth", entityId: "user-id", userId: "user-id", username: "alice",
      method: "POST", path: "/login", status: "success", statusCode: 200, details: undefined,
    });

    const rejected = await dispatch(app, "POST", "/login", { username: "attempted-user", password: "secret-wrong" });
    assert.equal(rejected.status, 401);
    assert.equal(events[1].eventType, "login");
    assert.equal(events[1].status, "failure");
    assert.equal(events[1].username, "attempted-user");
    assert.equal(events[1].userId, undefined);

    const loggedOut = await dispatch(app, "POST", "/logout", {}, `Bearer ${token}`);
    assert.equal(loggedOut.status, 200);
    assert.equal(events[2].eventType, "logout");
    assert.equal(events[2].userId, "user-id");
    assert.equal(events[2].username, "alice");
    assert.equal(events[2].status, "success");
    assert.equal(queries.length, 3);
    assert.ok(queries.every((query) => query.includes("INSERT INTO event_log")));
    assert.ok(!JSON.stringify(events).includes("secret"));
    assert.ok(!JSON.stringify(events).includes(token));
    assert.equal((await dispatch(app, "POST", "/logout", {})).status, 401);
    assert.equal(events.length, 3, "unauthenticated requests must not impersonate logout events");
  } finally {
    await app.close();
  }
});

function loadFrontendHandler(path) {
  const source = readFileSync(resolve(__dirname, "../../frontend/pages/api", path), "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
  const exports = {};
  new Function("exports", compiled.outputText)(exports);
  return exports.default;
}

function responseMock() {
  return {
    headers: {}, statusCode: 200,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    writeHead(code, headers) { this.statusCode = code; Object.assign(this.headers, headers); },
    end() { this.ended = true; },
  };
}

test("frontend login forwards credentials to the backend and preserves its result", async (t) => {
  const handler = loadFrontendHandler("auth/login.js");
  const result = { token: "secret-token", user: { username: "alice", role: "admin" } };
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.ok(url.endsWith("/login"));
    assert.ok(!url.includes("openid-connect"));
    assert.deepEqual(JSON.parse(options.body), { username: "alice", password: "secret-password" });
    assert.equal(options.method, "POST");
    return { status: 200, json: async () => result };
  });
  const response = responseMock();
  await handler({ method: "POST", body: { username: "alice", password: "secret-password" } }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, result);
  assert.equal(fetch.mock.callCount(), 1);

  fetch.mock.mockImplementation(async () => ({ status: 401, json: async () => ({ message: "invalid" }) }));
  const rejected = responseMock();
  await handler({ method: "POST", body: {} }, rejected);
  assert.equal(rejected.statusCode, 401);
});

test("frontend logout forwards the token before clearing cookies, including on backend failure", async (t) => {
  const handler = loadFrontendHandler("logout.js");
  t.mock.method(console, "error", () => {});
  for (const method of ["POST", "GET"]) {
    const response = responseMock();
    const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
      assert.ok(url.endsWith("/logout"));
      assert.equal(options.method, "POST");
      assert.equal(options.headers.authorization, "Bearer secret-token");
      assert.equal(response.headers["Set-Cookie"], undefined);
      throw new Error("backend unavailable");
    });
    await handler({ method, cookies: { token: "secret-token" }, headers: {} }, response);
    assert.equal(fetch.mock.callCount(), 1);
    assert.equal(response.headers["Set-Cookie"].length, 3);
    assert.equal(response.statusCode, method === "POST" ? 200 : 302);
    if (method === "GET") assert.equal(response.headers.Location, "/login");
    fetch.mock.restore();
  }
});
