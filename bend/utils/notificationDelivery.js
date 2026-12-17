const { randomUUID } = require("node:crypto");
const sql = require("mssql");
const { permissionsForRole, hasPermission } = require("./rbac");
const { endpointHash, parsePushSubscription, readVapidDetails, sendDashboardPush } = require("./dashboardPush");
const { preferencesFromRow, pushDecision } = require("./notificationPreferences");

const MAX_ATTEMPTS = 6;
const LEASE_SECONDS = 120;
const MAX_EVENT_AGE_HOURS = 36;
const adminPermissions = JSON.stringify(permissionsForRole("admin"));

const activeSession = `a.jti = s.SessionJti AND a.user_id = s.UserId
  AND a.revoked_at IS NULL AND a.expires_at > SYSUTCDATETIME()
  AND a.session_role = LOWER(LTRIM(RTRIM(u.Role)))`;

async function fanOut(pool, applicationKey) {
  const transaction = new sql.Transaction(pool);
  await transaction.begin();
  try {
    await transaction.request().input("ApplicationKey", sql.VarChar(87), applicationKey)
      .input("AdminPermissions", sql.NVarChar(sql.MAX), adminPermissions)
      .query(`
        DECLARE @Events TABLE (NotificationId INT, Revision INT, RequiredPermission VARCHAR(60),
          ResolvedAt DATETIME2, LastOccurredAt DATETIME2, TargetUserId INT);
        ;WITH due AS (
          SELECT TOP (100) * FROM dbo.Notifications WITH (UPDLOCK, READPAST, READCOMMITTEDLOCK)
          WHERE PushRevision > 0 AND PushScheduledRevision < PushRevision
          ORDER BY Priority, NotificationId
        )
        UPDATE due SET PushScheduledRevision = PushRevision
        OUTPUT INSERTED.NotificationId, INSERTED.PushRevision, INSERTED.RequiredPermission,
          INSERTED.ResolvedAt, INSERTED.LastOccurredAt, INSERTED.TargetUserId INTO @Events;

        INSERT INTO dbo.DashboardPushDeliveries (NotificationId, PushRevision, UserId, EndpointHash, SubscriptionVersion)
        SELECT n.NotificationId, n.Revision, s.UserId, s.EndpointHash, s.[Version]
        FROM @Events n
        CROSS JOIN dbo.DashboardPushSubscriptions s
        JOIN dbo.User_tbl u ON u.UserID = s.UserId
        JOIN [Security].[AuthSessions] a ON ${activeSession}
        WHERE s.ApplicationKey = @ApplicationKey AND n.ResolvedAt IS NULL
          AND (n.TargetUserId IS NULL OR n.TargetUserId = s.UserId)
          AND n.LastOccurredAt >= DATEADD(HOUR, -${MAX_EVENT_AGE_HOURS}, SYSUTCDATETIME())
          AND (LOWER(LTRIM(RTRIM(u.Role))) = N'owner'
            OR (LOWER(LTRIM(RTRIM(u.Role))) = N'admin'
              AND n.RequiredPermission IN (SELECT [value] FROM OPENJSON(@AdminPermissions))));
      `);
    await transaction.commit();
  } catch (error) {
    await transaction.rollback().catch(() => {});
    throw error;
  }
}

async function claimDeliveries(pool, leaseId) {
  const { recordset } = await pool.request().input("LeaseId", sql.UniqueIdentifier, leaseId).query(`
    ;WITH due AS (
      SELECT TOP (12) * FROM dbo.DashboardPushDeliveries WITH (UPDLOCK, READPAST, READCOMMITTEDLOCK)
      WHERE [Status] = 'Pending' AND AvailableAt <= SYSUTCDATETIME()
        AND (LeaseUntil IS NULL OR LeaseUntil <= SYSUTCDATETIME())
      ORDER BY AvailableAt, DeliveryId
    )
    UPDATE due SET LeaseId = @LeaseId, LeaseUntil = DATEADD(SECOND, ${LEASE_SECONDS}, SYSUTCDATETIME())
    OUTPUT INSERTED.DeliveryId, INSERTED.NotificationId, INSERTED.AttemptCount, INSERTED.CreatedAt;
  `);
  return recordset;
}

async function loadEligibleDelivery(pool, deliveryId, leaseId, applicationKey) {
  const { recordset } = await pool.request()
    .input("DeliveryId", sql.BigInt, deliveryId)
    .input("LeaseId", sql.UniqueIdentifier, leaseId)
    .input("ApplicationKey", sql.VarChar(87), applicationKey)
    .query(`
      SELECT s.EndpointHash, s.Endpoint, s.P256dh, s.AuthSecret, s.[Version], u.Role,
        n.EventType, n.Priority, n.Category, n.RequiredPermission, n.ResolvedAt,
        COALESCE(r.IsArchived, CASE WHEN n.IsVisible = 0 THEN 1 ELSE 0 END) AS IsArchived,
        CASE WHEN r.SnoozedUntil > SYSUTCDATETIME() THEN 1 ELSE 0 END AS IsSnoozed,
        p.SettingsJson
      FROM dbo.DashboardPushDeliveries d
      JOIN dbo.DashboardPushSubscriptions s
        ON s.EndpointHash = d.EndpointHash AND s.UserId = d.UserId AND s.[Version] = d.SubscriptionVersion
      JOIN dbo.User_tbl u ON u.UserID = s.UserId
      JOIN [Security].[AuthSessions] a ON ${activeSession}
      LEFT JOIN dbo.Notifications n ON n.NotificationId = d.NotificationId
      LEFT JOIN dbo.NotificationRecipients r ON r.NotificationId = n.NotificationId AND r.UserId = s.UserId
      LEFT JOIN dbo.DashboardNotificationPreferences p ON p.UserId = s.UserId
      WHERE d.DeliveryId = @DeliveryId AND d.LeaseId = @LeaseId AND s.ApplicationKey = @ApplicationKey
        AND (d.NotificationId IS NULL OR (d.PushRevision = n.PushRevision
          AND (n.TargetUserId IS NULL OR n.TargetUserId = d.UserId)));
    `);
  return recordset[0];
}

function retryDelay(error, attempt, now) {
  const header = error.headers?.["retry-after"];
  const seconds = typeof header === "string" && /^\d+$/.test(header)
    ? Number(header) : Math.ceil((Date.parse(header) - now.getTime()) / 1000);
  return Math.max(Number.isFinite(seconds) ? seconds : 0, Math.min(1800, 30 * 2 ** (attempt - 1)));
}

function providerOutcome(error, attempt, now = new Date()) {
  const code = Number(error.statusCode);
  if (code === 404 || code === 410) return { status: "Expired", code: String(code) };
  if (attempt < MAX_ATTEMPTS && (!code || code === 408 || code === 429 || code >= 500)) {
    return { status: "Pending", code: code ? String(code) : "transport_error", delay: retryDelay(error, attempt, now) };
  }
  return { status: "Dead", code: code ? String(code) : "transport_error" };
}

async function expireSubscription(pool, row) {
  await pool.request()
    .input("EndpointHash", sql.Char(64), row.EndpointHash)
    .input("Version", sql.Binary(8), row.Version)
    .query("DELETE FROM dbo.DashboardPushSubscriptions WHERE EndpointHash = @EndpointHash AND [Version] = @Version");
}

async function finishDelivery(pool, deliveryId, leaseId, result, attempted = false) {
  await pool.request()
    .input("DeliveryId", sql.BigInt, deliveryId)
    .input("LeaseId", sql.UniqueIdentifier, leaseId)
    .input("Status", sql.VarChar(25), result.status)
    .input("Code", sql.VarChar(40), result.code)
    .input("Delay", sql.Int, Math.min(MAX_EVENT_AGE_HOURS * 3600, result.delay || 0))
    .input("Attempted", sql.Int, attempted ? 1 : 0)
    .query(`UPDATE dbo.DashboardPushDeliveries
      SET [Status] = @Status, OutcomeCode = @Code, LeaseId = NULL, LeaseUntil = NULL,
        AttemptCount = AttemptCount + @Attempted, AvailableAt = DATEADD(SECOND, @Delay, SYSUTCDATETIME()),
        FinishedAt = CASE WHEN @Status = 'Pending' THEN NULL ELSE SYSUTCDATETIME() END
      WHERE DeliveryId = @DeliveryId AND LeaseId = @LeaseId`);
}

async function processDelivery(pool, delivery, leaseId, vapid, now = new Date()) {
  const finish = (status, code, delay) => finishDelivery(pool, delivery.DeliveryId, leaseId, { status, code, delay });
  const isTest = delivery.NotificationId === null;
  const age = now.getTime() - new Date(delivery.CreatedAt).getTime();
  if (age > (isTest ? 120_000 : MAX_EVENT_AGE_HOURS * 3_600_000)) return finish("Skipped", "stale");
  const row = await loadEligibleDelivery(pool, delivery.DeliveryId, leaseId, vapid.publicKey);
  if (!row || !hasPermission(row.Role, "dashboard.view")) return finish("Skipped", "session_or_device_changed");
  const owner = String(row.Role).trim().toLowerCase() === "owner";
  if (!isTest && (row.ResolvedAt || (!owner && !hasPermission(row.Role, row.RequiredPermission)))) {
    return finish("Skipped", "event_closed_or_restricted");
  }
  const event = { id: delivery.NotificationId, isTest, priority: row.Priority, eventType: row.EventType, category: row.Category };
  const prefs = preferencesFromRow(row);
  if (!isTest && row.Priority !== 0 && row.IsArchived) return finish("Skipped", "archived");
  const decision = pushDecision(prefs, event, now);
  if (decision === "quiet_hours" || (decision === "send" && !isTest && row.Priority !== 0 && row.IsSnoozed)) {
    return finish("Pending", decision === "quiet_hours" ? decision : "snoozed", 900);
  }
  if (decision !== "send") return finish("Skipped", decision);
  const subscription = parsePushSubscription({ endpoint: row.Endpoint, keys: { p256dh: row.P256dh, auth: row.AuthSecret } });
  if (!subscription) return finish("Dead", "invalid_subscription");
  let result;
  try {
    await sendDashboardPush(subscription, event, vapid);
    result = { status: "AcceptedByProvider", code: "accepted" };
  } catch (error) {
    result = providerOutcome(error, delivery.AttemptCount + 1, now);
    if (result.status === "Expired") await expireSubscription(pool, row);
  }
  return finishDelivery(pool, delivery.DeliveryId, leaseId, result, true);
}

async function enqueuePushTest(pool, user, endpoint, applicationKey) {
  const { recordset } = await pool.request()
    .input("UserId", sql.Int, user.id)
    .input("SessionJti", sql.UniqueIdentifier, user.jti)
    .input("EndpointHash", sql.Char(64), endpointHash(endpoint))
    .input("ApplicationKey", sql.VarChar(87), applicationKey)
    .query(`
      INSERT INTO dbo.DashboardPushDeliveries (UserId, EndpointHash, SubscriptionVersion)
      OUTPUT INSERTED.DeliveryId
      SELECT s.UserId, s.EndpointHash, s.[Version]
      FROM dbo.DashboardPushSubscriptions s WITH (UPDLOCK, HOLDLOCK)
      WHERE s.UserId = @UserId AND s.SessionJti = @SessionJti AND s.EndpointHash = @EndpointHash
        AND s.ApplicationKey = @ApplicationKey AND NOT EXISTS (
          SELECT 1 FROM dbo.DashboardPushDeliveries WITH (UPDLOCK, HOLDLOCK)
          WHERE NotificationId IS NULL AND UserId = @UserId AND CreatedAt >= DATEADD(MINUTE, -1, SYSUTCDATETIME())
        )
    `);
  return Boolean(recordset[0]);
}

async function runPushDeliveryOnce(pool, { vapid = readVapidDetails() } = {}) {
  if (!vapid) return 0;
  await fanOut(pool, vapid.publicKey);
  const leaseId = randomUUID();
  const deliveries = await claimDeliveries(pool, leaseId);
  const outcomes = await Promise.allSettled(deliveries.map((delivery) => processDelivery(pool, delivery, leaseId, vapid)));
  for (const outcome of outcomes) {
    if (outcome.status === "rejected") console.warn("Dashboard push queue update failed:", outcome.reason?.code || "database_error");
  }
  return deliveries.length;
}

module.exports = { enqueuePushTest, processDelivery, providerOutcome, runPushDeliveryOnce };
