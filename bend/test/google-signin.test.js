const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");
const dotenv = require("dotenv");
const express = require("express");
const sql = require("mssql");
const { GOOGLE_LINK_COOKIE, GOOGLE_STATE_COOKIE, googleReturnPath } = require("../utils/googleOAuth");

const STORE = "https://store.example.test";
const CHECKOUT = "/checkout?step=shipping#details";
const PASSWORD = "test-password-only";

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "google-sign-in-test-key";
process.env.FRONTEND_URL = STORE;
process.env.GOOGLE_REDIRECT_URI = STORE + "/api/auth/google/callback";
process.env.GOOGLE_CLIENT_ID = "test-google-client";
process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";

const dotenvMock = test.mock.method(dotenv, "config", () => ({}));
const dashboardPath = require.resolve("../routes/dashboardRoute");
require.cache[dashboardPath] = { exports: express.Router() };
const db = require("../utils/dbConnection");
const sessions = require("../utils/sessionSecurity");
const mail = require("../utils/customerEmailAutomation");

let fixture;
test.mock.method(db, "getPool", async () => ({
  request: () => request(fixture),
  transaction: () => new TestTransaction(),
}));
test.mock.method(sessions, "issueSession", async (_pool, payload) => {
  fixture.sessions.push(payload);
  return { token: "test-session" };
});
test.mock.method(mail, "queueJourneyEvent", async () => ({ schemaAvailable: true }));
test.mock.method(mail, "runCustomerEmailAutomationOnce", async () => {});
class TestTransaction {
  async begin(isolation) {
    assert.equal(isolation, sql.ISOLATION_LEVEL.SERIALIZABLE);
    this.data = structuredClone(fixture);
  }

  request() {
    return request(this.data);
  }

  async commit() {
    Object.assign(fixture, this.data);
  }

  async rollback() {}
}

const router = require("../routes/homeroute");
dotenvMock.mock.restore();
delete require.cache[dashboardPath];

function request(data) {
  const inputs = {};
  return {
    input(name, _type, value) {
      inputs[name] = value;
      return this;
    },
    async query(statement) {
      if (statement.includes("INFORMATION_SCHEMA.COLUMNS")) return { recordset: [] };
      if (statement.includes("FROM [Security].[GoogleIdentities] g")) {
        const link = data.links.find((row) => row.GoogleSubject === inputs.Subject);
        return { recordset: data.users.filter((row) => row.UserID === link?.UserId) };
      }
      if (statement.includes("FROM [Security].[GoogleIdentities]")) {
        return { recordset: data.links.filter((row) => row.UserId === inputs.UserId || row.GoogleSubject === inputs.Subject) };
      }
      if (statement.includes("SELECT TOP (2)") || statement.includes("SELECT TOP 1 * FROM User_tbl WHERE Email")) {
        return { recordset: data.users.filter((row) => row.Email === inputs.Email) };
      }
      if (statement.includes("INSERT INTO dbo.User_tbl")) {
        data.users.push({ UserID: data.users.length + 1, Email: inputs.Email, Role: "customer", PasswordHash: inputs.PasswordHash });
        return { recordset: [] };
      }
      if (statement.includes("INSERT INTO [Security].[GoogleIdentities]")) {
        if (data.failLink) throw new Error("Test link write failure");
        data.links.push({ UserId: inputs.UserId, GoogleSubject: inputs.Subject });
        return { recordset: [] };
      }
      if (/UPDATE (?:dbo\.)?User_tbl SET LastLogin/.test(statement)) return { recordset: [] };
      assert.fail("Unexpected database statement " + statement);
    },
  };
}

function resetFixture(users = [], links = []) {
  fixture = { users, links, sessions: [] };
}

async function handle(path, req = {}) {
  const route = router.stack.find((layer) => layer.route?.path === path).route;
  const res = {
    cookies: {},
    cleared: [],
    cookie(name, value) { this.cookies[name] = value; },
    clearCookie(name) { this.cleared.push(name); },
    redirect(status, location) { this.statusCode = status; this.location = location; },
    status(status) { this.statusCode = status; return this; },
    json(body) { this.body = body; },
  };
  await route.stack[0].handle({ query: {}, cookies: {}, ...req }, res);
  return res;
}

async function startGoogle() {
  const start = await handle("/api/auth/google", { query: { next: CHECKOUT } });
  const authorize = new URL(start.location);
  assert.equal(authorize.origin, "https://accounts.google.com");
  assert.equal(authorize.searchParams.get("code_challenge_method"), "S256");
  return {
    query: { code: "test-code", state: authorize.searchParams.get("state") },
    cookies: { [GOOGLE_STATE_COOKIE]: start.cookies[GOOGLE_STATE_COOKIE] },
  };
}

function stubGoogle(t, sub, email) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://oauth2.googleapis.com/token") {
      assert.equal(options.body.get("redirect_uri"), process.env.GOOGLE_REDIRECT_URI);
      assert.ok(options.body.get("code_verifier"));
      return Response.json({ access_token: "test-google-access" });
    }
    assert.equal(url, "https://openidconnect.googleapis.com/v1/userinfo");
    assert.equal(options.headers.Authorization, "Bearer test-google-access");
    return Response.json({ sub, email, email_verified: true });
  });
}

test("Google start reports missing setup and preserves the checkout destination", async (t) => {
  const previous = process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_CLIENT_SECRET;
  t.after(() => { process.env.GOOGLE_CLIENT_SECRET = previous; });

  const response = await handle("/api/auth/google", { query: { next: CHECKOUT } });
  const destination = new URL(response.location, STORE);
  assert.equal(response.statusCode, 302);
  assert.equal(destination.pathname, "/signin");
  assert.equal(destination.searchParams.get("error"), "google_unavailable");
  assert.equal(destination.searchParams.get("next"), CHECKOUT);
});

test("Google callback displays cancellation and provider errors separately", async () => {
  for (const [error, code] of [["access_denied", "google_cancelled"], ["server_error", "google_unavailable"]]) {
    const req = await startGoogle();
    const response = await handle("/api/auth/google/callback", { ...req, query: { state: req.query.state, error } });
    const destination = new URL(response.location, STORE);
    assert.equal(destination.searchParams.get("error"), code);
    assert.equal(destination.searchParams.get("next"), CHECKOUT);
    assert.ok(response.cleared.includes(GOOGLE_STATE_COOKIE));
  }
});

test("a matching email requires the existing Viva password before Google is linked", async (t) => {
  const email = "customer@example.test";
  const hash = await bcrypt.hash(PASSWORD, 4);
  resetFixture([{ UserID: 1, Email: email, Role: "customer", PasswordHash: hash }]);
  stubGoogle(t, "test-subject", email);

  const response = await handle("/api/auth/google/callback", await startGoogle());
  assert.equal(new URL(response.location, STORE).searchParams.get("error"), "google_link_required");
  assert.equal(fixture.sessions.length, 0);
  assert.equal(fixture.links.length, 0);
  const cookies = { [GOOGLE_LINK_COOKIE]: response.cookies[GOOGLE_LINK_COOKIE] };

  const wrong = await handle("/api/login", { cookies, body: { email, password: "incorrect", expectedRole: "user", linkGoogle: true } });
  assert.equal(wrong.statusCode, 401);
  assert.equal(fixture.links.length, 0);

  const correct = await handle("/api/login", { cookies, body: { email, password: PASSWORD, expectedRole: "user", linkGoogle: true } });
  assert.equal(correct.statusCode, 200);
  assert.ok(correct.cleared.includes(GOOGLE_LINK_COOKIE));
  assert.deepEqual(fixture.links, [{ UserId: 1, GoogleSubject: "test-subject" }]);
});

test("a linked Google subject keeps the original customer and returns to checkout", async (t) => {
  const storedEmail = "store-email@example.test";
  resetFixture([{ UserID: 1, Email: storedEmail, Role: "customer" }], [{ UserId: 1, GoogleSubject: "linked-subject" }]);
  stubGoogle(t, "linked-subject", "changed-google-email@example.test");

  const response = await handle("/api/auth/google/callback", await startGoogle());
  assert.equal(response.statusCode, 302);
  assert.equal(response.location, CHECKOUT);
  assert.equal(response.cookies.viva_customer_token, "test-session");
  assert.deepEqual(fixture.sessions, [{ sub: 1, email: storedEmail, role: "customer" }]);
});

test("a new Viva customer and Google identity are saved together", async (t) => {
  resetFixture();
  stubGoogle(t, "new-subject", "new-customer@example.test");

  const response = await handle("/api/auth/google/callback", await startGoogle());
  assert.equal(response.location, CHECKOUT);
  assert.equal(fixture.users.length, 1);
  assert.deepEqual(fixture.links, [{ UserId: 1, GoogleSubject: "new-subject" }]);
  assert.equal(fixture.sessions.length, 1);
});

test("a failed Google identity write rolls back new customer creation", async (t) => {
  resetFixture();
  fixture.failLink = true;
  stubGoogle(t, "new-subject", "new-customer@example.test");
  t.mock.method(console, "error", () => {});

  const response = await handle("/api/auth/google/callback", await startGoogle());
  assert.equal(new URL(response.location, STORE).searchParams.get("error"), "google_signin_failed");
  assert.equal(fixture.users.length, 0);
  assert.equal(fixture.sessions.length, 0);
});

test("Google sign-in keeps staff accounts on the admin sign-in path", async (t) => {
  const email = "staff@example.test";
  resetFixture([{ UserID: 1, Email: email, Role: "admin" }], [{ UserId: 1, GoogleSubject: "staff-subject" }]);
  stubGoogle(t, "staff-subject", email);

  const response = await handle("/api/auth/google/callback", await startGoogle());
  assert.equal(new URL(response.location, STORE).searchParams.get("error"), "google_admin_not_allowed");
  assert.equal(fixture.sessions.length, 0);
});

test("Google checkout redirects accept only storefront paths", () => {
  assert.equal(googleReturnPath(CHECKOUT), CHECKOUT);
  for (const value of ["https://other.example.test", "//other.example.test", "/\\other.example.test", "/checkout/..//other.example.test"]) {
    assert.equal(googleReturnPath(value), null);
  }
});
