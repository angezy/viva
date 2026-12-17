const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const db = require("../utils/dbConnection");
const { createDashboardNotification, mapNotificationCenterItem, prepareNotification } = require("../utils/dashboardNotifications");
const { EVENT_REGISTRY, getNotificationEvent } = require("../utils/notificationEvents");

function fixturePool(query) {
  return {
    request() {
      const inputs = {};
      return {
        input(name, _type, value) {
          inputs[name] = value;
          return this;
        },
        query: (statement) => query(statement, inputs),
      };
    },
  };
}

// Bind a fake query adapter before loading the route. No SQL connection or session
// tokens are needed to check the already-authenticated handler's query contract.
let fakePool;
const originalGetPool = db.getPool;
db.getPool = async () => fakePool;
const router = require("../routes/dashboardNotificationsRoute");
db.getPool = originalGetPool;

async function invoke(method, routePath, request) {
  const route = router.stack.find(({ route }) => route?.path === routePath && route.methods[method])?.route;
  assert.equal(route.stack.length, 2, "a permission check must precede the handler");
  const reply = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await route.stack.at(-1).handle(request, reply);
  return reply;
}

test("event policy scopes operational work while keeping financial and security incidents owner-only", () => {
  assert.equal(getNotificationEvent("order.new_paid").requiredPermission, "orders.read");
  assert.equal(getNotificationEvent("customer.new_message").requiredPermission, "tickets.read");
  assert.equal(getNotificationEvent("cj.order_creation_failed").priority, 0);
  assert.equal(getNotificationEvent("cj.insufficient_balance").requiredPermission, null);
  assert.equal(getNotificationEvent("order.negative_profit").requiredPermission, null);
  assert.equal(getNotificationEvent("security.admin_permissions_changed").requiredPermission, null);
  assert.equal(getNotificationEvent("analytics.daily_summary").priority, 3);
  assert.ok(Object.keys(EVENT_REGISTRY).length > 100);
});

test("producer validates stable event identifiers, scopes grouping, and restricts destinations to dashboard paths", () => {
  const fields = { eventType: "cj.order_creation_failed", title: "CJ failed", message: "Review orders", eventKey: "cj-order:98" };
  const row = prepareNotification({ ...fields, path: "/dashboard/orders?order=WLX-98", groupingKey: "supplier-outage", suppressPush: true });
  assert.equal(row.group, "cj.order_creation_failed:supplier-outage");
  assert.equal(row.requiresAction, true);
  assert.equal(row.pushRevision, 0);
  assert.equal(prepareNotification({ ...fields, groupingKey: "supplier-outage", targetUserId: 19 }).group,
    "cj.order_creation_failed:user:19:supplier-outage");
  assert.throws(() => prepareNotification({ ...fields, path: "https://outside.test" }), /destination/);
  assert.throws(() => prepareNotification({ ...fields, path: "/dashboard/orders/../settings" }), /destination/);
  assert.throws(() => prepareNotification({ ...fields, eventType: "cj.unknown" }), /Unregistered/);
});

test("producer claims the occurrence and open group within the transaction", async () => {
  const pool = fixturePool((statement, inputs) => {
    assert.match(statement, /@@TRANCOUNT = 0/);
    assert.match(statement, /NotificationOccurrences WITH \(UPDLOCK, HOLDLOCK\)/);
    assert.match(statement, /GroupingKey = @GroupingKey AND ResolvedAt IS NULL/);
    assert.match(statement, /OccurrenceCount = OccurrenceCount \+ 1/);
    assert.equal(inputs.EventType, "payment.duplicate_charge");
    assert.equal(inputs.RequiredPermission, null);
    assert.equal(inputs.PushRevision, 1);
    return { recordset: [] };
  });
  const duplicate = await createDashboardNotification(pool, {
    eventType: "payment.duplicate_charge", title: "Review duplicate charge", message: "Inspect the provider ledger.",
    eventKey: "payment-incident:1", groupingKey: "provider-order:7",
  });
  assert.equal(duplicate, null);
});

test("reading is independent of archiving and operational resolution", () => {
  const item = mapNotificationCenterItem({
    NotificationId: 1, EventType: "order.fulfillment_failed", Category: "order", Priority: 0,
    IsRead: true, IsArchived: false, RequiresAction: true, OccurrenceCount: 3, ResolvedAt: null,
  });
  assert.equal(item.isRead, true);
  assert.equal(item.isVisible, true);
  assert.equal(item.resolvedAt, null);
  assert.equal(item.occurrenceCount, 3);
});

test("feed binds a staff role and individual user for results and counts", async () => {
  fakePool = fixturePool((statement, inputs) => {
    assert.match(statement, /r\.UserId = @UserId/);
    assert.match(statement, /n\.TargetUserId IS NULL OR n\.TargetUserId = @UserId/);
    assert.match(statement, /n\.RequiredPermission IN \(SELECT \[value\] FROM OPENJSON\(@Permissions\)\)/);
    assert.match(statement, /@InAppEnabled = 1 OR n\.Priority = 0/);
    assert.equal(inputs.UserId, 18);
    assert.equal(inputs.IsOwner, false);
    assert.deepEqual(JSON.parse(inputs.Permissions).filter((permission) => permission === "orders.read"), ["orders.read"]);
    assert.equal(inputs.Priority, 0);
    assert.equal(inputs.Search, "%[");
    return { recordset: [], recordsets: [[], [{ UnreadCount: 2, CriticalCount: 1, LatestId: 11 }]] };
  });
  const res = await invoke("get", "/", {
    dashboardUser: { id: 18, role: "admin" },
    query: { summary: "1", status: "critical", priority: "0", q: "%[" },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.criticalCount, 1);
  const bad = await invoke("get", "/", { dashboardUser: { id: 18, role: "admin" }, query: { summary: "1", status: "constructor" } });
  assert.equal(bad.statusCode, 400);
});

test("admin event catalog excludes owner-only events", async () => {
  const admin = await invoke("get", "/types", { dashboardUser: { id: 18, role: "admin" } });
  const types = admin.body.types.map(({ type }) => type);
  assert.ok(types.includes("order.new_paid"));
  assert.ok(types.includes("customer.new_support_ticket"));
  assert.ok(!types.includes("payment.chargeback_opened"));
  assert.ok(!types.includes("order.negative_profit"));
});

test("bulk updates deduplicate selected IDs and only write per-user recipient state", async () => {
  fakePool = fixturePool((statement, inputs) => {
    assert.match(statement, /MERGE dbo\.NotificationRecipients WITH \(HOLDLOCK\)/);
    assert.doesNotMatch(statement, /UPDATE dbo\.Notifications/);
    assert.equal(inputs.Ids, "[13,18]");
    assert.equal(inputs.UserId, 14);
    assert.equal(inputs.Archived, true);
    return { recordset: [{ NotificationId: 13 }, { NotificationId: 18 }] };
  });
  const response = await invoke("patch", "/", {
    dashboardUser: { id: 14, role: "owner" },
    body: { ids: [13, 18, 13], changes: { isVisible: false } },
  });
  assert.deepEqual(response.body, { ok: true, updated: 2 });
});

test("inbox migration preserves legacy preferences and enforces independent receipt and occurrence keys", () => {
  const root = path.resolve(__dirname, "..", "..");
  const migration = fs.readFileSync(path.join(root, "database", "migrations", "025_notification_inbox.sql"), "utf8");
  const bootstrap = fs.readFileSync(path.join(root, "database", "bootstrap.sql"), "utf8");
  assert.match(migration, /PRIMARY KEY \(UserId, NotificationId\)/);
  assert.match(migration, /UNIQUE INDEX UX_Notifications_OpenGroup/);
  assert.doesNotMatch(migration, /DROP\s+(?:TABLE|COLUMN)|DELETE\s+FROM/i);
  assert.match(bootstrap, /024_cj_import_rrp\.sql\s+:r database\/migrations\/025_notification_inbox\.sql/);
});
