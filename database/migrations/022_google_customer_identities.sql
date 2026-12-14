/* Google sign-in binds a verified Google subject to a Viva customer ID. */
SET NOCOUNT ON;
SET XACT_ABORT ON;

IF OBJECT_ID(N'[Security].[GoogleIdentities]', N'U') IS NULL
BEGIN
  BEGIN TRANSACTION;
  CREATE TABLE [Security].[GoogleIdentities] (
    [UserId] INT NOT NULL,
    [GoogleSubject] VARCHAR(255) COLLATE Latin1_General_100_BIN2 NOT NULL,
    CONSTRAINT [PK_GoogleIdentities] PRIMARY KEY ([UserId]),
    CONSTRAINT [UQ_GoogleIdentities_GoogleSubject] UNIQUE ([GoogleSubject])
  );

  IF OBJECT_ID(N'[dbo].[User_tbl]', N'U') IS NOT NULL
    EXEC(N'ALTER TABLE [Security].[GoogleIdentities] ADD CONSTRAINT [FK_GoogleIdentities_User]
      FOREIGN KEY ([UserId]) REFERENCES [dbo].[User_tbl] ([UserID]) ON DELETE CASCADE');
  ELSE
    EXEC(N'ALTER TABLE [Security].[GoogleIdentities] ADD CONSTRAINT [FK_GoogleIdentities_Customer]
      FOREIGN KEY ([UserId]) REFERENCES [CRM].[Customers] ([LegacyUserId]) ON DELETE CASCADE');
  COMMIT TRANSACTION;
END;
