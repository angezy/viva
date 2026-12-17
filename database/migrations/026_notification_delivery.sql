IF COL_LENGTH(N'dbo.Notifications', N'PushScheduledRevision') IS NULL
    ALTER TABLE dbo.Notifications ADD PushScheduledRevision INT NOT NULL CONSTRAINT DF_Notifications_PushScheduledRevision DEFAULT (0);
GO

IF COL_LENGTH(N'dbo.DashboardPushSubscriptions', N'SessionJti') IS NULL
    ALTER TABLE dbo.DashboardPushSubscriptions ADD
        SessionJti UNIQUEIDENTIFIER NULL,
        DeviceLabel NVARCHAR(100) NOT NULL CONSTRAINT DF_DashboardPushSubscriptions_DeviceLabel DEFAULT (N'Browser'),
        UpdatedAt DATETIME2(3) NOT NULL CONSTRAINT DF_DashboardPushSubscriptions_UpdatedAt DEFAULT SYSUTCDATETIME();
GO

IF OBJECT_ID(N'dbo.DashboardNotificationPreferences', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DashboardNotificationPreferences (
        UserId INT NOT NULL PRIMARY KEY REFERENCES dbo.User_tbl (UserID) ON DELETE CASCADE,
        SettingsJson NVARCHAR(MAX) NOT NULL CHECK (ISJSON(SettingsJson) = 1),
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
END;
GO

IF OBJECT_ID(N'dbo.DashboardNotificationJobs', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DashboardNotificationJobs (
        JobName VARCHAR(60) NOT NULL PRIMARY KEY,
        NextRunAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        LeaseId UNIQUEIDENTIFIER NULL,
        LeaseUntil DATETIME2(3) NULL,
        SettingsJson NVARCHAR(MAX) NULL CHECK (SettingsJson IS NULL OR ISJSON(SettingsJson) = 1)
    );
    INSERT INTO dbo.DashboardNotificationJobs (JobName) VALUES ('business-rules');
END;
GO

IF OBJECT_ID(N'dbo.DashboardPushDeliveries', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DashboardPushDeliveries (
        DeliveryId BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        NotificationId INT NULL REFERENCES dbo.Notifications (NotificationId) ON DELETE CASCADE,
        PushRevision INT NOT NULL DEFAULT (0),
        UserId INT NOT NULL,
        EndpointHash CHAR(64) NOT NULL,
        SubscriptionVersion BINARY(8) NOT NULL,
        [Status] VARCHAR(25) NOT NULL DEFAULT ('Pending')
            CHECK ([Status] IN ('Pending','AcceptedByProvider','Expired','Skipped','Dead')),
        AttemptCount INT NOT NULL DEFAULT (0),
        AvailableAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        CreatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        FinishedAt DATETIME2(3) NULL,
        LeaseId UNIQUEIDENTIFIER NULL,
        LeaseUntil DATETIME2(3) NULL,
        OutcomeCode VARCHAR(40) NULL
    );
    CREATE UNIQUE INDEX UX_DashboardPushDeliveries_EventDevice
        ON dbo.DashboardPushDeliveries (NotificationId, PushRevision, EndpointHash)
        WHERE NotificationId IS NOT NULL;
    CREATE INDEX IX_DashboardPushDeliveries_Due
        ON dbo.DashboardPushDeliveries (AvailableAt, DeliveryId)
        INCLUDE (LeaseUntil) WHERE [Status] = 'Pending';
    CREATE INDEX IX_DashboardPushDeliveries_TestThrottle
        ON dbo.DashboardPushDeliveries (UserId, CreatedAt) WHERE NotificationId IS NULL;
    CREATE INDEX IX_DashboardPushDeliveries_Retention
        ON dbo.DashboardPushDeliveries (FinishedAt) WHERE FinishedAt IS NOT NULL;
END;
GO
