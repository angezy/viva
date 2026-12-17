const sql = require("mssql");
const { createDashboardNotification } = require("./dashboardNotifications");

async function publishStripeNotification(pool, eventId, notice) {
  try {
    await createDashboardNotification(pool, notice);
    await pool.request().input("EventId", sql.NVarChar(255), eventId).query(`
      UPDATE [Integration].[WebhookEvents] SET [notification_recorded_at] = SYSUTCDATETIME(), [notification_pending] = 0
      WHERE [provider] = N'stripe' AND [event_id] = @EventId AND [notification_recorded_at] IS NULL
    `);
  } catch (error) {
    console.warn("Stripe notification remains pending:", error?.code || "notification_error");
  }
}

async function flushStripeNotifications(pool) {
  const { recordset } = await pool.request().query(`
    SELECT TOP (100) [event_id], [notification_payload] FROM [Integration].[WebhookEvents]
    WHERE [provider] = N'stripe' AND [notification_pending] = 1
    ORDER BY [received_at], [id]
  `);
  for (const row of recordset) await publishStripeNotification(pool, row.event_id, JSON.parse(row.notification_payload));
}

async function saveStripeDisputeState(transaction, dispute) {
  await transaction.request()
    .input("Id", sql.VarChar(100), dispute.id)
    .input("Status", sql.VarChar(40), dispute.status)
    .input("NeedsResponse", sql.Bit, dispute.needsResponse)
    .input("DueAt", sql.DateTime2(3), dispute.dueAt)
    .input("CreatedAt", sql.DateTime2(3), dispute.createdAt)
    .query(`
      MERGE [Integration].[NotificationStripeDisputes] WITH (HOLDLOCK) AS target
      USING (SELECT @Id AS [DisputeId]) AS source ON source.[DisputeId] = target.[DisputeId]
      WHEN MATCHED AND (@CreatedAt > target.[ProviderCreatedAt]
        OR (@CreatedAt = target.[ProviderCreatedAt] AND @NeedsResponse = 0 AND target.[NeedsResponse] = 1))
        THEN UPDATE SET [Status] = @Status, [NeedsResponse] = @NeedsResponse, [DueAt] = @DueAt,
          [ProviderCreatedAt] = @CreatedAt
      WHEN NOT MATCHED THEN INSERT ([DisputeId], [Status], [NeedsResponse], [DueAt], [ProviderCreatedAt])
        VALUES (@Id, @Status, @NeedsResponse, @DueAt, @CreatedAt);
    `);
}

module.exports = { flushStripeNotifications, publishStripeNotification, saveStripeDisputeState };
