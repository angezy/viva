const { randomUUID } = require("node:crypto");
const sql = require("mssql");
const { getPool } = require("./dbConnection");
const { recordDashboardNotification } = require("./dashboardNotifications");
const { readVapidDetails } = require("./dashboardPush");
const { runPushDeliveryOnce } = require("./notificationDelivery");
const { readRules } = require("./notificationPreferences");
const { runNotificationRules } = require("./notificationBusinessRules");
const { runNotificationAnalytics } = require("./notificationAnalytics");

function boundedInteger(value, fallback, minimum, maximum) {
  const number = Number(value);
  return Number.isInteger(number) && number >= minimum && number <= maximum ? number : fallback;
}

async function claimRuleJob(pool, leaseId) {
  const { recordset } = await pool.request().input("LeaseId", sql.UniqueIdentifier, leaseId).query(`
    UPDATE dbo.DashboardNotificationJobs SET LeaseId = @LeaseId,
      LeaseUntil = DATEADD(MINUTE, 15, SYSUTCDATETIME())
    OUTPUT INSERTED.JobName WHERE JobName = 'business-rules' AND NextRunAt <= SYSUTCDATETIME()
      AND (LeaseUntil IS NULL OR LeaseUntil <= SYSUTCDATETIME());
  `);
  return Boolean(recordset[0]);
}

async function finishRuleJob(pool, leaseId) {
  await pool.request().input("LeaseId", sql.UniqueIdentifier, leaseId).query(`
    UPDATE dbo.DashboardNotificationJobs SET LeaseId = NULL, LeaseUntil = NULL,
      NextRunAt = DATEADD(MINUTE, 5, SYSUTCDATETIME())
    WHERE JobName = 'business-rules' AND LeaseId = @LeaseId;
  `);
}

async function reviewDeliveryOutage(pool, now) {
  const { recordset } = await pool.request().query(`
    SELECT [Status], COUNT_BIG(*) AS Count
    FROM dbo.DashboardPushDeliveries
    WHERE NotificationId IS NOT NULL AND FinishedAt >= DATEADD(MINUTE, -30, SYSUTCDATETIME())
      AND ([Status] = 'AcceptedByProvider' OR ([Status] = 'Dead' AND OutcomeCode <> 'invalid_subscription'))
    GROUP BY [Status];
  `);
  const counts = Object.fromEntries(recordset.map((row) => [row.Status, Number(row.Count)]));
  const accepted = counts.AcceptedByProvider || 0;
  const failed = counts.Dead || 0;
  if (failed >= 5 && failed * 5 >= (failed + accepted) * 4) {
    await recordDashboardNotification({
      eventType: "store.notification_delivery_outage",
      title: "Browser push delivery outage",
      message: `${failed} delivery attempts reached a terminal provider or transport failure in the last 30 minutes. Check push configuration and provider connectivity.`,
      path: "/dashboard/notifications",
      eventKey: `push-outage:${now.toISOString().slice(0, 13)}`,
      groupingKey: "provider",
      suppressPush: true,
    }, pool);
  } else if (accepted >= 5 && failed === 0) {
    await pool.request().query(`UPDATE dbo.Notifications SET ResolvedAt = SYSUTCDATETIME()
      OUTPUT INSERTED.NotificationId, 'auto_resolved' INTO dbo.NotificationHistory (NotificationId, Action)
      WHERE GroupingKey = N'store.notification_delivery_outage:provider' AND ResolvedAt IS NULL`);
  }
}

async function runScheduledRules(pool, { now = new Date(), retentionDays = 0 } = {}) {
  const leaseId = randomUUID();
  if (!await claimRuleJob(pool, leaseId)) return false;
  try {
    const settings = await readRules(pool);
    await runNotificationRules({ pool, settings, now });
    await runNotificationAnalytics(pool, settings, now);
    await reviewDeliveryOutage(pool, now);
    if (retentionDays > 0) {
      await pool.request().input("Days", sql.Int, retentionDays).query(`
        DELETE TOP (2500) FROM dbo.DashboardPushDeliveries
        WHERE FinishedAt < DATEADD(DAY, -@Days, SYSUTCDATETIME());
      `);
    }
  } catch (error) {
    await recordDashboardNotification({
      eventType: "store.critical_background_job_failed",
      title: "Notification monitoring job failed",
      message: "The scheduled monitoring job could not finish. Review the backend worker and database logs.",
      path: "/dashboard/notifications",
      eventKey: `notification-monitoring:${now.toISOString().slice(0, 13)}`,
      groupingKey: "notification-monitoring",
      suppressPush: true,
    }, pool);
    throw error;
  } finally {
    await finishRuleJob(pool, leaseId);
  }
  return true;
}

function startNotificationWorker(env = process.env) {
  if (env.DASHBOARD_NOTIFICATION_WORKER_ENABLED === "false") return null;
  const interval = boundedInteger(env.DASHBOARD_NOTIFICATION_POLL_MS, 5000, 1000, 60_000);
  const retentionDays = boundedInteger(env.DASHBOARD_NOTIFICATION_DELIVERY_RETENTION_DAYS, 0, 7, 365);
  const vapid = readVapidDetails(env);
  let timer;
  let task;
  let stopped = false;
  let nextRuleCheck = 0;
  let nextErrorLog = 0;

  function report(error) {
    if (Date.now() < nextErrorLog) return;
    nextErrorLog = Date.now() + 60_000;
    console.warn("Notification worker could not complete a cycle:", error.code || "worker_error");
  }

  async function cycle() {
    const pool = await getPool();
    if (vapid) await runPushDeliveryOnce(pool, { vapid }).catch(report);
    if (Date.now() >= nextRuleCheck) {
      nextRuleCheck = Date.now() + 30_000;
      await runScheduledRules(pool, { retentionDays }).catch(report);
    }
  }

  function schedule() {
    if (stopped) return;
    timer = setTimeout(() => {
      task = cycle().catch(report).finally(schedule);
    }, interval);
    timer.unref();
  }
  schedule();

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await task;
    },
  };
}

module.exports = { startNotificationWorker, runScheduledRules };
