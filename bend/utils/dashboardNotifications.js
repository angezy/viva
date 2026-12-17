const sql = require("mssql");
const { getPool } = require("./dbConnection");
const { getNotificationEvent } = require("./notificationEvents");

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

function mapNotificationCenterItem(row) {
  const definition = getNotificationEvent(row.EventType);
  return {
    ...mapDashboardNotification(row),
    eventType: row.EventType,
    category: row.Category,
    priority: row.Priority,
    isVisible: !row.IsArchived,
    requiresAction: Boolean(row.RequiresAction),
    occurrenceCount: row.OccurrenceCount,
    lastOccurredAt: row.LastOccurredAt ?? row.CreatedAt,
    acknowledgedAt: row.AcknowledgedAt ?? null,
    resolvedAt: row.ResolvedAt ?? null,
    assignedUserId: row.AssignedUserId ?? null,
    snoozedUntil: row.SnoozedUntil ?? null,
    why: definition?.why,
    actionLabel: row.DashboardPath ? definition?.actionLabel : undefined,
  };
}

function prepareNotification({
  eventType = "dashboard.manual", title, message, path = null, eventKey = null, groupingKey = null,
  requiresAction, suppressPush = false, targetUserId = null,
}) {
  const definition = getNotificationEvent(eventType);
  if (!definition) throw new TypeError("Unregistered dashboard notification event");
  if (typeof title !== "string" || !title.trim() || typeof message !== "string" || !message.trim()) {
    throw new TypeError("Dashboard notifications require a title and message");
  }
  if (path !== null && (typeof path !== "string" || path.length > 300
      || !/^\/dashboard(?:\/[A-Za-z0-9_-]+)+(?:\?[A-Za-z0-9_%=&+.-]+)?$/.test(path))) {
    throw new TypeError("Invalid dashboard notification destination");
  }
  if (eventKey !== null && (typeof eventKey !== "string" || !eventKey.trim() || eventKey.length > 200)) {
    throw new TypeError("Invalid notification event key");
  }
  if (targetUserId !== null && (!Number.isInteger(targetUserId) || targetUserId < 1 || targetUserId > 2147483647)) {
    throw new TypeError("Invalid notification recipient");
  }
  const groupScope = targetUserId === null ? eventType : `${eventType}:user:${targetUserId}`;
  const group = groupingKey === null ? null : `${groupScope}:${groupingKey}`;
  if (group !== null && (typeof groupingKey !== "string" || !groupingKey.trim() || group.length > 160)) {
    throw new TypeError("Invalid notification grouping key");
  }
  return {
    ...definition,
    title: title.trim().slice(0, 200),
    message: message.trim().slice(0, 8000),
    path,
    eventKey,
    group,
    targetUserId,
    requiresAction: definition.requiresAction || requiresAction === true,
    pushRevision: suppressPush ? 0 : 1,
  };
}

// A connected pool starts a transaction for the notification and its occurrence.
// A supplied SQL transaction keeps the event atomic with the caller's business change.
async function createDashboardNotification(pool, payload) {
  const event = prepareNotification(payload);
  const { recordset } = await pool.request()
    .input("Title", sql.NVarChar(200), event.title)
    .input("Message", sql.NVarChar(sql.MAX), event.message)
    .input("DashboardPath", sql.NVarChar(300), event.path)
    .input("EventKey", sql.NVarChar(200), event.eventKey)
    .input("EventType", sql.VarChar(100), event.type)
    .input("Category", sql.VarChar(32), event.category)
    .input("Priority", sql.TinyInt, event.priority)
    .input("RequiredPermission", sql.VarChar(60), event.requiredPermission)
    .input("RequiresAction", sql.Bit, event.requiresAction)
    .input("GroupingKey", sql.NVarChar(160), event.group)
    .input("TargetUserId", sql.Int, event.targetUserId)
    .input("PushRevision", sql.Int, event.pushRevision)
    .query(`
      SET NOCOUNT ON;
      DECLARE @OwnTransaction BIT = CASE WHEN @@TRANCOUNT = 0 THEN 1 ELSE 0 END;
      DECLARE @NotificationId INT;
      DECLARE @Duplicate BIT = 0;
      BEGIN TRY
        IF @OwnTransaction = 1 BEGIN TRANSACTION;

        IF @EventKey IS NOT NULL AND (
          EXISTS (SELECT 1 FROM dbo.NotificationOccurrences WITH (UPDLOCK, HOLDLOCK) WHERE EventKey = @EventKey)
          OR EXISTS (SELECT 1 FROM dbo.Notifications WITH (UPDLOCK, HOLDLOCK) WHERE EventKey = @EventKey)
        )
          SET @Duplicate = 1;

        IF @Duplicate = 0
        BEGIN
          IF @GroupingKey IS NOT NULL
            SELECT @NotificationId = NotificationId FROM dbo.Notifications WITH (UPDLOCK, HOLDLOCK)
            WHERE GroupingKey = @GroupingKey AND ResolvedAt IS NULL;

          IF @NotificationId IS NULL
          BEGIN
            INSERT INTO dbo.Notifications (Title, Message, DashboardPath, EventKey, IsRead, IsVisible,
                EventType, Category, Priority, RequiredPermission, RequiresAction, GroupingKey,
                TargetUserId, LastOccurredAt, PushRevision)
              VALUES (@Title, @Message, @DashboardPath, @EventKey, 0, 1,
                @EventType, @Category, @Priority, @RequiredPermission, @RequiresAction, @GroupingKey,
                @TargetUserId, SYSUTCDATETIME(), @PushRevision);
            SET @NotificationId = CONVERT(INT, SCOPE_IDENTITY());
          END
          ELSE
            UPDATE dbo.Notifications SET OccurrenceCount = OccurrenceCount + 1,
              LastOccurredAt = SYSUTCDATETIME()
            WHERE NotificationId = @NotificationId;

          IF @EventKey IS NOT NULL
            INSERT INTO dbo.NotificationOccurrences (EventKey, NotificationId, DashboardPath)
              VALUES (@EventKey, @NotificationId, @DashboardPath);
        END;

        IF @OwnTransaction = 1 COMMIT TRANSACTION;
        SELECT NotificationId, Title, Message, DashboardPath, CreatedAt, IsRead
          FROM dbo.Notifications WHERE NotificationId = @NotificationId;
      END TRY
      BEGIN CATCH
        IF @OwnTransaction = 1 AND XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
      END CATCH;
    `);
  return recordset?.[0] ? mapDashboardNotification(recordset[0]) : null;
}

async function recordDashboardNotification(notification, pool) {
  try {
    return await createDashboardNotification(pool || await getPool(), notification);
  } catch (error) {
    console.warn("Dashboard notification could not be saved:", error.code || error.name || "notification_error");
    return null;
  }
}

module.exports = {
  createDashboardNotification, mapDashboardNotification, mapNotificationCenterItem, prepareNotification, recordDashboardNotification,
};
