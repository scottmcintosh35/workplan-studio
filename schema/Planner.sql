-- Plans and child collections are versioned with their owning project in the workspace.
-- Discussion bodies and attachment bytes are kept outside the shared workspace payload.
IF OBJECT_ID('dbo.BoardEntry') IS NULL
 CREATE TABLE dbo.BoardEntry(Id bigint IDENTITY PRIMARY KEY,TaskId uniqueidentifier NOT NULL,
  Actor nvarchar(256) NOT NULL,Created datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
  Kind varchar(8) NOT NULL,Body nvarchar(2000) NOT NULL,Contents varbinary(max) NULL);
IF NOT EXISTS(SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID('dbo.BoardEntry') AND name='IX_BoardEntry_Task')
 CREATE INDEX IX_BoardEntry_Task ON dbo.BoardEntry(TaskId,Id);
IF OBJECT_ID('dbo.BoardPreference') IS NULL
 CREATE TABLE dbo.BoardPreference(Sid nvarchar(184) PRIMARY KEY,Assignments bit NOT NULL,DueSoon bit NOT NULL);
GO
CREATE OR ALTER PROCEDURE dbo.BoardSettings @sid nvarchar(184),@assignment bit=NULL,@due bit=NULL AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
 IF @assignment IS NOT NULL
 BEGIN
  IF EXISTS(SELECT 1 FROM dbo.BoardPreference WITH(UPDLOCK,HOLDLOCK) WHERE Sid=@sid)
   UPDATE dbo.BoardPreference SET Assignments=@assignment,DueSoon=@due WHERE Sid=@sid;
  ELSE INSERT dbo.BoardPreference VALUES(@sid,@assignment,@due);
 END;
 SELECT Account FROM dbo.CountyAccount WHERE COALESCE(AssignedRole,WindowsRole,'') IN ('Administrator','Manager','Editor','Staff','Reader') ORDER BY Account;
 SELECT Assignments,DueSoon FROM dbo.BoardPreference WHERE Sid=@sid;
 COMMIT;
END;
GO
CREATE OR ALTER PROCEDURE dbo.BoardThread @task uniqueidentifier,@actor nvarchar(256),@kind varchar(8),@body nvarchar(2000)=NULL,@bytes varbinary(max)=NULL,@id bigint=NULL AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
 IF NOT EXISTS(SELECT 1 FROM dbo.MeridianWorkspace w WITH(HOLDLOCK)
 CROSS APPLY OPENJSON(w.Payload) p CROSS APPLY OPENJSON(p.value,'$.boards') b
 CROSS APPLY OPENJSON(b.value,'$.cards') t
 WHERE ISNULL(JSON_VALUE(p.value,'$.archived'),'false')<>'true' AND TRY_CONVERT(uniqueidentifier,JSON_VALUE(t.value,'$.id'))=@task)
 THROW 50301,'Task no longer available.',1;
 IF @kind='download' SELECT Body,Contents FROM dbo.BoardEntry WHERE TaskId=@task AND Id=@id AND Kind='file';
 ELSE BEGIN
  IF @kind IN ('comment','link','file') INSERT dbo.BoardEntry(TaskId,Actor,Kind,Body,Contents) VALUES(@task,@actor,@kind,@body,@bytes);
  SELECT Id,Actor,Created,Kind,Body FROM dbo.BoardEntry WHERE TaskId=@task ORDER BY Id;
 END;
 COMMIT;
END;
GO
GRANT EXECUTE ON dbo.BoardSettings TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.BoardThread TO [IIS APPPOOL\MeridianPlanner];
GO
IF OBJECT_ID('dbo.BoardMigration') IS NULL
BEGIN
 CREATE TABLE dbo.BoardMigration(Version int PRIMARY KEY);
 INSERT dbo.BoardMigration VALUES(1);
 DECLARE @json nvarchar(max),@i int;
 SELECT @json=Payload FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1;
 SELECT TOP(1) @i=CONVERT(int,[key]) FROM OPENJSON(@json) WHERE ISNULL(JSON_VALUE(value,'$.archived'),'false')<>'true' ORDER BY CONVERT(int,[key]);
 IF @i IS NULL BEGIN
  SET @json=JSON_MODIFY(@json,'append $',JSON_QUERY('{"key":"planner-demo","name":"Planner practice","budget":0,"tasks":[]}'));
  SELECT @i=MAX(CONVERT(int,[key])) FROM OPENJSON(@json);
 END;
 DECLARE @plan uniqueidentifier=NEWID(),@bucket uniqueidentifier=NEWID(),@card uniqueidentifier=NEWID();
 DECLARE @seed nvarchar(max)=(SELECT @plan id,'Team onboarding' name,
 JSON_QUERY((SELECT v.id,v.name FROM (VALUES (@bucket,'To do'),(NEWID(),'In review'),(NEWID(),'Ready')) v(id,name) FOR JSON PATH)) buckets,JSON_QUERY('[]') labels,
 JSON_QUERY((SELECT @card id,@bucket bucket,'Review the team plan' title,'Open this card and check off the first step.' notes,
 'Medium' priority,'Not started' progress,'' [start],'' due,'' recurrence,JSON_QUERY('[]') assignees,JSON_QUERY('[]') labels,
 JSON_QUERY((SELECT NEWID() id,'Review the board' title,CAST(0 AS bit) done FOR JSON PATH)) checklist FOR JSON PATH)) cards FOR JSON PATH);
 DECLARE @path nvarchar(80)=CONCAT('$[',@i,'].boards');
 UPDATE dbo.MeridianWorkspace SET Payload=JSON_MODIFY(@json,@path,JSON_QUERY(@seed)),Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy='Planner setup' WHERE Id=1;
END;
