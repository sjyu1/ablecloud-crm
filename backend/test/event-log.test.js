const assert = require("node:assert/strict");
const { test } = require("node:test");
const { BadRequestException, Logger } = require("@nestjs/common");
const { lastValueFrom, of, throwError } = require("rxjs");
const { EventLogInterceptor } = require("../src/event-log/event-log.interceptor");
const { EventLogService } = require("../src/event-log/event-log.service");

function setup({ method = "POST", handler = "createPartner", controller = "PartnerController", params = {}, body = {} } = {}) {
  const events = [];
  const request = {
    method, params, body,
    route: { path: "/partners/:id" },
    originalUrl: "/partners/12?token=secret-token",
    headers: { authorization: "Bearer secret-token", cookie: "secret-cookie" },
    decodedData: { sub: "actor-id", userId: "fallback-id", preferred_username: "관리자" },
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ statusCode: 201 }) }),
    getHandler: () => ({ name: handler }),
    getClass: () => ({ name: controller }),
  };
  const interceptor = new EventLogInterceptor({ record: async (event) => { events.push(event); } });
  return {
    events, request,
    run: (result) => lastValueFrom(interceptor.intercept(context, { handle: () => of(result) })),
    fail: (error) => lastValueFrom(interceptor.intercept(context, { handle: () => throwError(() => error) })),
  };
}

test("records created ID and authenticated actor without changing the response", async () => {
  const { run, events } = setup();
  const result = { id: 12, message: "등록되었습니다." };
  assert.strictEqual(await run(result), result);
  assert.deepEqual(events, [{
    eventType: "create_partner", entityType: "partner", entityId: 12,
    userId: "actor-id", username: "관리자", method: "POST", path: "/partners/:id",
    status: "success", statusCode: 201, details: undefined,
  }]);
});

test("records delete, approval, password and mail actions with their target", async () => {
  for (const [method, handler, controller] of [
    ["DELETE", "deletePartner", "PartnerController"],
    ["PATCH", "approveLicense", "LicenseController"],
    ["POST", "updateUserPassword", "UserController"],
    ["POST", "sendNoticeMail", "NoticeController"],
  ]) {
    const { run, events } = setup({ method, handler, controller, params: { id: "target" } });
    await run({ message: "완료" });
    assert.equal(events.length, 1);
    assert.equal(events[0].entityId, "target");
    assert.equal(events[0].eventType, handler.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase());
  }
});

test("records failed operations once and preserves the original exception", async () => {
  const { fail, events } = setup({ method: "PATCH", params: { id: "12" } });
  const error = new BadRequestException("잘못된 입력입니다.");
  await assert.rejects(fail(error), (caught) => caught === error);
  assert.equal(events.length, 1);
  assert.equal(events[0].status, "failure");
  assert.equal(events[0].statusCode, 400);
  assert.equal(events[0].entityId, "12");

  const unexpected = setup();
  await assert.rejects(unexpected.fail(new Error("internal secret")));
  assert.equal(unexpected.events[0].statusCode, 500);
  assert.ok(!JSON.stringify(unexpected.events).includes("internal secret"));
});

test("does not log bodies, tokens, cookies, or response credentials", async () => {
  const { run, events } = setup({
    handler: "createUser", controller: "UserController",
    body: { username: "new-user", password: "secret-password", credentials: [{ value: "nested-secret" }] },
  });
  await run({ message: "완료", access_token: "secret-response" });
  assert.equal(events[0].entityId, "new-user");
  assert.ok(!JSON.stringify(events).includes("secret"));
});

test("keeps product version ID and parent business ID distinct", async () => {
  const created = setup({ handler: "addBusinessProductVersion", controller: "BusinessController", params: { id: "12" } });
  await created.run({ id: 34 });
  assert.equal(created.events[0].entityType, "business_product_ver");
  assert.equal(created.events[0].entityId, 34);
  assert.deepEqual(created.events[0].details, { businessId: "12" });

  const removed = setup({ method: "DELETE", handler: "deleteBusinessProductVersion", controller: "BusinessController", params: { id: "12", versionId: "34" } });
  await removed.run({ id: 34 });
  assert.equal(removed.events[0].entityId, "34");
});

test("records list and detail reads without query strings or response bodies", async () => {
  const list = setup({ method: "GET", handler: "getPartners" });
  const result = { items: [{ id: 12, email: "secret-email" }] };
  assert.strictEqual(await list.run(result), result);
  assert.equal(list.events.length, 1);
  assert.equal(list.events[0].eventType, "get_partners");
  assert.equal(list.events[0].method, "GET");
  assert.equal(list.events[0].entityId, undefined);
  assert.ok(!JSON.stringify(list.events).includes("secret"));

  const detail = setup({ method: "GET", handler: "getPartnerDetail", params: { id: "12" } });
  await detail.run({ id: 12 });
  assert.equal(detail.events.length, 1);
  assert.equal(detail.events[0].eventType, "get_partner_detail");
  assert.equal(detail.events[0].entityId, "12");
});

test("skips health checks, HEAD and OPTIONS requests", async () => {
  for (const [method, path] of [["GET", "/health"], ["GET", "/"], ["HEAD", "/partners"], ["OPTIONS", "/partners"]]) {
    const { run, request, events } = setup({ method });
    request.route.path = path;
    assert.deepEqual(await run({ status: "ok" }), { status: "ok" });
    assert.deepEqual(events, []);
  }
});

test("stores Unicode and quotes as SQL-safe literals", async () => {
  const queries = [];
  const service = new EventLogService({ runMysqlQuery: async (query) => { queries.push(query); } });
  const username = "관리자'\\; DROP TABLE event_log; -- 😀";
  await service.record({
    eventType: "create_partner", entityType: "partner", entityId: 12,
    username, method: "POST", path: "/partners", status: "success", statusCode: 201,
  });
  assert.match(queries[0], /INSERT INTO event_log/);
  assert.ok(!queries[0].includes(username));
  assert.ok(queries[0].includes(Buffer.from(username).toString("hex")));
});

test("database logging failures preserve successful and failed business responses", async (t) => {
  const logger = t.mock.method(Logger.prototype, "error", () => {});
  const service = new EventLogService({ runMysqlQuery: async () => { throw new Error("SQL contains secret"); } });
  const context = {
    switchToHttp: () => ({
      getRequest: () => ({ method: "POST", params: {}, route: { path: "/partners" } }),
      getResponse: () => ({ statusCode: 201 }),
    }),
    getHandler: () => ({ name: "createPartner" }),
    getClass: () => ({ name: "PartnerController" }),
  };
  const interceptor = new EventLogInterceptor(service);
  const result = { id: 12 };
  assert.strictEqual(await lastValueFrom(interceptor.intercept(context, { handle: () => of(result) })), result);
  const error = new BadRequestException("invalid");
  await assert.rejects(lastValueFrom(interceptor.intercept(context, { handle: () => throwError(() => error) })), (caught) => caught === error);
  assert.equal(logger.mock.callCount(), 2);
  assert.ok(!JSON.stringify(logger.mock.calls).includes("SQL contains secret"));
});

test("reports storage failure reasons without exposing SQL or database details", async (t) => {
  const logger = t.mock.method(Logger.prototype, "error", () => {});
  for (const [error, expected] of [
    [{ stderr: "ERROR 1146 (42S02): Table 'private-db.event_log' doesn't exist\nINSERT secret" }, /MySQL 1146\/42S02.*테이블이 없습니다/],
    [{ stderr: "ERROR 1054 (42S22): Unknown column 'secret'" }, /컬럼.*일치하지 않습니다/],
    [{ stderr: "ERROR 1142 (42000): INSERT denied to user 'secret'" }, /INSERT 권한/],
    [{ stderr: "ERROR 2003 (HY000): Can't connect to server 'secret'" }, /DB 서버에 연결/],
    [{ code: "ENOENT", message: "secret" }, /mysql 실행 파일/],
  ]) {
    const service = new EventLogService({ runMysqlQuery: async () => { throw error; } });
    await service.record({
      eventType: "create_partner", entityType: "partner", method: "POST",
      path: "/partners", status: "success", statusCode: 201,
    });
    const message = logger.mock.calls.at(-1).arguments[0];
    assert.match(message, expected);
    assert.ok(!message.includes("secret"));
    assert.ok(!message.includes("private-db"));
  }
});

test("AppModule automatically logs controller requests through the real Nest pipeline", async (t) => {
  const { Test } = require("@nestjs/testing");
  const { IncomingMessage, ServerResponse } = require("node:http");
  const { Duplex } = require("node:stream");
  const { AppModule } = require("../src/app.module");
  const { AuthGuard } = require("../src/auth/auth.guard");
  const { DatabaseService } = require("../src/database/database.service");
  const { BusinessService } = require("../src/business/business.service");
  const { PartnerService } = require("../src/partner/partner.service");
  const { CustomerService } = require("../src/customer/customer.service");
  const queries = [];
  t.mock.method(AuthGuard.prototype, "canActivate", (context) => {
    context.switchToHttp().getRequest().decodedData = { sub: "actor-id", preferred_username: "관리자" };
    return true;
  });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(DatabaseService).useValue({ runMysqlQuery: async (query) => { queries.push(query); return ""; } })
    .overrideProvider(BusinessService).useValue({
      createBusiness: async () => ({ id: 42 }),
      getBusinesses: async () => ({ items: [] }),
    })
    .overrideProvider(PartnerService).useValue({
      updatePartner: async () => ({ id: 12 }),
      getPartnerDetail: async () => ({ id: 12 }),
    })
    .overrideProvider(CustomerService).useValue({ deleteCustomer: async () => { throw new BadRequestException("invalid"); } })
    .compile();
  const app = module.createNestApplication(undefined, { logger: false });
  try {
    await app.init();
    assert.equal(queries.length, 0, "starting the application must not create tables");
    for (const [method, url, status, eventType] of [
      ["POST", "/businesses", 201, "create_business"],
      ["PATCH", "/partners/12", 200, "update_partner"],
      ["DELETE", "/customers/12", 400, "delete_customer"],
      ["GET", "/businesses", 200, "get_businesses"],
      ["GET", "/partners/12", 200, "get_partner_detail"],
    ]) {
      // Exercise Express and Nest without opening a socket or accessing real services.
      const socket = new Duplex({ read() {}, write(chunk, encoding, callback) { callback(); } });
      const request = new IncomingMessage(socket);
      request.method = method;
      request.url = url;
      request.headers = {};
      const response = new ServerResponse(request);
      let timer;
      try {
        await new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(new Error("controller request timed out")), 3000);
          response.end = function () { resolve(); return this; };
          app.getHttpAdapter().getInstance()(request, response);
          request.push(null);
        });
        assert.equal(response.statusCode, status);
        assert.match(queries.at(-1), /INSERT INTO event_log/);
        assert.ok(queries.at(-1).includes(Buffer.from(eventType).toString("hex")));
        assert.ok(queries.at(-1).includes(Buffer.from("actor-id").toString("hex")));
      } finally {
        clearTimeout(timer);
        socket.destroy();
      }
    }
    assert.equal(queries.length, 5, "each request must produce exactly one INSERT");
  } finally {
    await app.close();
  }
});
