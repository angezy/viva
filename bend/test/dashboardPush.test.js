const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const test = require("node:test");
const webPush = require("web-push");
const { endpointHash, parsePushSubscription, pushEndpoint, readVapidDetails, sendDashboardPush } = require("../utils/dashboardPush");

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

test("push dispatch sends a generic event reference and removes gone subscriptions by row version", async (t) => {
  const keys = webPush.generateVAPIDKeys();
  const env = process.env;
  process.env = {
    ...env,
    DASHBOARD_PUSH_PUBLIC_KEY: keys.publicKey,
    DASHBOARD_PUSH_PRIVATE_KEY: keys.privateKey,
    DASHBOARD_PUSH_SUBJECT: "mailto:owner@example.com",
  };
  t.after(() => { process.env = env; });

  const device = browserSubscription();
  const gone = browserSubscription("https://fcm.googleapis.com/fcm/send/gone");
  const row = ({ endpoint, keys: deviceKeys }) => ({
    Endpoint: endpoint,
    EndpointHash: endpointHash(endpoint),
    P256dh: deviceKeys.p256dh,
    AuthSecret: deviceKeys.auth,
    Version: Buffer.alloc(8, endpoint === gone.endpoint ? 2 : 1),
  });
  const records = [row(device), row(gone)];
  const removed = [];
  const pool = {
    request() {
      const bindings = {};
      return {
        input(name, _type, value) { bindings[name] = value; return this; },
        async query(query) {
          if (query.includes("SELECT")) {
            assert.match(query, /u\.Role[\s\S]*N'owner'/);
            assert.equal(bindings.ApplicationKey, keys.publicKey);
            return { recordset: records };
          }
          assert.match(query, /WHERE EndpointHash = @EndpointHash AND \[Version\] = @Version/);
          removed.push(bindings);
        },
      };
    },
  };
  const sender = t.mock.method(webPush, "sendNotification", async (subscription, payload, options) => {
    assert.deepEqual(JSON.parse(payload), { id: 42 });
    assert.equal(options.vapidDetails.publicKey, keys.publicKey);
    if (subscription.endpoint === gone.endpoint) throw Object.assign(new Error("Gone"), { statusCode: 410 });
  });
  await sendDashboardPush(pool, 42);
  assert.equal(sender.mock.callCount(), 2);
  assert.deepEqual(removed, [{ EndpointHash: records[1].EndpointHash, Version: records[1].Version }]);
});
