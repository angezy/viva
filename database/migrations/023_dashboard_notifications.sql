IF OBJECT_ID(N'dbo.Notifications', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.Notifications (
        NotificationId INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        Title NVARCHAR(200) NULL,
        Message NVARCHAR(MAX) NULL,
        CreatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        IsRead BIT NOT NULL DEFAULT (0),
        IsVisible BIT NOT NULL DEFAULT (1)
    );
END;
GO

IF COL_LENGTH(N'dbo.Notifications', N'DashboardPath') IS NULL
    ALTER TABLE dbo.Notifications ADD DashboardPath NVARCHAR(300) NULL;
IF COL_LENGTH(N'dbo.Notifications', N'EventKey') IS NULL
    ALTER TABLE dbo.Notifications ADD EventKey NVARCHAR(200) NULL;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.Notifications') AND name = N'UX_Notifications_EventKey')
    CREATE UNIQUE INDEX UX_Notifications_EventKey ON dbo.Notifications (EventKey) WHERE EventKey IS NOT NULL;
GO

IF OBJECT_ID(N'dbo.DashboardPushSubscriptions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.DashboardPushSubscriptions (
        EndpointHash CHAR(64) NOT NULL PRIMARY KEY,
        Endpoint NVARCHAR(2048) NOT NULL,
        UserId INT NOT NULL REFERENCES dbo.User_tbl (UserID) ON DELETE CASCADE,
        P256dh VARCHAR(87) NOT NULL,
        AuthSecret VARCHAR(22) NOT NULL,
        ApplicationKey VARCHAR(87) COLLATE Latin1_General_100_BIN2 NOT NULL,
        [Version] ROWVERSION NOT NULL
    );
    CREATE INDEX IX_DashboardPushSubscriptions_UserId ON dbo.DashboardPushSubscriptions (UserId);
END;
GO
