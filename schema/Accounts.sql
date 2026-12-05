SET XACT_ABORT ON;
BEGIN TRANSACTION;
DECLARE @lock int;
EXEC @lock=sys.sp_getapplock @Resource='PlannerLocalAccountMigration',@LockMode='Exclusive',@LockOwner='Transaction';
IF @lock<0 THROW 51000,'Could not lock the account schema.',1;
IF DB_NAME()<>'MeridianPlanner' OR OBJECT_ID('dbo.MeridianWorkspace','U') IS NULL
 THROW 51001,'Expected the MeridianPlanner workspace.',1;
IF SCHEMA_ID('localid') IS NULL
BEGIN
 EXEC('CREATE SCHEMA localid AUTHORIZATION dbo');
 CREATE TABLE localid.Role (Name varchar(32) PRIMARY KEY);
 CREATE TABLE localid.Permission (Name varchar(32) PRIMARY KEY);
 CREATE TABLE localid.RolePermission(Role varchar(32) REFERENCES localid.Role(Name), Permission varchar(32) REFERENCES localid.Permission(Name), PRIMARY KEY(Role,Permission));
 CREATE TABLE localid.Person(
  Id uniqueidentifier PRIMARY KEY DEFAULT NEWID(), Username varchar(64) COLLATE Latin1_General_100_CI_AS UNIQUE NOT NULL,
  FullName nvarchar(160) NOT NULL, Email nvarchar(254) NOT NULL, Hash varchar(255) NOT NULL,
  Role varchar(32) NOT NULL REFERENCES localid.Role(Name), Enabled bit NOT NULL DEFAULT 1,
  MustChange bit NOT NULL DEFAULT 0, Failures int NOT NULL DEFAULT 0, LockedUntil datetime2 NULL,
  Revision uniqueidentifier NOT NULL DEFAULT NEWID());
 CREATE TABLE localid.UserPermission(Person uniqueidentifier REFERENCES localid.Person(Id) ON DELETE CASCADE, Permission varchar(32) REFERENCES localid.Permission(Name), Allowed bit NOT NULL, PRIMARY KEY(Person,Permission));
 CREATE TABLE localid.Session(Token binary(32) PRIMARY KEY, Person uniqueidentifier NOT NULL REFERENCES localid.Person(Id) ON DELETE CASCADE, Expires datetime2 NOT NULL);
 CREATE INDEX IX_LocalSessionExpiry ON localid.Session(Expires);
 CREATE TABLE localid.Bootstrap(Id tinyint PRIMARY KEY CHECK(Id=1), CompletedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME());
 CREATE TABLE localid.Audit(Id bigint IDENTITY PRIMARY KEY, AtUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), Actor nvarchar(100) NOT NULL, Event varchar(60) NOT NULL, Detail nvarchar(1000) NOT NULL);
 INSERT localid.Role VALUES ('Administrator'),('Project Manager'),('Contributor'),('Viewer');
 INSERT localid.Permission VALUES ('projects.view'),('projects.create'),('projects.edit'),('projects.delete'),('tasks.edit'),('tasks.assigned'),('resources.manage'),('reports.view'),('planner.access'),('users.manage');
 INSERT localid.RolePermission SELECT 'Administrator',Name FROM localid.Permission;
 INSERT localid.RolePermission SELECT 'Project Manager',Name FROM localid.Permission WHERE Name<>'users.manage';
 INSERT localid.RolePermission VALUES ('Viewer','projects.view'),('Viewer','planner.access'),('Viewer','reports.view'),('Contributor','projects.view'),('Contributor','tasks.assigned'),('Contributor','planner.access');
 GRANT SELECT ON SCHEMA::localid TO planner_app;
 GRANT INSERT,UPDATE,DELETE ON localid.Person TO planner_app;
 GRANT INSERT,DELETE ON localid.UserPermission TO planner_app;
 GRANT INSERT,DELETE ON localid.Session TO planner_app;
 GRANT INSERT ON localid.Audit TO planner_app;
 GRANT INSERT ON localid.Bootstrap TO planner_app;
END;
COMMIT;

GO
SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('localid.Appearance','U') IS NULL
BEGIN
 CREATE TABLE localid.Appearance(Id tinyint PRIMARY KEY CHECK(Id=1), Label nvarchar(60) NOT NULL, Subtitle nvarchar(80) NOT NULL);
 INSERT localid.Appearance VALUES(1,N'Workplan Studio',N'Project planner');
 GRANT SELECT,UPDATE ON localid.Appearance TO planner_app;
END;
COMMIT;
GO
-- Last sign-in time, kept on the account so the Users page need not scan the audit log.
IF COL_LENGTH('localid.Person','LastLoginUtc') IS NULL
 ALTER TABLE localid.Person ADD LastLoginUtc datetime2 NULL;
GO
-- Backfill from the audit log for accounts that have signed in before this column existed.
UPDATE p SET LastLoginUtc=a.Last
FROM localid.Person p
CROSS APPLY (SELECT MAX(AtUtc) AS Last FROM localid.Audit
  WHERE Actor COLLATE Latin1_General_100_CI_AS=p.Username AND Event='login-success') a
WHERE p.LastLoginUtc IS NULL AND a.Last IS NOT NULL;
GO
-- Optional audit retention. The app may only remove rows older than the retention period, and
-- never newer than 90 days, so it cannot erase recent history even if it is compromised.
CREATE OR ALTER PROCEDURE localid.PruneAudit @days int AS
BEGIN
 SET NOCOUNT ON;
 IF @days IS NULL OR @days<90 THROW 51010,'Audit retention must be at least 90 days.',1;
 DELETE TOP(5000) FROM localid.Audit WHERE AtUtc<DATEADD(day,-@days,SYSUTCDATETIME());
 SELECT @@ROWCOUNT;
END;
GO
GRANT EXECUTE ON localid.PruneAudit TO planner_app;
GO
-- ASP.NET Core data-protection keys (used for form anti-forgery tokens), kept in the database so
-- open forms survive app restarts and container rebuilds. Rows are added roughly every 90 days.
IF OBJECT_ID('localid.DataProtectionKey','U') IS NULL
BEGIN
 CREATE TABLE localid.DataProtectionKey(Id int IDENTITY PRIMARY KEY, FriendlyName nvarchar(200) NULL, Xml nvarchar(max) NOT NULL);
 GRANT INSERT ON localid.DataProtectionKey TO planner_app;
END;
