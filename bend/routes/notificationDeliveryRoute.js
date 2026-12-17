const express = require("express");
const sql = require("mssql");
const { getPool } = require("../utils/dbConnection");
const { requirePermission } = require("../utils/rbac");
const {
  endpointHash, parsePushSubscription, pushEndpoint, readVapidDetails, removePushSubscription, savePushSubscription,
} = require("../utils/dashboardPush");
const { enqueuePushTest } = require("../utils/notificationDelivery");
const {
  readPreferences, readRules, savePreferences, saveRules, validatePreferenceChange, validateRuleChange,
} = require("../utils/notificationPreferences");

const router = express.Router();
const base = "/api/dashboard/notifications";
const staff = requirePermission("dashboard.view");
const owner = requirePermission("notifications.manage");
const deviceHash = /^[0-9a-f]{64}$/;

function handle(handler) {
  return async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      return await handler(req, res);
    } catch (error) {
      console.warn("Dashboard delivery settings failed:", error.code || "notification_error");
      return res.status(503).json({ error: "Notification delivery settings are unavailable" });
    }
  };
}

function browserLabel(req) {
  const agent = req.headers["user-agent"] || "";
  const browser = /Edg/i.test(agent) ? "Edge" : /Firef|FxiOS/i.test(agent) ? "Firefox"
    : /Chrome|CriOS/i.test(agent) ? "Chrome" : /Safari/i.test(agent) ? "Safari" : "Browser";
  const device = /Android/i.test(agent) ? "Android" : /iPhone|iPad/i.test(agent) ? "iOS"
    : /Windows/i.test(agent) ? "Windows" : /Macintosh/i.test(agent) ? "macOS" : /Linux/i.test(agent) ? "Linux" : "";
  return device ? `${browser} on ${device}` : browser;
}

router.get(`${base}/preferences`, staff, handle(async (req, res) => {
  res.json(await readPreferences(await getPool(), req.dashboardUser.id));
}));

router.patch(`${base}/preferences`, staff, handle(async (req, res) => {
  if (!validatePreferenceChange(req.body)) return res.status(400).json({ error: "Invalid notification preferences" });
  if (req.dashboardUser.role !== "owner" && ["dailySummary", "weeklySummary", "monthlySummary"].some((key) => Object.hasOwn(req.body, key))) {
    return res.status(403).json({ error: "Store summaries require owner access" });
  }
  const preferences = await savePreferences(await getPool(), req.dashboardUser.id, req.body);
  if (!preferences) return res.status(400).json({ error: "Set different start and end times for quiet hours, or clear both" });
  res.json(preferences);
}));

router.get(`${base}/rules`, owner, handle(async (_req, res) => {
  res.json(await readRules(await getPool()));
}));

router.patch(`${base}/rules`, owner, handle(async (req, res) => {
  if (!validateRuleChange(req.body)) return res.status(400).json({ error: "Invalid notification rule thresholds" });
  res.json(await saveRules(await getPool(), req.body));
}));

router.get(`${base}/push`, staff, handle(async (req, res) => {
  const vapid = readVapidDetails();
  const device = req.query.device;
  if (device !== undefined && (typeof device !== "string" || !deviceHash.test(device))) {
    return res.status(400).json({ error: "Invalid push device" });
  }
  const user = req.dashboardUser;
  let subscribed = false;
  if (device && user.jti) {
    const { recordset } = await (await getPool()).request()
      .input("UserId", sql.Int, user.id)
      .input("SessionJti", sql.UniqueIdentifier, user.jti)
      .input("EndpointHash", sql.Char(64), device)
      .input("ApplicationKey", sql.VarChar(87), vapid?.publicKey ?? null)
      .query(`SELECT 1 AS Subscribed FROM dbo.DashboardPushSubscriptions
        WHERE UserId = @UserId AND SessionJti = @SessionJti AND EndpointHash = @EndpointHash
          AND (@ApplicationKey IS NULL OR ApplicationKey = @ApplicationKey)`);
    subscribed = Boolean(recordset[0]);
  }
  res.json({ publicKey: vapid?.publicKey ?? null, subscribed });
}));

router.post(`${base}/push`, staff, handle(async (req, res) => {
  const vapid = readVapidDetails();
  if (!vapid) return res.status(503).json({ error: "Browser push is unavailable" });
  if (!req.dashboardUser.jti) return res.status(409).json({ error: "Sign in again to register this browser" });
  const subscription = parsePushSubscription(req.body?.subscription);
  if (!subscription || req.body?.applicationKey !== vapid.publicKey) {
    return res.status(400).json({ error: "Browser push setup changed or this browser subscription is unsupported" });
  }
  if (!await savePushSubscription(await getPool(), req.dashboardUser, subscription, vapid.publicKey, browserLabel(req))) {
    return res.status(409).json({ error: "Renew this browser subscription and try again" });
  }
  res.status(204).end();
}));

router.post(`${base}/push/renew`, staff, handle(async (req, res) => {
  const vapid = readVapidDetails();
  if (!vapid) return res.status(503).json({ error: "Browser push is unavailable" });
  const previous = pushEndpoint(req.body?.previousEndpoint);
  const subscription = parsePushSubscription(req.body?.subscription);
  if (!previous || !subscription || !req.dashboardUser.jti) {
    return res.status(400).json({ error: "Invalid browser renewal" });
  }
  const user = req.dashboardUser;
  const tx = new sql.Transaction(await getPool());
  await tx.begin();
  try {
    const { recordset } = await tx.request()
      .input("UserId", sql.Int, user.id)
      .input("SessionJti", sql.UniqueIdentifier, user.jti)
      .input("EndpointHash", sql.Char(64), endpointHash(previous))
      .input("ApplicationKey", sql.VarChar(87), vapid.publicKey)
      .query(`SELECT DeviceLabel FROM dbo.DashboardPushSubscriptions WITH (UPDLOCK, HOLDLOCK)
        WHERE UserId = @UserId AND SessionJti = @SessionJti AND EndpointHash = @EndpointHash
          AND ApplicationKey = @ApplicationKey`);
    if (!recordset[0] || !await savePushSubscription(tx, user, subscription, vapid.publicKey, recordset[0].DeviceLabel)) {
      await tx.rollback();
      return res.status(409).json({ error: "Enable push again to renew this browser" });
    }
    if (previous !== subscription.endpoint) await removePushSubscription(tx, user.id, previous);
    await tx.commit();
    return res.status(204).end();
  } catch (error) {
    await tx.rollback().catch(() => {});
    throw error;
  }
}));

router.delete(`${base}/push`, staff, handle(async (req, res) => {
  const endpoint = pushEndpoint(req.body?.endpoint);
  if (!endpoint) return res.status(400).json({ error: "Invalid browser push subscription" });
  await removePushSubscription(await getPool(), req.dashboardUser.id, endpoint);
  res.status(204).end();
}));

router.get(`${base}/devices`, staff, handle(async (req, res) => {
  const user = req.dashboardUser;
  const { recordset } = await (await getPool()).request()
    .input("UserId", sql.Int, user.id)
    .input("SessionJti", sql.UniqueIdentifier, user.jti || null)
    .query(`SELECT TOP (50) s.EndpointHash AS id, s.DeviceLabel AS label, s.UpdatedAt AS updatedAt,
      CONVERT(BIT, CASE WHEN s.SessionJti = @SessionJti THEN 1 ELSE 0 END) AS currentSession,
      CONVERT(BIT, CASE WHEN a.revoked_at IS NULL AND a.expires_at > SYSUTCDATETIME() THEN 1 ELSE 0 END) AS active
      FROM dbo.DashboardPushSubscriptions s
      LEFT JOIN [Security].[AuthSessions] a ON a.jti = s.SessionJti AND a.user_id = s.UserId
      WHERE s.UserId = @UserId ORDER BY s.UpdatedAt DESC, s.EndpointHash`);
  res.json({ devices: recordset });
}));

router.delete(`${base}/devices/:deviceId`, staff, handle(async (req, res) => {
  if (!deviceHash.test(req.params.deviceId)) return res.status(400).json({ error: "Invalid push device" });
  await (await getPool()).request().input("UserId", sql.Int, req.dashboardUser.id)
    .input("EndpointHash", sql.Char(64), req.params.deviceId)
    .query("DELETE FROM dbo.DashboardPushSubscriptions WHERE UserId = @UserId AND EndpointHash = @EndpointHash");
  res.status(204).end();
}));

router.post(`${base}/push/test`, staff, handle(async (req, res) => {
  const vapid = readVapidDetails();
  if (!vapid || process.env.DASHBOARD_NOTIFICATION_WORKER_ENABLED === "false") {
    return res.status(503).json({ error: "Browser push is unavailable" });
  }
  const endpoint = pushEndpoint(req.body?.endpoint);
  const user = req.dashboardUser;
  if (!endpoint || !user.jti) return res.status(400).json({ error: "Enable push on this browser first" });
  const pool = await getPool();
  if (!(await readPreferences(pool, user.id)).pushEnabled) {
    return res.status(409).json({ error: "Enable browser push in your delivery preferences first" });
  }
  if (!await enqueuePushTest(pool, user, endpoint, vapid.publicKey)) {
    return res.status(409).json({ error: "Register this browser or wait one minute between test alerts" });
  }
  res.status(202).json({ queued: true });
}));

module.exports = router;
