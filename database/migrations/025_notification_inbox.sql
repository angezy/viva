IF COL_LENGTH(N'dbo.Notifications', N'EventType') IS NULL
BEGIN
    ALTER TABLE dbo.Notifications ADD
        EventType VARCHAR(100) NOT NULL CONSTRAINT DF_Notifications_EventType DEFAULT ('dashboard.manual'),
        Category VARCHAR(32) NOT NULL CONSTRAINT DF_Notifications_Category DEFAULT ('dashboard'),
        Priority TINYINT NOT NULL CONSTRAINT DF_Notifications_Priority DEFAULT (2),
        RequiredPermission VARCHAR(60) NULL,
        RequiresAction BIT NOT NULL CONSTRAINT DF_Notifications_RequiresAction DEFAULT (0),
        GroupingKey NVARCHAR(160) NULL,
        OccurrenceCount INT NOT NULL CONSTRAINT DF_Notifications_OccurrenceCount DEFAULT (1),
        LastOccurredAt DATETIME2(3) NULL,
        AcknowledgedAt DATETIME2(3) NULL,
        ResolvedAt DATETIME2(3) NULL,
        AssignedUserId INT NULL,
        TargetUserId INT NULL,
        PushRevision INT NOT NULL CONSTRAINT DF_Notifications_PushRevision DEFAULT (0),
        CONSTRAINT CK_Notifications_Priority CHECK (Priority BETWEEN 0 AND 3),
        CONSTRAINT CK_Notifications_Target CHECK (TargetUserId IS NULL OR TargetUserId > 0);
END;
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.Notifications') AND name = N'UX_Notifications_OpenGroup')
    CREATE UNIQUE INDEX UX_Notifications_OpenGroup ON dbo.Notifications (GroupingKey)
    INCLUDE (ResolvedAt) WHERE GroupingKey IS NOT NULL AND ResolvedAt IS NULL;
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID(N'dbo.Notifications') AND name = N'IX_Notifications_Audience')
    CREATE INDEX IX_Notifications_Audience ON dbo.Notifications (RequiredPermission, NotificationId DESC)
    INCLUDE (Priority, Category, IsRead, IsVisible, ResolvedAt, AssignedUserId, TargetUserId);
GO

IF OBJECT_ID(N'dbo.NotificationRecipients', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.NotificationRecipients (
        NotificationId INT NOT NULL REFERENCES dbo.Notifications (NotificationId) ON DELETE CASCADE,
        UserId INT NOT NULL REFERENCES dbo.User_tbl (UserID) ON DELETE CASCADE,
        IsRead BIT NOT NULL,
        IsArchived BIT NOT NULL,
        SnoozedUntil DATETIME2(3) NULL,
        UpdatedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT PK_NotificationRecipients PRIMARY KEY (UserId, NotificationId)
    );
    CREATE INDEX IX_NotificationRecipients_NotificationId ON dbo.NotificationRecipients (NotificationId);
END;
GO

IF OBJECT_ID(N'dbo.NotificationOccurrences', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.NotificationOccurrences (
        EventKey NVARCHAR(200) NOT NULL PRIMARY KEY,
        NotificationId INT NOT NULL REFERENCES dbo.Notifications (NotificationId) ON DELETE CASCADE,
        DashboardPath NVARCHAR(300) NULL,
        OccurredAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_NotificationOccurrences_NotificationId ON dbo.NotificationOccurrences (NotificationId);
END;
GO

IF OBJECT_ID(N'dbo.NotificationHistory', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.NotificationHistory (
        HistoryId BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        NotificationId INT NOT NULL REFERENCES dbo.Notifications (NotificationId) ON DELETE CASCADE,
        ActorUserId INT NULL,
        Action VARCHAR(24) NOT NULL,
        AssignedUserId INT NULL,
        RecordedAt DATETIME2(3) NOT NULL DEFAULT SYSUTCDATETIME()
    );
    CREATE INDEX IX_NotificationHistory_NotificationId ON dbo.NotificationHistory (NotificationId, HistoryId DESC);
END;
GO
