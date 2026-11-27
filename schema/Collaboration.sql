IF OBJECT_ID('dbo.MeridianChange') IS NULL
CREATE TABLE dbo.MeridianChange(
 ChangeId bigint IDENTITY PRIMARY KEY, ChangedUtc datetime2 NOT NULL, Actor nvarchar(256) NOT NULL,
 AfterRevision uniqueidentifier NOT NULL, BeforePayload varbinary(max) NULL
);
IF OBJECT_ID('dbo.MeridianDiscussion') IS NULL
CREATE TABLE dbo.MeridianDiscussion(
 EntryId bigint IDENTITY PRIMARY KEY, ProjectKey nvarchar(100) NOT NULL, TaskKey nvarchar(100) NOT NULL,
 CreatedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(), Actor nvarchar(256) NOT NULL,
 Message nvarchar(2000) NOT NULL, FileName nvarchar(160) NULL, Attachment varbinary(max) NULL,
 CHECK(DATALENGTH(Attachment)<=3000000)
);
GO
CREATE OR ALTER TRIGGER dbo.MeridianLogSave ON dbo.MeridianWorkspace AFTER UPDATE AS
BEGIN
 SET NOCOUNT ON;
 INSERT dbo.MeridianChange(ChangedUtc,Actor,AfterRevision,BeforePayload)
 SELECT i.SavedUtc,i.SavedBy,i.Revision,COMPRESS(d.Payload) FROM inserted i JOIN deleted d ON d.Id=i.Id;
 -- Keep permanent event metadata and at most 40 compressed undo snapshots.
 DECLARE @last bigint=(SELECT MAX(ChangeId) FROM dbo.MeridianChange);
 UPDATE dbo.MeridianChange SET BeforePayload=NULL WHERE ChangeId<=@last-40 AND BeforePayload IS NOT NULL;
END;
GO
CREATE OR ALTER PROC dbo.MeridianUndo @revision uniqueidentifier,@actor nvarchar(256),@admin bit AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRANSACTION;
 DECLARE @old nvarchar(max);
 SELECT @old=CONVERT(nvarchar(max),DECOMPRESS(c.BeforePayload)) FROM dbo.MeridianWorkspace w WITH(UPDLOCK,HOLDLOCK)
 JOIN dbo.MeridianChange c ON c.AfterRevision=w.Revision
 WHERE w.Id=1 AND w.Revision=@revision AND (c.Actor=@actor OR @admin=1);
 IF @old IS NULL BEGIN ROLLBACK; SELECT 0;RETURN;END
 UPDATE dbo.MeridianWorkspace SET Payload=@old,Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor WHERE Id=1;
 COMMIT; SELECT 1;
END;
GO
CREATE OR ALTER PROC dbo.MeridianFeed @project nvarchar(100),@task nvarchar(100) AS
BEGIN
 SET NOCOUNT ON;
 SELECT TOP(100) ChangeId,ChangedUtc,Actor,AfterRevision FROM dbo.MeridianChange ORDER BY ChangeId DESC;
 SELECT TOP(100) EntryId,CreatedUtc,Actor,Message,FileName,TaskKey FROM dbo.MeridianDiscussion
 WHERE ProjectKey=@project AND (@task=N'' OR TaskKey=@task) ORDER BY EntryId DESC;
END;
GO
CREATE OR ALTER PROC dbo.MeridianWatch AS
 SELECT Revision,(SELECT ISNULL(MAX(EntryId),0) FROM dbo.MeridianDiscussion) AS LastEntry FROM dbo.MeridianWorkspace WHERE Id=1;
GO
CREATE OR ALTER PROC dbo.MeridianPost @project nvarchar(100),@task nvarchar(100),@actor nvarchar(256),@text nvarchar(2000),@name nvarchar(160),@file varbinary(max) AS
 INSERT dbo.MeridianDiscussion(ProjectKey,TaskKey,Actor,Message,FileName,Attachment) VALUES(@project,@task,@actor,@text,@name,@file);
GO
CREATE OR ALTER PROC dbo.MeridianFile @id bigint AS
 SELECT FileName,Attachment FROM dbo.MeridianDiscussion WHERE EntryId=@id AND Attachment IS NOT NULL;
GO
GRANT EXECUTE ON dbo.MeridianUndo TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.MeridianFeed TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.MeridianWatch TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.MeridianPost TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.MeridianFile TO [IIS APPPOOL\MeridianPlanner];
GO
IF OBJECT_ID('dbo.MeridianPendingTime') IS NULL
CREATE TABLE dbo.MeridianPendingTime(
 RequestId bigint IDENTITY PRIMARY KEY, ProjectNumber int NOT NULL, ProjectKey nvarchar(100) NOT NULL, TaskID int NOT NULL, TaskKey nvarchar(100) NOT NULL,
 Worker nvarchar(256) NOT NULL,WorkDate date NOT NULL, Hours decimal(6,2) NOT NULL CHECK(Hours>0 AND Hours<=24), Note nvarchar(300) NOT NULL,
 Decision nvarchar(12) NOT NULL DEFAULT 'Pending',ReviewedBy nvarchar(256),ReviewedUtc datetime2
);
GO
CREATE OR ALTER PROC dbo.MeridianHoursSubmit @project int,@task int,@worker nvarchar(256),@date date,@hours decimal(6,2),@note nvarchar(300) AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @p nvarchar(max)=(SELECT ProjectJson FROM dbo.Projects WHERE ProjectNumber=@project AND ISNULL(JSON_VALUE(ProjectJson,'$.archived'),'false')<>'true');
 IF @p IS NULL THROW 50001,'Unknown or archived project',1;
 DECLARE @tk nvarchar(100)='';
 IF @task>0 BEGIN
 SELECT @tk=COALESCE(JSON_VALUE(value,'$.key'),CONCAT('original-',@task)) FROM OPENJSON(@p,'$.tasks') WHERE TRY_CONVERT(int,JSON_VALUE(value,'$.id'))=@task;
 IF @tk='' THROW 50002,'Unknown task',1;
 END
 INSERT dbo.MeridianPendingTime(ProjectNumber,ProjectKey,TaskID,TaskKey,Worker,WorkDate,Hours,Note)
 SELECT @project,COALESCE(JSON_VALUE(@p,'$.key'),CONCAT('original-',@project-1)),@task,@tk,@worker,@date,@hours,@note;
END;
GO
CREATE OR ALTER PROC dbo.MeridianHoursList @worker nvarchar(256),@review bit AS
 SELECT TOP(250) RequestId,ProjectNumber,TaskID,Worker,CONVERT(char(10),WorkDate,23) AS WorkDate,Hours,Note,Decision,ReviewedBy
 FROM dbo.MeridianPendingTime WHERE Worker=@worker OR @review=1 ORDER BY RequestId DESC;
GO
CREATE OR ALTER PROC dbo.MeridianHoursDecide @id bigint,@approve bit,@rate decimal(18,4),@actor nvarchar(256) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRANSACTION;
 DECLARE @p int,@key nvarchar(100),@tk nvarchar(100),@t int,@worker nvarchar(256),@h decimal(6,2),@d date,@note nvarchar(300);
 SELECT @p=ProjectNumber,@key=ProjectKey,@tk=TaskKey,@t=TaskID,@worker=Worker,@h=Hours,@d=WorkDate,@note=Note FROM dbo.MeridianPendingTime WITH(UPDLOCK,HOLDLOCK) WHERE RequestId=@id AND Decision='Pending';
 IF @p IS NULL THROW 50003,'Already reviewed',1;
 IF @approve=1 BEGIN
 DECLARE @data nvarchar(max),@plan nvarchar(max),@path nvarchar(90)=CONCAT('$[',@p-1,'].time');
 SELECT @data=Payload FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1;
 SET @plan=JSON_QUERY(@data,CONCAT('$[',@p-1,']'));
 IF @plan IS NULL OR COALESCE(JSON_VALUE(@plan,'$.key'),CONCAT('original-',@p-1))<>@key THROW 50004,'Project changed',1;
 IF @t>0 AND NOT EXISTS(SELECT 1 FROM OPENJSON(@plan,'$.tasks') WHERE TRY_CONVERT(int,JSON_VALUE(value,'$.id'))=@t AND COALESCE(JSON_VALUE(value,'$.key'),CONCAT('original-',@t))=@tk) THROW 50005,'Task changed',1;
 IF JSON_QUERY(@data,@path) IS NULL SET @data=JSON_MODIFY(@data,@path,JSON_QUERY('[]'));
 DECLARE @entry nvarchar(max)=(SELECT @worker person,@d date,IIF(@t=0,'',CONVERT(nvarchar(20),@t)) task,@h hours,@rate rate,@note note,@worker enteredBy,@actor approvedBy,@id approvalID FOR JSON PATH,WITHOUT_ARRAY_WRAPPER);
 DECLARE @append nvarchar(100)=CONCAT('append ',@path);
 UPDATE dbo.MeridianWorkspace SET Payload=JSON_MODIFY(@data,@append,JSON_QUERY(@entry)),Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor WHERE Id=1;
 END
 IF @approve=1 UPDATE dbo.MeridianChange SET BeforePayload=NULL WHERE AfterRevision=(SELECT Revision FROM dbo.MeridianWorkspace WHERE Id=1);
 UPDATE dbo.MeridianPendingTime SET Decision=IIF(@approve=1,'Approved','Rejected'),ReviewedBy=@actor,ReviewedUtc=SYSUTCDATETIME() WHERE RequestId=@id;
 COMMIT;
END;
GO
GRANT EXECUTE ON dbo.MeridianHoursSubmit TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.MeridianHoursList TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.MeridianHoursDecide TO [IIS APPPOOL\MeridianPlanner];
GO
CREATE OR ALTER PROC dbo.MeridianUndoRange @revision uniqueidentifier,@first bigint,@actor nvarchar(256),@admin bit AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRANSACTION;
 DECLARE @head uniqueidentifier,@old nvarchar(max);
 SELECT @head=Revision FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1;
 IF @head=@revision AND NOT EXISTS(SELECT 1 FROM dbo.MeridianChange WHERE ChangeId>=@first AND (BeforePayload IS NULL OR (@admin=0 AND Actor<>@actor)))
 SELECT @old=CONVERT(nvarchar(max),DECOMPRESS(BeforePayload)) FROM dbo.MeridianChange WHERE ChangeId=@first;
 IF @old IS NULL BEGIN COMMIT;SELECT 0;RETURN;END;
 UPDATE dbo.MeridianWorkspace SET Payload=@old,Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor WHERE Id=1;
 COMMIT;SELECT 1;
END;
GO
GRANT EXECUTE ON dbo.MeridianUndoRange TO [IIS APPPOOL\MeridianPlanner];
GO
IF OBJECT_ID('dbo.MeridianArchiveIdentity') IS NULL
BEGIN
 CREATE TABLE dbo.MeridianArchiveIdentity(Id int PRIMARY KEY CHECK(Id=1), SigningKey varbinary(32) NOT NULL);
 INSERT dbo.MeridianArchiveIdentity VALUES(1,CRYPT_GEN_RANDOM(32));
END;
GO
CREATE OR ALTER PROC dbo.MeridianArchiveSource @project int AS
BEGIN
 SET NOCOUNT ON;
 SELECT SigningKey FROM dbo.MeridianArchiveIdentity WHERE Id=1;
 SELECT ProjectJson FROM dbo.Projects WHERE ProjectNumber=@project;
 SELECT ProjectNumber,COALESCE(JSON_VALUE(ProjectJson,'$.key'),CONCAT('original-',ProjectNumber-1)) AS ProjectKey FROM dbo.Projects;
END;
GO
GRANT EXECUTE ON dbo.MeridianArchiveSource TO [IIS APPPOOL\MeridianPlanner];
GO
IF OBJECT_ID('dbo.CountySettings') IS NULL
BEGIN
 CREATE TABLE dbo.CountySettings(Id int PRIMARY KEY CHECK(Id=1),SiteTitle nvarchar(80) NOT NULL,Revision uniqueidentifier NOT NULL);
 INSERT dbo.CountySettings VALUES(1,N'Workplan Studio',NEWID());
END;
IF OBJECT_ID('dbo.CountyPresence') IS NULL
 CREATE TABLE dbo.CountyPresence(Actor nvarchar(256) PRIMARY KEY, LastSeen datetime2 NOT NULL);
GO
CREATE OR ALTER PROC dbo.CountyVisit @actor nvarchar(256) AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;BEGIN TRAN;
 UPDATE dbo.CountyPresence WITH(UPDLOCK,SERIALIZABLE) SET LastSeen=SYSUTCDATETIME() WHERE Actor=@actor;
 IF @@ROWCOUNT=0 INSERT dbo.CountyPresence VALUES(@actor,SYSUTCDATETIME());
 DELETE dbo.CountyPresence WHERE LastSeen<DATEADD(day,-1,SYSUTCDATETIME());
 COMMIT;
 SELECT SiteTitle,Revision,(SELECT COUNT(*) FROM dbo.CountyPresence WHERE LastSeen>=DATEADD(second,-90,SYSUTCDATETIME())) OnlineUsers FROM dbo.CountySettings WHERE Id=1;
END;
GO
CREATE OR ALTER PROC dbo.CountyRename @revision uniqueidentifier,@name nvarchar(80) AS
BEGIN
 SET NOCOUNT ON;
 UPDATE dbo.CountySettings SET SiteTitle=@name,Revision=NEWID() WHERE Id=1 AND Revision=@revision AND LEN(TRIM(@name))>0;
 SELECT @@ROWCOUNT;
END;
GO
CREATE OR ALTER PROC dbo.CountySave @revision uniqueidentifier,@payload nvarchar(max),@actor nvarchar(256) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 DECLARE @old nvarchar(max);
 SELECT @old=Payload FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1 AND Revision=@revision;
 IF @old IS NULL BEGIN COMMIT;SELECT 0;RETURN;END;
 IF EXISTS(SELECT 1 FROM OPENJSON(@old) o LEFT JOIN OPENJSON(@payload) n ON n.[key]=o.[key]
 WHERE n.value IS NULL OR ISNULL(JSON_VALUE(n.value,'$.key'),'')<>COALESCE(JSON_VALUE(o.value,'$.key'),CONCAT('original-',o.[key])))
 OR EXISTS(SELECT JSON_VALUE(value,'$.key') FROM OPENJSON(@payload) GROUP BY JSON_VALUE(value,'$.key') HAVING COUNT(*)>1 OR JSON_VALUE(value,'$.key') IS NULL)
 BEGIN COMMIT;SELECT -1;RETURN;END;
 UPDATE dbo.MeridianWorkspace SET Payload=@payload,Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor WHERE Id=1;
 COMMIT;SELECT 1;
END;
GO
CREATE OR ALTER PROC dbo.CountyDelete @revision uniqueidentifier,@number int,@key nvarchar(100),@payload nvarchar(max),@actor nvarchar(256) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 DECLARE @old nvarchar(max);
 SELECT @old=Payload FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1 AND Revision=@revision;
 IF @old IS NULL OR NOT EXISTS(SELECT 1 FROM OPENJSON(@old) WHERE CONVERT(int,[key])+1=@number AND COALESCE(JSON_VALUE(value,'$.key'),CONCAT('original-',[key]))=@key)
 BEGIN COMMIT;SELECT 0;RETURN;END;
 UPDATE dbo.MeridianWorkspace SET Payload=@payload,Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor WHERE Id=1;
 UPDATE dbo.MeridianChange SET BeforePayload=NULL WHERE AfterRevision=(SELECT Revision FROM dbo.MeridianWorkspace WHERE Id=1);
 DELETE dbo.MeridianDiscussion WHERE ProjectKey=@key;
 DELETE dbo.MeridianPendingTime WHERE ProjectKey=@key;
 UPDATE dbo.MeridianPendingTime SET ProjectNumber=ProjectNumber-1 WHERE ProjectNumber>@number;
 COMMIT;SELECT 1;
END;
GO
CREATE OR ALTER PROC dbo.CountyHoursSubmit @revision uniqueidentifier,@project int,@task int,@worker nvarchar(256),@date date,@hours decimal(6,2),@note nvarchar(300) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 IF NOT EXISTS(SELECT 1 FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1 AND Revision=@revision) THROW 50004,'Project changed. Refresh the timesheet.',1;
 EXEC dbo.MeridianHoursSubmit @project,@task,@worker,@date,@hours,@note;
 COMMIT;
END;
GO
GRANT EXECUTE ON dbo.CountyVisit TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountyRename TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountySave TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountyDelete TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountyHoursSubmit TO [IIS APPPOOL\MeridianPlanner];
GO
CREATE OR ALTER PROC dbo.CountyPost @project nvarchar(100),@task nvarchar(100),@actor nvarchar(256),@text nvarchar(2000),@name nvarchar(160),@file varbinary(max) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 DECLARE @data nvarchar(max),@plan nvarchar(max);
 SELECT @data=Payload FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1;
 SELECT @plan=value FROM OPENJSON(@data) WHERE COALESCE(JSON_VALUE(value,'$.key'),CONCAT('original-',[key]))=@project;
 IF @plan IS NULL OR (@task<>N'' AND NOT EXISTS(SELECT 1 FROM OPENJSON(@plan,'$.tasks') WHERE COALESCE(JSON_VALUE(value,'$.key'),CONCAT('original-',JSON_VALUE(value,'$.id')))=@task))
 THROW 50004,'The project or task was removed.',1;
 EXEC dbo.MeridianPost @project,@task,@actor,@text,@name,@file;
 COMMIT;
END;
GO
GRANT EXECUTE ON dbo.CountyPost TO [IIS APPPOOL\MeridianPlanner];
GO
IF OBJECT_ID('dbo.CountyAccount') IS NULL
 CREATE TABLE dbo.CountyAccount(
  Sid varchar(184) PRIMARY KEY, Account nvarchar(256) NOT NULL, WindowsRole varchar(16) NULL,
  AssignedRole varchar(16) NULL CHECK(AssignedRole IN ('Administrator','Manager','Editor','Staff','Reader','Blocked')),
  Revision uniqueidentifier NOT NULL DEFAULT NEWID());
IF OBJECT_ID('dbo.CountyRoleHistory') IS NULL
 CREATE TABLE dbo.CountyRoleHistory(Id bigint IDENTITY PRIMARY KEY, ChangedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
 Actor nvarchar(256) NOT NULL, Target nvarchar(256) NOT NULL, BeforeRole varchar(16) NULL, AfterRole varchar(16) NULL);
GO
CREATE OR ALTER PROCEDURE dbo.CountyObserveAccount @sid varchar(184),@name nvarchar(256),@inherited varchar(16) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 IF EXISTS(SELECT 1 FROM dbo.CountyAccount WITH(UPDLOCK,HOLDLOCK) WHERE Sid=@sid)
  UPDATE dbo.CountyAccount SET Account=@name,WindowsRole=@inherited WHERE Sid=@sid AND (Account<>@name OR ISNULL(WindowsRole,'')<>@inherited);
 ELSE IF @inherited<>''
  INSERT dbo.CountyAccount(Sid,Account,WindowsRole) VALUES(@sid,@name,@inherited);
 COMMIT;
END;
GO
CREATE OR ALTER PROCEDURE dbo.CountyResolveRole @sid varchar(184),@inherited varchar(16) AS
 SELECT COALESCE((SELECT AssignedRole FROM dbo.CountyAccount WHERE Sid=@sid),@inherited);
GO
CREATE OR ALTER PROCEDURE dbo.CountyListRoles AS
 SELECT Sid,Account,WindowsRole,AssignedRole,Revision FROM dbo.CountyAccount ORDER BY Account;
GO
CREATE OR ALTER PROCEDURE dbo.CountySetRole @actorSid varchar(184),@actor nvarchar(256),@inherited varchar(16),
 @sid varchar(184),@name nvarchar(256),@role varchar(16),@expected uniqueidentifier AS
BEGIN
 SET XACT_ABORT ON;SET NOCOUNT ON;BEGIN TRAN;
 DECLARE @lock int;EXEC @lock=sys.sp_getapplock @Resource='County permission changes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=5000;
 IF @lock<0 THROW 50203,'Permission change busy',1;
 IF COALESCE((SELECT AssignedRole FROM dbo.CountyAccount WITH(UPDLOCK,HOLDLOCK) WHERE Sid=@actorSid),@inherited)<>'Administrator' OR @sid=@actorSid
 THROW 50201,'Permission denied',1;
 IF @role NOT IN ('Administrator','Manager','Editor','Staff','Reader','Blocked','Inherited') OR @role IS NULL THROW 50204,'Invalid role',1;
 DECLARE @rev uniqueidentifier,@prior varchar(16);
 SELECT @rev=Revision,@prior=AssignedRole FROM dbo.CountyAccount WITH(UPDLOCK,HOLDLOCK) WHERE Sid=@sid;
 IF (@rev IS NOT NULL AND (@expected IS NULL OR @expected<>@rev)) OR (@rev IS NULL AND @expected IS NOT NULL)
 THROW 50202,'Account changed',1;
 DECLARE @new varchar(16)=NULLIF(@role,'Inherited');
 IF @rev IS NULL INSERT dbo.CountyAccount(Sid,Account,AssignedRole) VALUES(@sid,@name,@new);
 ELSE UPDATE dbo.CountyAccount SET AssignedRole=@new,Account=@name,Revision=NEWID() WHERE Sid=@sid;
 INSERT dbo.CountyRoleHistory(Actor,Target,BeforeRole,AfterRole) VALUES(@actor,@name,@prior,@new);
 COMMIT;
END;
GO
GRANT EXECUTE ON dbo.CountyObserveAccount TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountyResolveRole TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountyListRoles TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountySetRole TO [IIS APPPOOL\MeridianPlanner];
