const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const test = require("node:test");
const webPush = require("web-push");
const { endpointHash, parsePushSubscription, pushEndpoint, readVapidDetails } = require("../utils/dashboardPush");

function browserSubscription(endpoint = "https://fcm.googleapis.com/fcm/send/test-device") {
  return { endpoint, keys: { p256dh: webPush.generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") } };
}

test("dashboard push requires a supported HTTPS service and valid browser keys", () => {
  const subscription = browserSubscription();
  assert.deepEqual(parsePushSubscription(subscription), subscription);
  for (const endpoint of [
    "https://updates.push.services.mozilla.com/wpush/v2/device",
    "https://web.push.apple.com/device",
    "https://wns2.notify.windows.com/w/?token=device",
  ]) assert.equal(pushEndpoint(endpoint), endpoint);
  for (const endpoint of [
    "http://fcm.googleapis.com/fcm/send/device",
    "https://fcm.googleapis.com:444/fcm/send/device",
    "https://user:password@fcm.googleapis.com/fcm/send/device",
    "https://example.com/notification",
    "https://web.push.apple.com.example.com/device",
    "https://localhost/device",
  ]) assert.equal(parsePushSubscription({ ...subscription, endpoint }), null);
  assert.equal(parsePushSubscription({ ...subscription, keys: { ...subscription.keys, auth: "bad" } }), null);
  assert.equal(parsePushSubscription({ ...subscription, keys: { ...subscription.keys, p256dh: Buffer.alloc(65).toString("base64url") } }), null);
});

test("dashboard push configuration requires a matching VAPID key pair", () => {
  const keys = webPush.generateVAPIDKeys();
  const config = {
    DASHBOARD_PUSH_PUBLIC_KEY: keys.publicKey,
    DASHBOARD_PUSH_PRIVATE_KEY: keys.privateKey,
    DASHBOARD_PUSH_SUBJECT: "mailto:owner@example.com",
  };
  assert.deepEqual(readVapidDetails(config), { ...keys, subject: config.DASHBOARD_PUSH_SUBJECT });
  assert.equal(readVapidDetails({ ...config, DASHBOARD_PUSH_PRIVATE_KEY: webPush.generateVAPIDKeys().privateKey }), null);
  assert.equal(readVapidDetails({ ...config, DASHBOARD_PUSH_SUBJECT: "https://localhost" }), null);
  assert.equal(readVapidDetails({}), null);
});

const { processDelivery, providerOutcome } = require("../utils/notificationDelivery");
const { DEFAULT_PREFERENCES, pushDecision } = require("../utils/notificationPreferences");

test("a revoked binding skips delivery and an expired endpoint is removed by row version", async (t) => {
  const subscription = browserSubscription();
  const row = {
    Role: "owner", Priority: 0, Endpoint: subscription.endpoint,
    EndpointHash: endpointHash(subscription.endpoint), P256dh: subscription.keys.p256dh,
    AuthSecret: subscription.keys.auth, Version: Buffer.alloc(8, 2),
  };
  const vapid = { ...webPush.generateVAPIDKeys(), subject: "mailto:owner@example.com" };
  const commands = [];
  let bound = true;
  const pool = { request() {
    const params = {};
    return {
      input(name, _type, value) { params[name] = value; return this; },
      async query(query) {
        commands.push({ query, params });
        return { recordset: query.includes("SELECT") && bound ? [row] : [] };
      },
    };
  } };
  const send = t.mock.method(webPush, "sendNotification", async (_subscription, payload, options) => {
    assert.deepEqual(JSON.parse(payload), { id: 42, critical: true });
    assert.equal(options.topic, "dashboard-42");
    throw Object.assign(new Error("Gone"), { statusCode: 410 });
  });
  const delivery = { DeliveryId: 1, NotificationId: 42, AttemptCount: 0, CreatedAt: new Date() };
  await processDelivery(pool, delivery, "lease", vapid);
  assert.match(commands[0].query, /a.revoked_at IS NULL/);
  assert.match(commands[0].query, /n.TargetUserId = d.UserId/);
  assert.match(commands[1].query, /WHERE EndpointHash = @EndpointHash AND \[Version\] = @Version/);
  assert.equal(commands[1].params.Version, row.Version);
  assert.equal(commands[2].params.Status, "Expired");

  bound = false;
  await processDelivery(pool, delivery, "lease", vapid);
  assert.equal(send.mock.callCount(), 1);
  assert.equal(commands.at(-1).params.Code, "session_or_device_changed");
});

test("delivery retries honor Retry-After, then record a terminal failure", () => {
  const error = { statusCode: 429, headers: { "retry-after": "200" } };
  assert.deepEqual(providerOutcome(error, 1), { status: "Pending", code: "429", delay: 200 });
  assert.deepEqual(providerOutcome(error, 6), { status: "Dead", code: "429" });
  assert.deepEqual(providerOutcome({ statusCode: 403 }, 1), { status: "Dead", code: "403" });
});

test("quiet hours honor the device owner's timezone and critical override", () => {
  const now = new Date("2026-12-17T04:00:00Z");
  const prefs = { ...DEFAULT_PREFERENCES, timezone: "America/New_York", quietStart: "22:00", quietEnd: "06:00" };
  assert.equal(pushDecision(prefs, { priority: 1 }, now), "quiet_hours");
  assert.equal(pushDecision(prefs, { priority: 0 }, now), "send");
  assert.equal(pushDecision({ ...prefs, criticalOverride: false }, { priority: 0 }, now), "quiet_hours");
  assert.equal(pushDecision({ ...prefs, pushEnabled: false }, { priority: 0 }, now), "disabled");
});
