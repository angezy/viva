const { createHash, createECDH, ECDH } = require("node:crypto");
const sql = require("mssql");
const webPush = require("web-push");

function isBase64UrlKey(value, length) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const bytes = Buffer.from(value, "base64url");
  return bytes.length === length && bytes.toString("base64url") === value;
}

function readVapidDetails(env = process.env) {
  const publicKey = env.DASHBOARD_PUSH_PUBLIC_KEY?.trim();
  const privateKey = env.DASHBOARD_PUSH_PRIVATE_KEY?.trim();
  const subject = env.DASHBOARD_PUSH_SUBJECT?.trim();
  if (!isBase64UrlKey(publicKey, 65) || !isBase64UrlKey(privateKey, 32) || !/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject || "")) return null;
  try {
    const key = createECDH("prime256v1");
    key.setPrivateKey(Buffer.from(privateKey, "base64url"));
    if (key.getPublicKey().toString("base64url") !== publicKey) return null;
    if (new URL(subject).hostname === "localhost") return null;
    return { publicKey, privateKey, subject };
  } catch {
    return null;
  }
}

function pushEndpoint(value) {
  if (typeof value !== "string" || value.length > 2048 || /[\s\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    const allowedHost = ["fcm.googleapis.com", "updates.push.services.mozilla.com"].includes(url.hostname)
      || url.hostname.endsWith(".push.apple.com")
      || url.hostname.endsWith(".notify.windows.com");
    if (!allowedHost || url.protocol !== "https:" || url.port || url.username || url.password || url.hash || url.pathname === "/") return null;
    return url.href.length <= 2048 ? url.href : null;
  } catch {
    return null;
  }
}

function parsePushSubscription(value) {
  const endpoint = pushEndpoint(value?.endpoint);
  const { p256dh, auth } = value?.keys || {};
  if (!endpoint || !isBase64UrlKey(p256dh, 65) || !isBase64UrlKey(auth, 16)) return null;
  try {
    const key = Buffer.from(p256dh, "base64url");
    if (key[0] !== 4) return null;
    ECDH.convertKey(key, "prime256v1");
    return { endpoint, keys: { p256dh, auth } };
  } catch {
    return null;
  }
}

function endpointHash(endpoint) {
  return createHash("sha256").update(endpoint).digest("hex");
}

async function savePushSubscription(pool, user, subscription, applicationKey, label) {
  const { recordset } = await pool.request()
    .input("EndpointHash", sql.Char(64), endpointHash(subscription.endpoint))
    .input("Endpoint", sql.NVarChar(2048), subscription.endpoint)
    .input("UserId", sql.Int, user.id)
    .input("SessionJti", sql.UniqueIdentifier, user.jti)
    .input("P256dh", sql.VarChar(87), subscription.keys.p256dh)
    .input("AuthSecret", sql.VarChar(22), subscription.keys.auth)
    .input("ApplicationKey", sql.VarChar(87), applicationKey)
    .input("Label", sql.NVarChar(100), label)
    .query(`
      MERGE dbo.DashboardPushSubscriptions WITH (HOLDLOCK) AS target
      USING (SELECT @EndpointHash AS EndpointHash) AS source ON target.EndpointHash = source.EndpointHash
      WHEN MATCHED AND (target.UserId = @UserId OR target.AuthSecret COLLATE Latin1_General_100_BIN2 = @AuthSecret)
        AND (target.SessionJti IS NULL OR target.SessionJti <> @SessionJti OR target.UserId <> @UserId
          OR target.P256dh COLLATE Latin1_General_100_BIN2 <> @P256dh
          OR target.AuthSecret COLLATE Latin1_General_100_BIN2 <> @AuthSecret OR target.ApplicationKey <> @ApplicationKey)
        THEN UPDATE SET UserId = @UserId, SessionJti = @SessionJti, P256dh = @P256dh,
          AuthSecret = @AuthSecret, ApplicationKey = @ApplicationKey, DeviceLabel = @Label, UpdatedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (EndpointHash, Endpoint, UserId, SessionJti, P256dh, AuthSecret, ApplicationKey, DeviceLabel)
        VALUES (@EndpointHash, @Endpoint, @UserId, @SessionJti, @P256dh, @AuthSecret, @ApplicationKey, @Label);
      SELECT 1 AS Bound FROM dbo.DashboardPushSubscriptions
      WHERE EndpointHash = @EndpointHash AND UserId = @UserId AND SessionJti = @SessionJti;
    `);
  return Boolean(recordset[0]);
}

async function removePushSubscription(pool, userId, endpoint) {
  await pool.request()
    .input("UserId", sql.Int, userId)
    .input("EndpointHash", sql.Char(64), endpointHash(endpoint))
    .query("DELETE FROM dbo.DashboardPushSubscriptions WHERE UserId = @UserId AND EndpointHash = @EndpointHash");
}

function sendDashboardPush(subscription, event, vapidDetails) {
  const payload = event.isTest ? { test: true } : { id: event.id, critical: event.priority === 0 };
  const topic = event.isTest ? "dashboard-test" : `dashboard-${event.id}`;
  return webPush.sendNotification(subscription, JSON.stringify(payload), {
    vapidDetails, topic, urgency: event.priority === 0 && !event.isTest ? "high" : "normal",
    TTL: event.isTest ? 120 : 3600, timeout: 5000,
  });
}

module.exports = {
  endpointHash, parsePushSubscription, pushEndpoint, readVapidDetails,
  removePushSubscription, savePushSubscription, sendDashboardPush,
};
