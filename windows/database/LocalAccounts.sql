-- Workplan Studio for Windows: local user accounts (username and password sign-in).
-- Passwords are stored only as salted PBKDF2-SHA256 hashes computed by the web app.
-- Session cookies are random 256-bit tokens; only their SHA-256 hashes are stored here.
-- The web app's identity has EXECUTE permission only, so every account change goes
-- through these procedures, which re-check the caller's role in the database.

IF OBJECT_ID('dbo.LocalAccount','U') IS NULL
CREATE TABLE dbo.LocalAccount(
 Id uniqueidentifier NOT NULL CONSTRAINT PK_LocalAccount PRIMARY KEY DEFAULT NEWID(),
 Username nvarchar(64) COLLATE Latin1_General_100_CI_AS NOT NULL CONSTRAINT UQ_LocalAccount_Username UNIQUE,
 FullName nvarchar(160) NOT NULL,
 Email nvarchar(254) NOT NULL,
 Hash varchar(200) NOT NULL,
 Role varchar(16) NOT NULL CONSTRAINT CK_LocalAccount_Role CHECK (Role IN ('Administrator','Manager','Editor','Staff','Reader')),
 Enabled bit NOT NULL DEFAULT 1,
 MustChange bit NOT NULL DEFAULT 0,
 Failures int NOT NULL DEFAULT 0,
 LockedUntil datetime2 NULL,
 LastLoginUtc datetime2 NULL,
 CreatedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 Revision uniqueidentifier NOT NULL DEFAULT NEWID(),
 -- The identifier the rest of the schema stores for a person (it held Windows SIDs before).
 Sid AS CONVERT(varchar(184),'local:'+LOWER(CONVERT(char(36),Id))) PERSISTED
);
GO
IF OBJECT_ID('dbo.LocalSession','U') IS NULL
BEGIN
 CREATE TABLE dbo.LocalSession(
  Token binary(32) NOT NULL CONSTRAINT PK_LocalSession PRIMARY KEY,
  Account uniqueidentifier NOT NULL REFERENCES dbo.LocalAccount(Id) ON DELETE CASCADE,
  Expires datetime2 NOT NULL);
 CREATE INDEX IX_LocalSession_Expires ON dbo.LocalSession(Expires);
END;
GO
IF OBJECT_ID('dbo.LocalAudit','U') IS NULL
CREATE TABLE dbo.LocalAudit(
 Id bigint IDENTITY NOT NULL CONSTRAINT PK_LocalAudit PRIMARY KEY,
 AtUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 Actor nvarchar(64) NOT NULL,
 Event varchar(40) NOT NULL,
 Detail nvarchar(400) NOT NULL,
 Address varchar(45) NOT NULL);
GO

-- People who can be chosen as recipients of a shared project group.
CREATE OR ALTER VIEW dbo.CountyGroupRecipients AS
 SELECT Sid, Username AS Account FROM dbo.LocalAccount WHERE Enabled=1;
GO

-- Assignment sync directory: every local account, with role '' when disabled.
CREATE OR ALTER PROCEDURE dbo.AssignmentSyncState AS
BEGIN
 SET NOCOUNT ON;
 SELECT Enabled FROM dbo.AssignmentSyncSettings WITH(HOLDLOCK) WHERE Id=1;
 SELECT Sid,Username,CASE WHEN Enabled=1 THEN Role ELSE '' END,FullName,Email FROM dbo.LocalAccount;
END;
GO

-- Keeps the shared account directory (used by Planner pickers and group sharing) in step with local accounts.
CREATE OR ALTER PROCEDURE dbo.LocalSyncDirectory @id uniqueidentifier AS
BEGIN
 SET NOCOUNT ON;
 MERGE dbo.CountyAccount AS t
 USING (SELECT Sid,Username,CASE WHEN Enabled=1 THEN Role END AS Role FROM dbo.LocalAccount WHERE Id=@id) AS s
 ON t.Sid=s.Sid
 WHEN MATCHED THEN UPDATE SET Account=s.Username,WindowsRole=s.Role,AssignedRole=NULL
 WHEN NOT MATCHED THEN INSERT(Sid,Account,WindowsRole) VALUES(s.Sid,s.Username,s.Role);
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalSiteTitle AS
 SELECT SiteTitle FROM dbo.CountySettings WHERE Id=1;
GO

CREATE OR ALTER PROCEDURE dbo.LocalSetupNeeded AS
 SELECT CASE WHEN EXISTS(SELECT 1 FROM dbo.LocalAccount) THEN 0 ELSE 1 END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalCreateFirstAdmin
 @username nvarchar(64),@full nvarchar(160),@email nvarchar(254),@hash varchar(200),@address varchar(45)
AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 DECLARE @lock int;EXEC @lock=sys.sp_getapplock @Resource='Workplan accounts',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;
 IF @lock<0 THROW 50600,'Account change busy',1;
 IF EXISTS(SELECT 1 FROM dbo.LocalAccount) THROW 50601,'Setup is already complete',1;
 INSERT dbo.LocalAccount(Username,FullName,Email,Hash,Role) VALUES(@username,@full,@email,@hash,'Administrator');
 DECLARE @new uniqueidentifier=(SELECT Id FROM dbo.LocalAccount WHERE Username=@username);EXEC dbo.LocalSyncDirectory @new;
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address) VALUES(@username,'administrator-created',@username,@address);
 COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalSignInLookup @username nvarchar(64) AS
 SELECT Id,Hash,Enabled,MustChange,CASE WHEN LockedUntil>SYSUTCDATETIME() THEN 1 ELSE 0 END AS Locked
 FROM dbo.LocalAccount WHERE Username=@username;
GO

-- Five wrong passwords in a row lock the account for 15 minutes.
CREATE OR ALTER PROCEDURE dbo.LocalSignInFailed @id uniqueidentifier,@username nvarchar(64),@address varchar(45) AS
BEGIN
 SET NOCOUNT ON;
 IF @id IS NOT NULL
  UPDATE dbo.LocalAccount SET
   LockedUntil=CASE WHEN Failures>=4 THEN DATEADD(minute,15,SYSUTCDATETIME()) END,
   Failures=CASE WHEN Failures>=4 THEN 0 ELSE Failures+1 END
  WHERE Id=@id AND (LockedUntil IS NULL OR LockedUntil<=SYSUTCDATETIME());
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address) VALUES(LEFT(@username,64),'login-failed','',@address);
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalSignInSucceeded @id uniqueidentifier,@token binary(32),@hours int,@address varchar(45) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 DELETE dbo.LocalSession WHERE Expires<=SYSUTCDATETIME();
 UPDATE dbo.LocalAccount SET Failures=0,LockedUntil=NULL,LastLoginUtc=SYSUTCDATETIME() WHERE Id=@id AND Enabled=1;
 IF @@ROWCOUNT=0 THROW 50602,'Account unavailable',1;
 INSERT dbo.LocalSession(Token,Account,Expires) VALUES(@token,@id,DATEADD(hour,@hours,SYSUTCDATETIME()));
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address) SELECT Username,'login-success','',@address FROM dbo.LocalAccount WHERE Id=@id;
 COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalSessionResolve @token binary(32) AS
 SELECT a.Id,a.Username,a.FullName,a.Role,a.MustChange,a.Sid,a.Email
 FROM dbo.LocalSession s JOIN dbo.LocalAccount a ON a.Id=s.Account
 WHERE s.Token=@token AND s.Expires>SYSUTCDATETIME() AND a.Enabled=1;
GO

CREATE OR ALTER PROCEDURE dbo.LocalSignOut @token binary(32),@address varchar(45) AS
BEGIN
 SET NOCOUNT ON;
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address)
  SELECT a.Username,'logout','',@address FROM dbo.LocalSession s JOIN dbo.LocalAccount a ON a.Id=s.Account WHERE s.Token=@token;
 DELETE dbo.LocalSession WHERE Token=@token;
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalPasswordHash @id uniqueidentifier AS
 SELECT Hash FROM dbo.LocalAccount WHERE Id=@id AND Enabled=1;
GO

-- Changing your own password signs out your other sessions.
CREATE OR ALTER PROCEDURE dbo.LocalChangePassword @id uniqueidentifier,@hash varchar(200),@token binary(32),@address varchar(45) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 UPDATE dbo.LocalAccount SET Hash=@hash,MustChange=0,Revision=NEWID() WHERE Id=@id AND Enabled=1;
 DELETE dbo.LocalSession WHERE Account=@id AND Token<>@token;
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address) SELECT Username,'password-changed','',@address FROM dbo.LocalAccount WHERE Id=@id;
 COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalRequireAdministrator @actor uniqueidentifier AS
BEGIN
 IF NOT EXISTS(SELECT 1 FROM dbo.LocalAccount WHERE Id=@actor AND Role='Administrator' AND Enabled=1)
  THROW 50610,'Administrator required',1;
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalUserList @actor uniqueidentifier AS
BEGIN
 SET NOCOUNT ON;
 EXEC dbo.LocalRequireAdministrator @actor;
 SELECT Id,Username,FullName,Email,Role,Enabled,MustChange,LastLoginUtc,
  CASE WHEN LockedUntil>SYSUTCDATETIME() THEN 1 ELSE 0 END AS Locked,Revision
 FROM dbo.LocalAccount ORDER BY Username;
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalUserCreate @actor uniqueidentifier,@username nvarchar(64),@full nvarchar(160),
 @email nvarchar(254),@role varchar(16),@hash varchar(200),@address varchar(45) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 EXEC dbo.LocalRequireAdministrator @actor;
 IF EXISTS(SELECT 1 FROM dbo.LocalAccount WHERE Username=@username) THROW 50611,'That username is in use',1;
 INSERT dbo.LocalAccount(Username,FullName,Email,Hash,Role,MustChange) VALUES(@username,@full,@email,@hash,@role,1);
 DECLARE @new uniqueidentifier=(SELECT Id FROM dbo.LocalAccount WHERE Username=@username);EXEC dbo.LocalSyncDirectory @new;
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address) SELECT Username,'user-created',@username+' as '+@role,@address FROM dbo.LocalAccount WHERE Id=@actor;
 COMMIT;
END;
GO

-- Administrators cannot change their own role or disable themselves, and at least one
-- enabled administrator always remains.
CREATE OR ALTER PROCEDURE dbo.LocalUserUpdate @actor uniqueidentifier,@id uniqueidentifier,@full nvarchar(160),
 @email nvarchar(254),@role varchar(16),@enabled bit,@expected uniqueidentifier,@address varchar(45) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 DECLARE @lock int;EXEC @lock=sys.sp_getapplock @Resource='Workplan accounts',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;
 IF @lock<0 THROW 50600,'Account change busy',1;
 EXEC dbo.LocalRequireAdministrator @actor;
 DECLARE @oldRole varchar(16),@oldEnabled bit,@rev uniqueidentifier,@name nvarchar(64);
 SELECT @oldRole=Role,@oldEnabled=Enabled,@rev=Revision,@name=Username FROM dbo.LocalAccount WITH(UPDLOCK,HOLDLOCK) WHERE Id=@id;
 IF @rev IS NULL THROW 50612,'Account not found',1;
 IF @rev<>@expected THROW 50613,'Account changed',1;
 IF @id=@actor AND (@role<>@oldRole OR @enabled=0) THROW 50614,'Another administrator must change your role or disable your account',1;
 UPDATE dbo.LocalAccount SET FullName=@full,Email=@email,Role=@role,Enabled=@enabled,Revision=NEWID() WHERE Id=@id;
 IF NOT EXISTS(SELECT 1 FROM dbo.LocalAccount WHERE Role='Administrator' AND Enabled=1) THROW 50615,'Keep at least one administrator',1;
 IF @enabled=0 DELETE dbo.LocalSession WHERE Account=@id;
 EXEC dbo.LocalSyncDirectory @id;
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address) SELECT Username,'user-updated',
  @name+': '+@oldRole+CASE WHEN @oldRole<>@role THEN ' -> '+@role ELSE '' END
  +CASE WHEN @oldEnabled<>@enabled THEN CASE WHEN @enabled=1 THEN ', enabled' ELSE ', disabled' END ELSE '' END,@address
 FROM dbo.LocalAccount WHERE Id=@actor;
 COMMIT;
END;
GO

-- Sets a temporary password the person must change at next sign-in, and unlocks the account.
CREATE OR ALTER PROCEDURE dbo.LocalUserResetPassword @actor uniqueidentifier,@id uniqueidentifier,@hash varchar(200),@address varchar(45) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 EXEC dbo.LocalRequireAdministrator @actor;
 UPDATE dbo.LocalAccount SET Hash=@hash,MustChange=CASE WHEN @id=@actor THEN 0 ELSE 1 END,Failures=0,LockedUntil=NULL,Revision=NEWID() WHERE Id=@id;
 IF @@ROWCOUNT=0 THROW 50612,'Account not found',1;
 IF @id<>@actor DELETE dbo.LocalSession WHERE Account=@id;
 INSERT dbo.LocalAudit(Actor,Event,Detail,Address) SELECT a.Username,'password-reset',t.Username,@address
  FROM dbo.LocalAccount a CROSS JOIN dbo.LocalAccount t WHERE a.Id=@actor AND t.Id=@id;
 COMMIT;
END;
GO

CREATE OR ALTER PROCEDURE dbo.LocalAuditList @actor uniqueidentifier AS
BEGIN
 SET NOCOUNT ON;
 EXEC dbo.LocalRequireAdministrator @actor;
 SELECT TOP 300 AtUtc,Actor,Event,Detail,Address FROM dbo.LocalAudit ORDER BY Id DESC;
END;
GO
