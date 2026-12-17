/* Stripe alerts are retained alongside the verified event that produced them. */
IF COL_LENGTH(N'Integration.WebhookEvents', N'notification_payload') IS NULL
  ALTER TABLE [Integration].[WebhookEvents] ADD [notification_payload] NVARCHAR(MAX) NULL;
IF COL_LENGTH(N'Integration.WebhookEvents', N'notification_recorded_at') IS NULL
  ALTER TABLE [Integration].[WebhookEvents] ADD [notification_recorded_at] DATETIME2(3) NULL;
IF COL_LENGTH(N'Integration.WebhookEvents', N'notification_pending') IS NULL
  ALTER TABLE [Integration].[WebhookEvents] ADD [notification_pending] BIT NOT NULL
    CONSTRAINT [DF_WebhookEvents_notification_pending] DEFAULT (0);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [object_id] = OBJECT_ID(N'[Integration].[WebhookEvents]') AND [name] = N'IX_WebhookEvents_pending_notification')
  CREATE INDEX [IX_WebhookEvents_pending_notification]
    ON [Integration].[WebhookEvents]([provider], [received_at], [id])
    WHERE [notification_pending] = 1;
GO

IF OBJECT_ID(N'[Integration].[NotificationStripeDisputes]', N'U') IS NULL
BEGIN
  CREATE TABLE [Integration].[NotificationStripeDisputes] (
    [DisputeId] VARCHAR(100) NOT NULL PRIMARY KEY,
    [Status] VARCHAR(40) NOT NULL,
    [NeedsResponse] BIT NOT NULL,
    [DueAt] DATETIME2(3) NULL,
    [ProviderCreatedAt] DATETIME2(3) NOT NULL
  );
  CREATE INDEX [IX_NotificationStripeDisputes_DueAt]
    ON [Integration].[NotificationStripeDisputes]([NeedsResponse], [DueAt]);
END;
GO
