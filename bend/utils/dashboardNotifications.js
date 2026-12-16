const sql = require("mssql");
const { getPool } = require("./dbConnection");
const { sendDashboardPush } = require("./dashboardPush");

function mapDashboardNotification(row) {
  return {
    id: row.NotificationId,
    title: row.Title ?? "",
    message: row.Message ?? "",
    createdAt: row.CreatedAt ?? null,
    isRead: Boolean(row.IsRead),
    ...(row.DashboardPath ? { path: row.DashboardPath } : {}),
  };
}

async function createDashboardNotification(pool, { title, message, path = null, eventKey = null }) {
  const { recordset } = await pool.request()
    .input("Title", sql.NVarChar(200), title.slice(0, 200))
    .input("Message", sql.NVarChar(sql.MAX), message)
    .input("DashboardPath", sql.NVarChar(300), path)
    .input("EventKey", sql.NVarChar(200), eventKey)
    .query(`
      INSERT INTO dbo.Notifications (Title, Message, DashboardPath, EventKey, IsRead, IsVisible)
      OUTPUT INSERTED.NotificationId, INSERTED.Title, INSERTED.Message, INSERTED.DashboardPath,
        INSERTED.CreatedAt, INSERTED.IsRead
      SELECT @Title, @Message, @DashboardPath, @EventKey, 0, 1
      WHERE @EventKey IS NULL OR NOT EXISTS (
        SELECT 1 FROM dbo.Notifications WITH (UPDLOCK, HOLDLOCK) WHERE EventKey = @EventKey
      )
    `);
  const row = recordset[0];
  if (!row) return null;
  void sendDashboardPush(pool, row.NotificationId).catch((error) => {
    console.warn("Dashboard push dispatch failed:", error.code || "push_error");
  });
  return mapDashboardNotification(row);
}

async function recordDashboardNotification(notification, pool) {
  try {
    await createDashboardNotification(pool || await getPool(), notification);
  } catch (error) {
    console.warn("Dashboard notification could not be saved:", error.code || "notification_error");
  }
}

module.exports = { createDashboardNotification, mapDashboardNotification, recordDashboardNotification };
