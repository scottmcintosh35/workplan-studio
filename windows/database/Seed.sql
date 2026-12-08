-- Workplan Studio for Windows: starting rows for a new, empty workspace.
-- Safe to run more than once; existing rows are kept.

IF NOT EXISTS(SELECT 1 FROM dbo.MeridianWorkspace WHERE Id=1)
 INSERT dbo.MeridianWorkspace(Id,Revision,Payload,SavedUtc,SavedBy) VALUES(1,NEWID(),N'[]',SYSUTCDATETIME(),N'Setup');
IF NOT EXISTS(SELECT 1 FROM dbo.CountySettings WHERE Id=1)
 INSERT dbo.CountySettings(Id,SiteTitle,Revision) VALUES(1,N'Workplan Studio',NEWID());
-- Key that signs native project archives exported from this site.
IF NOT EXISTS(SELECT 1 FROM dbo.MeridianArchiveIdentity WHERE Id=1)
 INSERT dbo.MeridianArchiveIdentity(Id,SigningKey) VALUES(1,CRYPT_GEN_RANDOM(32));
IF NOT EXISTS(SELECT 1 FROM dbo.AssignmentSyncSettings WHERE Id=1)
 INSERT dbo.AssignmentSyncSettings(Id,Enabled) VALUES(1,0);
IF NOT EXISTS(SELECT 1 FROM dbo.BoardMigration WHERE Version=1)
 INSERT dbo.BoardMigration(Version) VALUES(1);
GO
