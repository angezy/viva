const sql = require("mssql");
const { cjTrackingConfigured } = require("./cjTracking");
const { recordDashboardNotification } = require("./dashboardNotifications");
const { readRules, DEFAULT_RULES } = require("./notificationPreferences");
const { notificationBucket, securityNotificationNotice, signalKey } = require("./notificationSignals");
const { flushStripeNotifications } = require("./stripeNotificationOutbox");

const HOUR = 3_600_000;

function paidOrderNotice(orderId, amount, currency, settings = DEFAULT_RULES, canonicalId = null) {
  const sameCurrency = String(currency || "").toUpperCase() === String(settings.storeCurrency).toUpperCase();
  const highValue = sameCurrency && Number(amount) >= settings.highValueOrderAmount;
  return {
    eventType: highValue ? "order.high_value" : "order.new_paid",
    title: highValue ? "High-value paid order" : "Website payment received",
    message: `Order ${orderId} was paid and created.`,
    path: /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(canonicalId || "")
      ? `/dashboard/orders?order=${canonicalId}` : "/dashboard/orders",
    eventKey: `order-paid:${orderId}`,
  };
}

async function publishPaidOrderNotice(pool, orderId, amount, currency) {
  const settings = await readRules(pool).catch(() => DEFAULT_RULES);
  const canonicalId = await pool.request().input("OrderId", sql.NVarChar(64), orderId)
    .query("SELECT TOP (1) Id FROM [Commerce].[Orders] WHERE LegacyOrderId = @OrderId ORDER BY CreatedAt DESC")
    .then(({ recordset }) => recordset[0]?.Id).catch(() => null);
  await recordDashboardNotification(paidOrderNotice(orderId, amount, currency, settings, canonicalId), pool);
}

async function emitRows(pool, rows, definition, path = "/dashboard/orders") {
  for (const row of rows) await recordDashboardNotification({ path, ...definition(row) }, pool);
}

async function recoverPaidOrders(pool, settings, now) {
  const { recordset } = await pool.request().input("Since", sql.DateTime2(3), new Date(now.getTime() - 7 * 24 * HOUR)).query(`
    SELECT TOP (100) c.[order_id], c.[total_amount], c.[currency], canonical.[Id] AS canonical_id
    FROM [Commerce].[SecureCheckoutSessions] c
    OUTER APPLY (SELECT TOP (1) o.[Id] FROM [Commerce].[Orders] o
      WHERE o.[LegacyOrderId] = c.[order_id] ORDER BY o.[CreatedAt] DESC) canonical
    WHERE c.[order_id] IS NOT NULL AND c.[paid_at] >= @Since AND c.[payment_status] = N'Paid'
      AND NOT EXISTS (SELECT 1 FROM dbo.Notifications n WHERE n.[EventKey] = CONCAT(N'order-paid:', c.[order_id]))
      AND NOT EXISTS (SELECT 1 FROM dbo.NotificationOccurrences n WHERE n.[EventKey] = CONCAT(N'order-paid:', c.[order_id]))
    ORDER BY c.[paid_at], c.[id]
  `);
  await emitRows(pool, recordset, (row) => paidOrderNotice(row.order_id, row.total_amount, row.currency, settings, row.canonical_id));
}

async function reviewCapturedOrders(pool, settings, now) {
  const { recordset } = await pool.request()
    .input("Since", sql.DateTime2(3), new Date(now.getTime() - 14 * 24 * HOUR))
    .input("Cutoff", sql.DateTime2(3), new Date(now.getTime() - settings.paidOrderGraceMinutes * 60_000))
    .query(`
      SELECT TOP (50) CONVERT(NVARCHAR(36), c.[id]) AS [id]
      FROM [Commerce].[SecureCheckoutSessions] c
      WHERE c.[payment_status] = N'Paid' AND c.[order_id] IS NULL AND c.[paid_at] BETWEEN @Since AND @Cutoff
        AND NOT EXISTS (SELECT 1 FROM dbo.NotificationOccurrences x WHERE x.[EventKey] = CONCAT(N'capture-no-order:', CONVERT(NVARCHAR(36), c.[id])))
      ORDER BY c.[paid_at], c.[id]
    `);
  await emitRows(pool, recordset, ({ id }) => ({
    eventType: "payment.captured_without_order", title: "Paid checkout has no order",
    message: `Checkout ${id} has a confirmed payment and is still missing a completed storefront order. Reconcile the checkout before taking payment action.`,
    path: "/dashboard/finance", eventKey: `capture-no-order:${id}`, groupingKey: `capture-no-order:${id}`,
  }));
}

async function reviewFulfillment(pool, settings, now) {
  const cjLive = cjTrackingConfigured() && /^true$/i.test(process.env.CJ_FULFILLMENT_ENABLED || "") && !/^true$/i.test(process.env.CJ_SANDBOX_MODE || "");
  const { recordset } = await pool.request()
    .input("Since", sql.DateTime2(3), new Date(now.getTime() - 14 * 24 * HOUR))
    .input("DispatchCutoff", sql.DateTime2(3), new Date(now.getTime() - settings.missingTrackingHours * HOUR))
    .input("SubmitCutoff", sql.DateTime2(3), new Date(now.getTime() - settings.paidOrderGraceMinutes * 60_000))
    .input("SupplierCutoff", sql.DateTime2(3), new Date(now.getTime() - settings.supplierProcessingHours * HOUR))
    .input("CjLive", sql.Bit, cjLive)
    .query(`
      WITH activeOrders AS (
        SELECT o.[OrderId], o.[PlacedAt], o.[ShippedAt], o.[TrackingNumber], f.[CjOrderId], f.[SubmittedAt], f.[CjStatus]
        FROM [Commerce].[StorefrontOrders] o
        LEFT JOIN [Commerce].[CjFulfillmentOrders] f ON f.[OrderId] = o.[OrderId] AND f.[UserId] = o.[UserId]
        WHERE o.[PaymentStatus] = N'Paid' AND o.[PlacedAt] >= @Since AND o.[DeliveredAt] IS NULL
          AND o.[Status] NOT IN (N'Cancelled', N'Canceled', N'Refunded', N'Delivered')
      ), candidates AS (
        SELECT [OrderId], N'shipping.tracking_missing' AS [EventType] FROM activeOrders
          WHERE [ShippedAt] <= @DispatchCutoff AND NULLIF(LTRIM(RTRIM([TrackingNumber])), N'') IS NULL
        UNION ALL
        SELECT [OrderId], N'order.paid_but_not_submitted_to_supplier' FROM activeOrders
          WHERE @CjLive = 1 AND [PlacedAt] <= @SubmitCutoff AND [CjOrderId] IS NULL AND [ShippedAt] IS NULL
        UNION ALL
        SELECT [OrderId], N'cj.processing_delayed' FROM activeOrders
          WHERE @CjLive = 1 AND [SubmittedAt] <= @SupplierCutoff AND [ShippedAt] IS NULL
            AND UPPER([CjStatus]) IN (N'PAID', N'PENDING', N'UNSHIPPED', N'PROCESSING', N'AWAITING_SHIPMENT')
      )
      SELECT TOP (100) c.[OrderId], c.[EventType] FROM candidates c
      WHERE NOT EXISTS (SELECT 1 FROM dbo.NotificationOccurrences n WHERE n.[EventKey] = CONCAT(c.[EventType], N':', c.[OrderId]))
      ORDER BY c.[OrderId], c.[EventType]
    `);
  const definitions = {
    "shipping.tracking_missing": ["Shipped order is missing tracking", "The shipment has no tracking number after the configured grace period."],
    "order.paid_but_not_submitted_to_supplier": ["Paid order not submitted to CJ", "The paid order has no linked supplier order after the configured grace period."],
    "cj.processing_delayed": ["CJ order is still processing", "The linked supplier order has passed the configured processing window without a recorded dispatch."],
  };
  await emitRows(pool, recordset, (row) => {
    const [title, message] = definitions[row.EventType];
    const key = `${row.EventType}:${row.OrderId}`;
    return { eventType: row.EventType, title, message: `${message} Order ${row.OrderId}.`, eventKey: key, groupingKey: key };
  });
}

async function reviewTickets(pool, settings, now) {
  const { recordset } = await pool.request()
    .input("Since", sql.DateTime2(3), new Date(now.getTime() - 14 * 24 * HOUR))
    .input("Cutoff", sql.DateTime2(3), new Date(now.getTime() - settings.unansweredSupportHours * HOUR))
    .query(`
      SELECT TOP (50) t.[id] AS [TicketId], m.[id] AS [MessageId]
      FROM dbo.tickets t
      CROSS APPLY (
        SELECT TOP (1) x.[id], x.[created_at], x.[sender_type]
        FROM dbo.ticket_messages x WHERE x.[ticket_id] = t.[id] AND x.[visibility] = N'public'
        ORDER BY x.[id] DESC
      ) m
      WHERE t.[status] IN (N'New', N'Open', N'In Progress') AND m.[sender_type] = N'customer'
        AND m.[created_at] BETWEEN @Since AND @Cutoff AND NOT EXISTS (
          SELECT 1 FROM dbo.NotificationOccurrences n WHERE n.[EventKey] = CONCAT(N'ticket-overdue:', m.[id])
        )
      ORDER BY m.[created_at], m.[id]
    `);
  await emitRows(pool, recordset, (row) => ({
    eventType: "customer.support_deadline_exceeded", title: "Customer reply is overdue",
    message: "The latest customer message is still unanswered after the configured support window.",
    path: `/dashboard/tikects/${row.TicketId}`, eventKey: `ticket-overdue:${row.MessageId}`, groupingKey: `ticket-overdue:${row.TicketId}`,
  }));
}

function paymentFailureSpike(row, settings) {
  const { currentCount, previousCount, currentFailures, previousFailures } = row;
  if (currentCount < settings.failedPaymentSampleSize || previousCount < settings.failedPaymentSampleSize || currentFailures < 3) return false;
  const currentRate = currentFailures / currentCount;
  const previousRate = previousFailures / previousCount;
  return currentRate * 100 >= settings.failedPaymentRatePercent && currentRate - previousRate >= 0.05 && currentRate >= previousRate * 1.5;
}

async function reviewPaymentFailureRate(pool, settings, now) {
  const end = Math.floor(now.getTime() / HOUR) * HOUR;
  const start = end - HOUR;
  const { recordset } = await pool.request()
    .input("PreviousStart", sql.DateTime2(3), new Date(start - 7 * 24 * HOUR))
    .input("PreviousEnd", sql.DateTime2(3), new Date(end - 7 * 24 * HOUR))
    .input("Start", sql.DateTime2(3), new Date(start))
    .input("End", sql.DateTime2(3), new Date(end))
    .query(`
      SELECT
        COUNT(CASE WHEN [created_at] >= @Start THEN 1 END) AS [currentCount],
        COUNT(CASE WHEN [created_at] < @Start THEN 1 END) AS [previousCount],
        COUNT(CASE WHEN [created_at] >= @Start AND [checkout_status] = N'PaymentFailed' THEN 1 END) AS [currentFailures],
        COUNT(CASE WHEN [created_at] < @Start AND [checkout_status] = N'PaymentFailed' THEN 1 END) AS [previousFailures]
      FROM [Commerce].[SecureCheckoutSessions]
      WHERE ([created_at] >= @Start AND [created_at] < @End OR [created_at] >= @PreviousStart AND [created_at] < @PreviousEnd)
        AND ([checkout_status] = N'PaymentFailed' OR [payment_status] IN (N'Paid', N'Refunded'))
    `);
  if (paymentFailureSpike(recordset[0], settings)) await recordDashboardNotification({
    eventType: "payment.failure_spike", title: "Stripe payment failures increased",
    message: "The share of observed checkout outcomes with payment failures rose above the configured threshold and the comparison window.",
    path: "/dashboard/finance", eventKey: `stripe-failure-spike:${start}`, groupingKey: "stripe-failure-spike",
  }, pool);
}

async function reviewDisputeDeadlines(pool, settings, now) {
  const { recordset } = await pool.request().input("Now", sql.DateTime2(3), now)
    .input("Cutoff", sql.DateTime2(3), new Date(now.getTime() + settings.disputeDeadlineHours * HOUR))
    .query(`
      SELECT TOP (50) d.[DisputeId], d.[DueAt]
      FROM [Integration].[NotificationStripeDisputes] d
      WHERE d.[NeedsResponse] = 1 AND d.[DueAt] > @Now AND d.[DueAt] <= @Cutoff
        AND NOT EXISTS (SELECT 1 FROM dbo.NotificationOccurrences n WHERE n.[EventKey] =
          CONCAT(N'stripe-dispute-deadline:', d.[DisputeId], N':', CONVERT(NVARCHAR(30), d.[DueAt], 126)))
      ORDER BY d.[DueAt], d.[DisputeId]
    `);
  const dueKey = (date) => date.toISOString().replace(/(?:\.000)?Z$/, "");
  await emitRows(pool, recordset, ({ DisputeId, DueAt }) => ({
    eventType: "payment.dispute_deadline_approaching", title: "Stripe dispute deadline approaching",
    message: `Stripe expects a response by ${DueAt.toISOString()}. Review and submit evidence in Stripe.`,
    path: "/dashboard/finance", eventKey: `stripe-dispute-deadline:${DisputeId}:${dueKey(DueAt)}`,
    groupingKey: `stripe-dispute:${DisputeId}`,
  }));
}

async function reviewSecurityEvents(pool, now) {
  const { recordsets } = await pool.request()
    .input("Since", sql.DateTime2(3), new Date(now.getTime() - 15 * 60_000))
    .query(`
      SELECT [actor_hash] FROM [Integration].[SecurityEvents]
      WHERE [event_type] = N'auth.staff_login_failed' AND [actor_hash] IS NOT NULL AND [created_at] >= @Since
      GROUP BY [actor_hash] HAVING COUNT_BIG(*) >= 5;
      SELECT COUNT_BIG(*) AS [InvalidSignatures] FROM [Integration].[SecurityEvents]
      WHERE [event_type] = N'webhook.stripe_invalid_signature' AND [created_at] >= @Since;
      SELECT TOP (100) [id], [event_type], [metadata_json]
      FROM [Integration].[SecurityEvents]
      WHERE [event_type] IN (N'admin.account_created', N'admin.user_updated', N'admin.integration_config_updated') AND [created_at] >= @Since
      ORDER BY [id];
    `);
  const bucket = notificationBucket(now, 15);
  for (const row of recordsets[0]) {
    const eventType = "security.multiple_failed_logins";
    await recordDashboardNotification({
      eventType, title: "Repeated failed staff sign-ins",
      message: "At least five sign-in attempts failed for a staff account within 15 minutes.",
      path: "/dashboard/user", eventKey: signalKey(eventType, `${row.actor_hash}:${bucket}`),
      groupingKey: signalKey(eventType, row.actor_hash),
    }, pool);
  }
  if (Number(recordsets[1][0].InvalidSignatures) >= 5) await recordDashboardNotification({
    eventType: "security.unauthorized_access", title: "Repeated invalid Stripe webhook signatures",
    message: "Webhook requests were rejected. Check the Stripe signing configuration and server security logs.",
    path: "/dashboard/integrations", eventKey: `stripe-invalid-signatures:${bucket}`, groupingKey: "stripe-invalid-signatures",
  }, pool);
  for (const row of recordsets[2]) {
    const notice = securityNotificationNotice(row.event_type, row.id, JSON.parse(row.metadata_json || "{}"));
    if (notice) await recordDashboardNotification(notice, pool);
  }
}

async function reviewVerifiedContributionLoss(pool, now) {
  const { recordset } = await pool.request().input("Since", sql.DateTime2(3), new Date(now.getTime() - 14 * 24 * HOUR)).query(`
    SELECT TOP (50) o.[OrderNumber]
    FROM [Commerce].[Orders] o
    JOIN [Commerce].[SupplierOrders] so ON so.[OrderId] = o.[Id]
    JOIN [ERP].[SupplierBills] bill ON bill.[SupplierOrderId] = so.[Id] AND bill.[Currency] = o.[Currency]
    WHERE o.[PaymentStatus] = N'Paid' AND o.[CreatedAt] >= @Since AND bill.[Status] = N'Paid'
      AND bill.[PaidAmount] >= bill.[TotalAmount] AND bill.[SubtotalAmount] > 0
      AND NOT EXISTS (
        SELECT 1 FROM dbo.NotificationOccurrences n WHERE n.[EventKey] = CONCAT(N'order-loss-bound:', o.[OrderNumber])
      )
    GROUP BY o.[OrderNumber], o.[TotalAmount]
    HAVING SUM(bill.[SubtotalAmount]) > o.[TotalAmount]
    ORDER BY o.[OrderNumber]
  `);
  await emitRows(pool, recordset, (row) => ({
    eventType: "order.negative_profit", title: "Verified supplier costs exceed the order total",
    message: `Paid supplier bills for order ${row.OrderNumber} exceed its gross sale. Contribution is negative against those recorded costs. Final net profit depends on full reconciliation.`,
    path: "/dashboard/finance", eventKey: `order-loss-bound:${row.OrderNumber}`,
  }));
}

async function resolveVerifiedIncidents(pool) {
  await pool.request().query(`
    SET XACT_ABORT ON;
    BEGIN TRANSACTION;
    DECLARE @Resolved TABLE (NotificationId INT, AssignedUserId INT);
    UPDATE n SET [ResolvedAt] = SYSUTCDATETIME()
    OUTPUT INSERTED.[NotificationId], INSERTED.[AssignedUserId] INTO @Resolved
    FROM dbo.Notifications n
    WHERE n.[ResolvedAt] IS NULL AND (
      (n.[EventType] = N'payment.captured_without_order' AND EXISTS (
        SELECT 1 FROM [Commerce].[SecureCheckoutSessions] c
        WHERE n.[GroupingKey] = CONCAT(n.[EventType], N':capture-no-order:', CONVERT(NVARCHAR(36), c.[id])) AND c.[order_id] IS NOT NULL
      )) OR (n.[EventType] = N'payment.dispute_deadline_approaching' AND EXISTS (
        SELECT 1 FROM [Integration].[NotificationStripeDisputes] d
        WHERE n.[GroupingKey] = CONCAT(n.[EventType], N':stripe-dispute:', d.[DisputeId]) AND d.[NeedsResponse] = 0
      )) OR (n.[EventType] = N'shipping.tracking_missing' AND EXISTS (
        SELECT 1 FROM [Commerce].[StorefrontOrders] o
        WHERE n.[GroupingKey] = CONCAT(n.[EventType], N':shipping.tracking_missing:', o.[OrderId])
          AND (NULLIF(LTRIM(RTRIM(o.[TrackingNumber])), N'') IS NOT NULL OR o.[DeliveredAt] IS NOT NULL OR o.[Status] IN (N'Cancelled', N'Canceled'))
      )) OR (n.[EventType] IN (N'order.paid_but_not_submitted_to_supplier', N'cj.processing_delayed') AND EXISTS (
        SELECT 1 FROM [Commerce].[StorefrontOrders] o
        LEFT JOIN [Commerce].[CjFulfillmentOrders] f ON f.[OrderId] = o.[OrderId] AND f.[UserId] = o.[UserId]
        WHERE n.[GroupingKey] = CONCAT(n.[EventType], N':', n.[EventType], N':', o.[OrderId])
          AND (o.[ShippedAt] IS NOT NULL OR o.[Status] IN (N'Cancelled', N'Canceled', N'Refunded')
            OR (n.[EventType] = N'order.paid_but_not_submitted_to_supplier' AND f.[CjOrderId] IS NOT NULL))
      )) OR (n.[EventType] = N'customer.support_deadline_exceeded' AND EXISTS (
        SELECT 1 FROM dbo.tickets t
        OUTER APPLY (SELECT TOP (1) x.[sender_type] FROM dbo.ticket_messages x
          WHERE x.[ticket_id] = t.[id] AND x.[visibility] = N'public' ORDER BY x.[id] DESC) latest
        WHERE n.[GroupingKey] = CONCAT(n.[EventType], N':ticket-overdue:', t.[id])
          AND (t.[status] IN (N'Resolved', N'Closed') OR latest.[sender_type] IN (N'agent', N'admin'))
      ))
    );
    INSERT INTO dbo.NotificationHistory ([NotificationId], [Action], [AssignedUserId])
      SELECT [NotificationId], N'auto_resolved', [AssignedUserId] FROM @Resolved;
    COMMIT;
  `);
}

async function runNotificationRules({ pool, settings = DEFAULT_RULES, now = new Date() }) {
  const rules = [
    ["stripe_outbox", flushStripeNotifications],
    ["paid_orders", (db) => recoverPaidOrders(db, settings, now)],
    ["captured_orders", (db) => reviewCapturedOrders(db, settings, now)],
    ["fulfillment", (db) => reviewFulfillment(db, settings, now)],
    ["support", (db) => reviewTickets(db, settings, now)],
    ["disputes", (db) => reviewDisputeDeadlines(db, settings, now)],
    ["payment_failures", (db) => reviewPaymentFailureRate(db, settings, now)],
    ["verified_order_loss", (db) => reviewVerifiedContributionLoss(db, now)],
    ["security", (db) => reviewSecurityEvents(db, now)],
    ["resolve", resolveVerifiedIncidents],
  ];
  for (const [name, rule] of rules) {
    try { await rule(pool); }
    catch (error) { console.warn(`Notification rule ${name} failed:`, error?.code || "rule_error"); }
  }
}

module.exports = { paidOrderNotice, paymentFailureSpike, publishPaidOrderNotice, runNotificationRules };
