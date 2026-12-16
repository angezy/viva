-- Store the supplier retail quote separately from the saved buy and selling prices.
SET NOCOUNT ON;
SET XACT_ABORT ON;

BEGIN TRY
  BEGIN TRANSACTION;

  IF COL_LENGTH(N'Integration.CjImportMappings', N'CjRrpMin') IS NULL
    ALTER TABLE [Integration].[CjImportMappings] ADD [CjRrpMin] DECIMAL(19,4) NULL;
  IF COL_LENGTH(N'Integration.CjImportMappings', N'CjRrpMax') IS NULL
    ALTER TABLE [Integration].[CjImportMappings] ADD [CjRrpMax] DECIMAL(19,4) NULL;

  IF NOT EXISTS (
    SELECT 1 FROM sys.check_constraints
    WHERE [parent_object_id] = OBJECT_ID(N'[Integration].[CjImportMappings]')
      AND [name] = N'CK_CjImportMappings_Rrp'
  )
    EXEC sys.sp_executesql N'
      ALTER TABLE [Integration].[CjImportMappings] WITH CHECK
      ADD CONSTRAINT [CK_CjImportMappings_Rrp] CHECK (
        ([CjRrpMin] IS NULL AND [CjRrpMax] IS NULL)
        OR ([CjRrpMin] IS NOT NULL AND [CjRrpMax] IS NOT NULL AND [CjRrpMin] > 0 AND [CjRrpMax] >= [CjRrpMin])
      );';

  IF NOT EXISTS (SELECT 1 FROM [dbo].[WeluxoMigrationHistory] WHERE [MigrationId] = N'024_cj_import_rrp')
    INSERT INTO [dbo].[WeluxoMigrationHistory] ([MigrationId], [Description])
    VALUES (N'024_cj_import_rrp', N'Store supplier RRP ranges on CJ import mappings.');

  COMMIT TRANSACTION;
END TRY
BEGIN CATCH
  IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
  THROW;
END CATCH;
