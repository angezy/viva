const express = require("express");
const sql = require("mssql");
const { getPool } = require("../utils/dbConnection");
const { hasPermission, permissionsForRole, requirePermission } = require("../utils/rbac");
const { createDashboardNotification, mapDashboardNotification, mapNotificationCenterItem } = require("../utils/dashboardNotifications");
const { EVENT_REGISTRY } = require("../utils/notificationEvents");

const router = express.Router();
const staff = requirePermission("dashboard.view", "dashboardUser");
const ownerOnly = requirePermission("notifications.manage", "dashboardUser");
const adminPermissions = JSON.stringify(permissionsForRole("admin"));
const audience = "(n.TargetUserId IS NULL OR n.TargetUserId = @UserId) AND (@IsOwner = 1 OR n.RequiredPermission IN (SELECT [value] FROM OPENJSON(@Permissions)))";
const recipients = "LEFT JOIN dbo.NotificationRecipients r ON r.NotificationId = n.NotificationId AND r.UserId = @UserId";
const readValue = "COALESCE(r.IsRead, n.IsRead, 0)";
const archiveValue = "COALESCE(r.IsArchived, CONVERT(BIT, CASE WHEN n.IsVisible = 0 THEN 1 ELSE 0 END))";
const inbox = `${archiveValue} = 0 AND (r.SnoozedUntil IS NULL OR r.SnoozedUntil <= SYSUTCDATETIME()) AND n.ResolvedAt IS NULL`;
const projections = `n.NotificationId, n.Title, n.Message, n.CreatedAt, ${readValue} AS IsRead, n.DashboardPath,
  n.EventType, n.Category, n.Priority, n.RequiresAction, n.OccurrenceCount, n.LastOccurredAt,
  n.AcknowledgedAt, n.ResolvedAt, n.AssignedUserId, r.SnoozedUntil, ${archiveValue} AS IsArchived`;
const inAppPreference = `DECLARE @InAppEnabled BIT = COALESCE((
    SELECT CASE WHEN JSON_VALUE(SettingsJson, '$.inAppEnabled') = 'false' THEN 0 ELSE 1 END
    FROM dbo.DashboardNotificationPreferences WHERE UserId = @UserId
  ), 1);`;
const visibility = `${audience} AND (@InAppEnabled = 1 OR n.Priority = 0)`;

const statusFilters = {
  all: inbox,
  unread: `${inbox} AND ${readValue} = 0`,
  critical: `${archiveValue} = 0 AND n.Priority = 0 AND n.ResolvedAt IS NULL`,
  action: `${inbox} AND n.RequiresAction = 1`,
  assigned: `${archiveValue} = 0 AND n.ResolvedAt IS NULL AND n.AssignedUserId = @UserId`,
  snoozed: `${archiveValue} = 0 AND r.SnoozedUntil > SYSUTCDATETIME() AND n.ResolvedAt IS NULL`,
  resolved: `${archiveValue} = 0 AND n.ResolvedAt IS NOT NULL`,
  archived: `${archiveValue} = 1`,
};

function validId(id) {
  return Number.isInteger(id) && id > 0 && id <= 2147483647;
}

function day(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    && date.getUTCFullYear() >= 1900 && date.getUTCFullYear() <= 9998 ? date : null;
}

function parseFilters(query) {
  const summary = query.summary === "1";
  const status = summary ? query.status ?? "all" : "all";
  const search = summary ? query.q ?? "" : "";
  const category = summary ? query.category ?? null : null;
  const priority = summary && query.priority !== undefined ? query.priority : null;
  const from = summary && query.from !== undefined ? day(query.from) : null;
  const to = summary && query.to !== undefined ? day(query.to) : null;
  const before = query.before === undefined ? null : Number(query.before);
  const limit = summary && query.limit !== undefined ? Number(query.limit) : 50;

  if ((before !== null && !validId(before)) || !Number.isInteger(limit) || limit < 1 || limit > 50
      || typeof search !== "string" || search.length > 120
      || (category !== null && (typeof category !== "string" || !/^[a-z_]{1,32}$/.test(category)))
      || (priority !== null && !["0", "1", "2", "3"].includes(priority))
      || (summary && ((query.from !== undefined && !from) || (query.to !== undefined && !to)))
      || (from && to && from > to)
      || typeof status !== "string" || !(Object.hasOwn(statusFilters, status) || status === "dismissed")) return null;

  return { summary, status: status === "dismissed" ? "archived" : status, search: search.trim(), category,
    priority: priority === null ? null : Number(priority), from, to, before, limit };
}

function forUser(connection, user) {
  return connection.request()
    .input("UserId", sql.Int, Number(user.id))
    .input("IsOwner", sql.Bit, user.role === "owner")
    .input("Permissions", sql.NVarChar(sql.MAX), JSON.stringify(permissionsForRole(user.role)));
}

function responseError(res, message, error) {
  console.error(message, error.code || error.name || "notification_error");
  return res.status(500).json({ error: message });
}

router.get("/", staff, async (req, res) => {
  const filters = parseFilters(req.query);
  if (!filters) return res.status(400).json({ error: "Invalid notification filters" });
  const { summary, status, search, category, priority, from, to, before, limit } = filters;
  try {
    const pool = await getPool();
    const result = await forUser(pool, req.dashboardUser)
      .input("Before", sql.Int, before)
      .input("FetchLimit", sql.Int, summary ? limit + 1 : limit)
      .input("Search", sql.NVarChar(120), search)
      .input("Category", sql.VarChar(32), category)
      .input("Priority", sql.TinyInt, priority)
      .input("FromDate", sql.Date, from)
      .input("ThroughDate", sql.Date, to)
      .query(`
        ${inAppPreference}
        SELECT TOP (@FetchLimit) ${projections}
        FROM dbo.Notifications n ${recipients}
        WHERE ${visibility} AND ${statusFilters[status]}
          AND (@Before IS NULL OR n.NotificationId < @Before)
          AND (@Category IS NULL OR n.Category = @Category)
          AND (@Priority IS NULL OR n.Priority = @Priority)
          AND (@FromDate IS NULL OR COALESCE(n.LastOccurredAt, n.CreatedAt) >= @FromDate)
          AND (@ThroughDate IS NULL OR COALESCE(n.LastOccurredAt, n.CreatedAt) < DATEADD(DAY, 1, @ThroughDate))
          AND (@Search = N'' OR CHARINDEX(@Search, n.Title COLLATE Latin1_General_100_CI_AS) > 0
            OR CHARINDEX(@Search, n.Message COLLATE Latin1_General_100_CI_AS) > 0)
        ORDER BY ${summary ? "n.NotificationId DESC" : "n.CreatedAt DESC, n.NotificationId DESC"};
        ${summary ? `SELECT COUNT(CASE WHEN ${inbox} AND ${readValue} = 0 THEN 1 END) AS UnreadCount,
          COUNT(CASE WHEN ${statusFilters.critical} THEN 1 END) AS CriticalCount,
          MAX(CASE WHEN ${inbox} THEN n.NotificationId END) AS LatestId
          FROM dbo.Notifications n ${recipients} WHERE ${visibility};` : ""}
      `);
    const rows = result.recordset;
    if (!summary) return res.json(rows.map(mapDashboardNotification));
    const notifications = rows.slice(0, limit).map(mapNotificationCenterItem);
    const { UnreadCount, CriticalCount, LatestId } = result.recordsets[1][0];
    res.json({ notifications, unreadCount: UnreadCount, criticalCount: CriticalCount, latestId: LatestId,
      nextCursor: rows.length > limit ? notifications.at(-1).id : null });
  } catch (error) {
    responseError(res, "Unable to load notifications", error);
  }
});

router.get("/types", staff, (req, res) => {
  const types = Object.values(EVENT_REGISTRY)
    .filter(({ requiredPermission }) => req.dashboardUser.role === "owner" || hasPermission(req.dashboardUser.role, requiredPermission))
    .map(({ type, label, category, priority, requiresAction }) => ({ type, label, category, priority, requiresAction }));
  res.json({ types });
});

router.post("/", ownerOnly, async (req, res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
  if (!title || !message) return res.status(400).json({ error: "title and message are required" });
  try {
    res.status(201).json(await createDashboardNotification(await getPool(), { title, message }));
  } catch (error) {
    responseError(res, "Unable to create notification", error);
  }
});

router.get("/:notificationId", staff, async (req, res) => {
  const id = Number(req.params.notificationId);
  if (!validId(id)) return res.status(400).json({ error: "Invalid notification id" });
  try {
    const result = await forUser(await getPool(), req.dashboardUser).input("Id", sql.Int, id)
      .input("AdminPermissions", sql.NVarChar(sql.MAX), adminPermissions)
      .query(`SELECT ${projections}, n.RequiredPermission
        FROM dbo.Notifications n ${recipients} WHERE n.NotificationId = @Id AND ${audience};
        IF @IsOwner = 1 AND EXISTS (
          SELECT 1 FROM dbo.Notifications n
          WHERE n.NotificationId = @Id AND n.TargetUserId IS NULL
        )
          SELECT TOP (200) u.UserID, u.Username FROM dbo.User_tbl u
          WHERE LOWER(LTRIM(RTRIM(u.Role))) = 'owner'
            OR (LOWER(LTRIM(RTRIM(u.Role))) = 'admin' AND EXISTS (
              SELECT 1 FROM dbo.Notifications n
              WHERE n.NotificationId = @Id AND n.RequiredPermission IN (SELECT [value] FROM OPENJSON(@AdminPermissions))
            ))
          ORDER BY u.Username, u.UserID;
      `);
    const row = result.recordset[0];
    if (!row) return res.status(404).json({ error: "Notification not found" });
    const item = mapNotificationCenterItem(row);
    if (result.recordsets[1]) {
      item.assignees = result.recordsets[1].map(({ UserID, Username }) => ({ id: UserID, label: Username }));
    }
    res.json(item);
  } catch (error) {
    responseError(res, "Unable to load this notification", error);
  }
});

function parseChanges(body, { incident = false } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const supported = ["isRead", "isVisible", "snoozedUntil"];
  if (incident) supported.push("acknowledge", "resolve", "assignedUserId");
  const keys = Object.keys(body);
  if (!keys.length || keys.some((key) => !supported.includes(key))) return null;
  const changes = {};
  for (const key of keys) {
    const value = body[key];
    if (key === "snoozedUntil") {
      if (value === null) { changes[key] = null; continue; }
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
          || !day(value.slice(0, 10))) return null;
      const timestamp = new Date(value);
      if (!Number.isFinite(timestamp.getTime()) || timestamp.getTime() <= Date.now()) return null;
      changes[key] = timestamp;
    } else if (key === "assignedUserId") {
      if (value !== null && !validId(value)) return null;
      changes[key] = value;
    } else {
      if (typeof value !== "boolean") return null;
      changes[key] = value;
    }
  }
  return changes;
}

async function updateRecipients(connection, user, { ids = [], throughId = null, changes }) {
  const result = await forUser(connection, user)
    .input("Ids", sql.NVarChar(sql.MAX), JSON.stringify(ids))
    .input("ThroughId", sql.Int, throughId)
    .input("Read", sql.Bit, changes.isRead ?? null)
    .input("Archived", sql.Bit, changes.isVisible === undefined ? null : !changes.isVisible)
    .input("ChangeSnooze", sql.Bit, Object.hasOwn(changes, "snoozedUntil"))
    .input("SnoozedUntil", sql.DateTime2(3), changes.snoozedUntil ?? null)
    .query(`
      ${inAppPreference}
      MERGE dbo.NotificationRecipients WITH (HOLDLOCK) AS target
      USING (
        SELECT n.NotificationId, COALESCE(n.IsRead, 0) AS DefaultRead,
          CONVERT(BIT, CASE WHEN n.IsVisible = 0 THEN 1 ELSE 0 END) AS DefaultArchived
        FROM dbo.Notifications n ${recipients}
        WHERE ${audience}
          AND ((@ThroughId IS NOT NULL AND n.NotificationId <= @ThroughId AND ${inbox}
            AND (@InAppEnabled = 1 OR n.Priority = 0) AND ${readValue} = 0)
          OR (@ThroughId IS NULL AND n.NotificationId IN (SELECT CONVERT(INT, [value]) FROM OPENJSON(@Ids))))
      ) AS source ON target.UserId = @UserId AND target.NotificationId = source.NotificationId
      WHEN MATCHED THEN UPDATE SET IsRead = COALESCE(@Read, target.IsRead),
        IsArchived = COALESCE(@Archived, target.IsArchived),
        SnoozedUntil = CASE WHEN @ChangeSnooze = 1 THEN @SnoozedUntil ELSE target.SnoozedUntil END,
        UpdatedAt = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN INSERT (NotificationId, UserId, IsRead, IsArchived, SnoozedUntil)
        VALUES (source.NotificationId, @UserId, COALESCE(@Read, source.DefaultRead),
          COALESCE(@Archived, source.DefaultArchived), @SnoozedUntil)
      OUTPUT INSERTED.NotificationId;
    `);
  return result.recordset.length;
}

router.patch("/", staff, async (req, res) => {
  const { throughId, ids, changes } = req.body || {};
  const through = validId(throughId);
  const selected = throughId === undefined && Array.isArray(ids) && ids.length > 0 && ids.length <= 50 && ids.every(validId);
  const input = through ? { isRead: true } : parseChanges(changes);
  if ((!through && !selected) || !input) return res.status(400).json({ error: "Invalid notification update" });
  try {
    const updated = await updateRecipients(await getPool(), req.dashboardUser, { ids: selected ? [...new Set(ids)] : [], throughId: through ? throughId : null, changes: input });
    res.json({ ok: true, updated });
  } catch (error) {
    responseError(res, "Unable to update notifications", error);
  }
});

async function updateIncident(transaction, user, id, changes) {
  const result = await forUser(transaction, user).input("Id", sql.Int, id)
    .query(`SELECT n.RequiredPermission, n.AssignedUserId, n.RequiresAction
      FROM dbo.Notifications n WITH (UPDLOCK, ROWLOCK) WHERE n.NotificationId = @Id AND ${audience}`);
  const row = result.recordset[0];
  if (!row) return 404;
  const writePermission = { "orders.read": "orders.update", "tickets.read": "tickets.update" }[row.RequiredPermission];
  const owner = user.role === "owner";
  if (!owner && !hasPermission(user.role, writePermission)) return 403;
  const assign = Object.hasOwn(changes, "assignedUserId");
  const assignee = changes.assignedUserId ?? null;
  if (assign && !owner && (assignee === null ? row.AssignedUserId !== Number(user.id) : assignee !== Number(user.id))) return 403;
  if ((changes.resolve !== undefined || assign) && !row.RequiresAction) return 400;

  if (assign && assignee !== null) {
    const target = await transaction.request().input("Assignee", sql.Int, assignee)
      .query("SELECT LOWER(LTRIM(RTRIM(Role))) AS StaffRole FROM dbo.User_tbl WHERE UserID = @Assignee");
    const role = target.recordset[0]?.StaffRole;
    if (role !== "owner" && (role !== "admin" || !hasPermission(role, row.RequiredPermission))) return 400;
  }

  await transaction.request()
    .input("Id", sql.Int, id)
    .input("Actor", sql.Int, Number(user.id))
    .input("Acknowledge", sql.Bit, changes.acknowledge ?? null)
    .input("Resolve", sql.Bit, changes.resolve ?? null)
    .input("Assign", sql.Bit, assign)
    .input("Assignee", sql.Int, assignee)
    .query(`
      DECLARE @Before TABLE (AcknowledgedAt DATETIME2(3), ResolvedAt DATETIME2(3), AssignedUserId INT);
      UPDATE dbo.Notifications
      SET AcknowledgedAt = CASE WHEN @Acknowledge IS NULL THEN AcknowledgedAt
          WHEN @Acknowledge = 1 THEN COALESCE(AcknowledgedAt, SYSUTCDATETIME()) END,
        ResolvedAt = CASE WHEN @Resolve IS NULL THEN ResolvedAt
          WHEN @Resolve = 1 THEN COALESCE(ResolvedAt, SYSUTCDATETIME()) END,
        AssignedUserId = CASE WHEN @Assign = 1 THEN @Assignee ELSE AssignedUserId END
      OUTPUT DELETED.AcknowledgedAt, DELETED.ResolvedAt, DELETED.AssignedUserId INTO @Before
      WHERE NotificationId = @Id
        AND (@Resolve IS NULL OR @Resolve = 1 OR GroupingKey IS NULL OR NOT EXISTS (
          SELECT 1 FROM dbo.Notifications newer WITH (UPDLOCK, HOLDLOCK)
          WHERE newer.GroupingKey = dbo.Notifications.GroupingKey AND newer.NotificationId <> @Id AND newer.ResolvedAt IS NULL
        ));
      IF NOT EXISTS (SELECT 1 FROM @Before) THROW 50409, 'An open incident already covers this group', 1;

      INSERT INTO dbo.NotificationHistory (NotificationId, ActorUserId, [Action], AssignedUserId)
      SELECT @Id, @Actor, CASE WHEN @Acknowledge = 1 THEN 'acknowledged' ELSE 'unacknowledged' END, NULL
        FROM @Before WHERE (@Acknowledge = 1 AND AcknowledgedAt IS NULL) OR (@Acknowledge = 0 AND AcknowledgedAt IS NOT NULL)
      UNION ALL
      SELECT @Id, @Actor, CASE WHEN @Resolve = 1 THEN 'resolved' ELSE 'reopened' END, NULL
        FROM @Before WHERE (@Resolve = 1 AND ResolvedAt IS NULL) OR (@Resolve = 0 AND ResolvedAt IS NOT NULL)
      UNION ALL
      SELECT @Id, @Actor, 'assigned', @Assignee
        FROM @Before WHERE @Assign = 1 AND COALESCE(AssignedUserId, 0) <> COALESCE(@Assignee, 0);
    `);
  return 200;
}

router.patch("/:notificationId", staff, async (req, res) => {
  const id = Number(req.params.notificationId);
  const changes = parseChanges(req.body, { incident: true });
  if (!validId(id) || !changes) return res.status(400).json({ error: "Invalid notification update" });
  const { acknowledge, resolve, assignedUserId, ...recipientChanges } = changes;
  if (acknowledge === undefined && resolve === undefined && assignedUserId === undefined) {
    try {
      const updated = await updateRecipients(await getPool(), req.dashboardUser, { ids: [id], changes });
      if (!updated) return res.status(404).json({ error: "Notification not found" });
      return res.json({ ok: true, id, ...recipientChanges });
    } catch (error) {
      return responseError(res, "Unable to update notification", error);
    }
  }

  let transaction;
  try {
    transaction = new sql.Transaction(await getPool());
    await transaction.begin();
    const status = await updateIncident(transaction, req.dashboardUser, id, changes);
    if (status !== 200) {
      await transaction.rollback();
      const error = { 400: "Invalid assignee or incident action", 403: "You cannot manage this incident", 404: "Notification not found" }[status];
      return res.status(status).json({ error });
    }
    if (Object.keys(recipientChanges).length) {
      await updateRecipients(transaction, req.dashboardUser, { ids: [id], changes: recipientChanges });
    }
    await transaction.commit();
    return res.json({ ok: true, id, ...recipientChanges });
  } catch (error) {
    await transaction?.rollback().catch(() => {});
    if (error.number === 50409 || error.number === 2601 || error.number === 2627) {
      return res.status(409).json({ error: "An open incident already covers this group" });
    }
    return responseError(res, "Unable to update notification", error);
  }
});

module.exports = router;
