-- Workplan Studio for Windows: database structure (no data).
-- Run by Install-WorkplanStudio.ps1 against an empty database, followed by LocalAccounts.sql and Seed.sql.
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[MeridianWorkspace](
	[Id] [tinyint] NOT NULL,
	[Revision] [uniqueidentifier] NOT NULL,
	[Payload] [nvarchar](max) NOT NULL,
	[SavedUtc] [datetime2](7) NOT NULL,
	[SavedBy] [nvarchar](256) NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Id] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   VIEW dbo.Projects AS
 SELECT CONVERT(int,j.[key])+1 AS ProjectNumber,JSON_VALUE(j.value,'$.name') AS ProjectName,
 TRY_CONVERT(decimal(19,4),JSON_VALUE(j.value,'$.budget')) AS Budget,j.value AS ProjectJson
 FROM dbo.MeridianWorkspace w CROSS APPLY OPENJSON(w.Payload) j;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   VIEW dbo.Tasks AS
 SELECT p.ProjectNumber,p.ProjectName,TRY_CONVERT(int,JSON_VALUE(t.value,'$.id')) AS TaskID,
 JSON_VALUE(t.value,'$.name') AS TaskName,t.value AS TaskJson
 FROM dbo.Projects p CROSS APPLY OPENJSON(p.ProjectJson,'$.tasks') t;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[CountyAccount](
	[Sid] [varchar](184) NOT NULL,
	[Account] [nvarchar](256) NOT NULL,
	[WindowsRole] [varchar](16) NULL,
	[AssignedRole] [varchar](16) NULL,
	[Revision] [uniqueidentifier] NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Sid] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[AssignmentSyncSettings](
	[Id] [int] NOT NULL,
	[Enabled] [bit] NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Id] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[AssignmentBackupReceipt](
	[Revision] [uniqueidentifier] NOT NULL,
	[VerifiedUtc] [datetime2](7) NOT NULL,
	[BackupPath] [nvarchar](4000) NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Revision] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[BoardPreference](
	[Sid] [nvarchar](184) NOT NULL,
	[Assignments] [bit] NOT NULL,
	[DueSoon] [bit] NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Sid] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[BoardMigration](
	[Version] [int] NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Version] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[BoardEntry](
	[Id] [bigint] IDENTITY(1,1) NOT NULL,
	[TaskId] [uniqueidentifier] NOT NULL,
	[Actor] [nvarchar](256) NOT NULL,
	[Created] [datetime2](7) NOT NULL,
	[Kind] [varchar](8) NOT NULL,
	[Body] [nvarchar](2000) NOT NULL,
	[Contents] [varbinary](max) NULL,
PRIMARY KEY CLUSTERED 
(
	[Id] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[CountyPresence](
	[Actor] [nvarchar](256) NOT NULL,
	[LastSeen] [datetime2](7) NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Actor] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[MeridianArchiveIdentity](
	[Id] [int] NOT NULL,
	[SigningKey] [varbinary](32) NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Id] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[HelpRating](
	[Topic] [varchar](90) NOT NULL,
	[VoterSid] [nvarchar](184) NOT NULL,
	[Helpful] [bit] NOT NULL,
	[UpdatedUtc] [datetime2](7) NOT NULL,
 CONSTRAINT [PK_HelpRating] PRIMARY KEY CLUSTERED 
(
	[Topic] ASC,
	[VoterSid] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[CountySettings](
	[Id] [int] NOT NULL,
	[SiteTitle] [nvarchar](80) NOT NULL,
	[Revision] [uniqueidentifier] NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[Id] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[CountyRoleHistory](
	[Id] [bigint] IDENTITY(1,1) NOT NULL,
	[ChangedUtc] [datetime2](7) NOT NULL,
	[Actor] [nvarchar](256) NOT NULL,
	[Target] [nvarchar](256) NOT NULL,
	[BeforeRole] [varchar](16) NULL,
	[AfterRole] [varchar](16) NULL,
PRIMARY KEY CLUSTERED 
(
	[Id] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[MeridianDiscussion](
	[EntryId] [bigint] IDENTITY(1,1) NOT NULL,
	[ProjectKey] [nvarchar](100) NOT NULL,
	[TaskKey] [nvarchar](100) NOT NULL,
	[CreatedUtc] [datetime2](7) NOT NULL,
	[Actor] [nvarchar](256) NOT NULL,
	[Message] [nvarchar](2000) NOT NULL,
	[FileName] [nvarchar](160) NULL,
	[Attachment] [varbinary](max) NULL,
PRIMARY KEY CLUSTERED 
(
	[EntryId] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[MeridianChange](
	[ChangeId] [bigint] IDENTITY(1,1) NOT NULL,
	[ChangedUtc] [datetime2](7) NOT NULL,
	[Actor] [nvarchar](256) NOT NULL,
	[AfterRevision] [uniqueidentifier] NOT NULL,
	[BeforePayload] [varbinary](max) NULL,
	[AssignmentDetails] [nvarchar](max) NULL,
PRIMARY KEY CLUSTERED 
(
	[ChangeId] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[MeridianPendingTime](
	[RequestId] [bigint] IDENTITY(1,1) NOT NULL,
	[ProjectNumber] [int] NOT NULL,
	[ProjectKey] [nvarchar](100) NOT NULL,
	[TaskID] [int] NOT NULL,
	[TaskKey] [nvarchar](100) NOT NULL,
	[Worker] [nvarchar](256) NOT NULL,
	[WorkDate] [date] NOT NULL,
	[Hours] [decimal](6, 2) NOT NULL,
	[Note] [nvarchar](300) NOT NULL,
	[Decision] [nvarchar](12) NOT NULL,
	[ReviewedBy] [nvarchar](256) NULL,
	[ReviewedUtc] [datetime2](7) NULL,
PRIMARY KEY CLUSTERED 
(
	[RequestId] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[ScheduleLegendPreference](
	[AccountSid] [nvarchar](184) NOT NULL,
	[ProjectKey] [nvarchar](240) COLLATE Latin1_General_100_BIN2 NOT NULL,
	[Hidden] [bit] NOT NULL,
	[Surface] [tinyint] NOT NULL,
 CONSTRAINT [PK_ScheduleLegendPreference] PRIMARY KEY CLUSTERED 
(
	[AccountSid] ASC,
	[Surface] ASC,
	[ProjectKey] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[ScheduleViewPreference](
	[AccountSid] [nvarchar](184) NOT NULL,
	[Gantt] [varchar](8) NULL,
	[Calendar] [varchar](8) NULL,
	[Projects] [nvarchar](max) NULL,
	[PlannerScope] [varchar](8) NULL,
	[PlannerProjects] [nvarchar](max) NULL,
	[GanttProjects] [nvarchar](max) NULL,
	[CalendarProjects] [nvarchar](max) NULL,
PRIMARY KEY CLUSTERED 
(
	[AccountSid] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[ScheduleProjectGroup](
	[AccountSid] [nvarchar](184) NOT NULL,
	[Name] [nvarchar](80) NOT NULL,
	[Projects] [nvarchar](max) NOT NULL,
	[Revision] [timestamp] NOT NULL,
	[SharedWith] [nvarchar](max) NOT NULL,
 CONSTRAINT [PK_ScheduleProjectGroup] PRIMARY KEY CLUSTERED 
(
	[AccountSid] ASC,
	[Name] ASC
)
)

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO
CREATE TABLE [dbo].[ScheduleMeetingReview](
	[OwnerSid] [nvarchar](184) NOT NULL,
	[GroupName] [nvarchar](80) NOT NULL,
	[ReaderSid] [nvarchar](184) NOT NULL,
	[Snapshot] [nvarchar](max) NOT NULL,
	[ReviewedUtc] [datetime2](7) NOT NULL,
	[Token] [uniqueidentifier] NOT NULL,
PRIMARY KEY CLUSTERED 
(
	[OwnerSid] ASC,
	[GroupName] ASC,
	[ReaderSid] ASC
)
)

GO
CREATE NONCLUSTERED INDEX [IX_BoardEntry_Task] ON [dbo].[BoardEntry]
(
	[TaskId] ASC,
	[Id] ASC
)WITH (PAD_INDEX = OFF, STATISTICS_NORECOMPUTE = OFF, SORT_IN_TEMPDB = OFF, DROP_EXISTING = OFF, ONLINE = OFF, ALLOW_ROW_LOCKS = ON, ALLOW_PAGE_LOCKS = ON, OPTIMIZE_FOR_SEQUENTIAL_KEY = OFF)
GO
ALTER TABLE [dbo].[CountyAccount] ADD  DEFAULT (newid()) FOR [Revision]
GO
ALTER TABLE [dbo].[AssignmentBackupReceipt] ADD  DEFAULT (sysutcdatetime()) FOR [VerifiedUtc]
GO
ALTER TABLE [dbo].[BoardEntry] ADD  DEFAULT (sysutcdatetime()) FOR [Created]
GO
ALTER TABLE [dbo].[HelpRating] ADD  DEFAULT (sysutcdatetime()) FOR [UpdatedUtc]
GO
ALTER TABLE [dbo].[CountyRoleHistory] ADD  DEFAULT (sysutcdatetime()) FOR [ChangedUtc]
GO
ALTER TABLE [dbo].[MeridianDiscussion] ADD  DEFAULT (sysutcdatetime()) FOR [CreatedUtc]
GO
ALTER TABLE [dbo].[MeridianPendingTime] ADD  DEFAULT ('Pending') FOR [Decision]
GO
ALTER TABLE [dbo].[ScheduleProjectGroup] ADD  DEFAULT (N'[]') FOR [SharedWith]
GO
ALTER TABLE [dbo].[ScheduleMeetingReview]  WITH CHECK ADD FOREIGN KEY([OwnerSid], [GroupName])
REFERENCES [dbo].[ScheduleProjectGroup] ([AccountSid], [Name])
ON UPDATE CASCADE
ON DELETE CASCADE
GO
ALTER TABLE [dbo].[CountyAccount]  WITH CHECK ADD CHECK  (([AssignedRole]='Blocked' OR [AssignedRole]='Reader' OR [AssignedRole]='Staff' OR [AssignedRole]='Editor' OR [AssignedRole]='Manager' OR [AssignedRole]='Administrator'))
GO
ALTER TABLE [dbo].[AssignmentSyncSettings]  WITH CHECK ADD CHECK  (([Id]=(1)))
GO
ALTER TABLE [dbo].[MeridianArchiveIdentity]  WITH CHECK ADD CHECK  (([Id]=(1)))
GO
ALTER TABLE [dbo].[CountySettings]  WITH CHECK ADD CHECK  (([Id]=(1)))
GO
ALTER TABLE [dbo].[MeridianDiscussion]  WITH CHECK ADD CHECK  ((datalength([Attachment])<=(3000000)))
GO
ALTER TABLE [dbo].[MeridianPendingTime]  WITH CHECK ADD CHECK  (([Hours]>(0) AND [Hours]<=(24)))
GO
ALTER TABLE [dbo].[ScheduleViewPreference]  WITH CHECK ADD CHECK  ((isjson([CalendarProjects])=(1)))
GO
ALTER TABLE [dbo].[ScheduleViewPreference]  WITH CHECK ADD CHECK  (([Calendar]='custom' OR [Calendar]='selected' OR [Calendar]='all'))
GO
ALTER TABLE [dbo].[ScheduleViewPreference]  WITH CHECK ADD CHECK  ((isjson([GanttProjects])=(1)))
GO
ALTER TABLE [dbo].[ScheduleViewPreference]  WITH CHECK ADD CHECK  (([Gantt]='custom' OR [Gantt]='selected' OR [Gantt]='all'))
GO
ALTER TABLE [dbo].[ScheduleViewPreference]  WITH CHECK ADD CHECK  (([PlannerScope]='custom' OR [PlannerScope]='all' OR [PlannerScope]='plan'))
GO
ALTER TABLE [dbo].[ScheduleViewPreference]  WITH CHECK ADD CHECK  ((isjson([PlannerProjects])=(1)))
GO
ALTER TABLE [dbo].[ScheduleViewPreference]  WITH CHECK ADD CHECK  ((isjson([Projects])=(1)))
GO
ALTER TABLE [dbo].[ScheduleProjectGroup]  WITH CHECK ADD CHECK  ((isjson([Projects])=(1)))
GO
ALTER TABLE [dbo].[ScheduleProjectGroup]  WITH CHECK ADD CHECK  ((isjson([SharedWith])=(1)))
GO
ALTER TABLE [dbo].[MeridianWorkspace]  WITH CHECK ADD CHECK  ((isjson([Payload],ARRAY)=(1)))
GO
ALTER TABLE [dbo].[MeridianWorkspace]  WITH CHECK ADD CHECK  (([Id]=(1)))
GO
ALTER TABLE [dbo].[ScheduleMeetingReview]  WITH CHECK ADD CHECK  ((isjson([Snapshot])=(1)))
GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.BoardSettings @sid nvarchar(184),@assignment bit=NULL,@due bit=NULL AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianPost @project nvarchar(100),@task nvarchar(100),@actor nvarchar(256),@text nvarchar(2000),@name nvarchar(160),@file varbinary(max) AS
 INSERT dbo.MeridianDiscussion(ProjectKey,TaskKey,Actor,Message,FileName,Attachment) VALUES(@project,@task,@actor,@text,@name,@file);

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianHoursList @worker nvarchar(256),@review bit AS
 SELECT TOP(250) RequestId,ProjectNumber,TaskID,Worker,CONVERT(char(10),WorkDate,23) AS WorkDate,Hours,Note,Decision,ReviewedBy
 FROM dbo.MeridianPendingTime WHERE Worker=@worker OR @review=1 ORDER BY RequestId DESC;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianFile @id bigint AS
 SELECT FileName,Attachment FROM dbo.MeridianDiscussion WHERE EntryId=@id AND Attachment IS NOT NULL;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianFeed @project nvarchar(100),@task nvarchar(100) AS
BEGIN
 SET NOCOUNT ON;
 SELECT TOP(100) ChangeId,ChangedUtc,Actor,AfterRevision FROM dbo.MeridianChange ORDER BY ChangeId DESC;
 SELECT TOP(100) EntryId,CreatedUtc,Actor,Message,FileName,TaskKey FROM dbo.MeridianDiscussion
 WHERE ProjectKey=@project AND (@task=N'' OR TaskKey=@task) ORDER BY EntryId DESC;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyScheduleGroups @sid nvarchar(184)
AS SELECT Name,Projects,CONVERT(char(16),CONVERT(binary(8),Revision),2),SharedWith FROM dbo.ScheduleProjectGroup WHERE AccountSid=@sid ORDER BY Name;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyResolveRole @sid varchar(184),@inherited varchar(16) AS
 SELECT COALESCE((SELECT AssignedRole FROM dbo.CountyAccount WHERE Sid=@sid),@inherited);

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.CountyRename @revision uniqueidentifier,@name nvarchar(80) AS
BEGIN
 SET NOCOUNT ON;
 UPDATE dbo.CountySettings SET SiteTitle=@name,Revision=NEWID() WHERE Id=1 AND Revision=@revision AND LEN(TRIM(@name))>0;
 SELECT @@ROWCOUNT;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountySetRole @actorSid varchar(184),@actor nvarchar(256),@inherited varchar(16),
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.CountyVisit @actor nvarchar(256) AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;BEGIN TRAN;
 UPDATE dbo.CountyPresence WITH(UPDLOCK,SERIALIZABLE) SET LastSeen=SYSUTCDATETIME() WHERE Actor=@actor;
 IF @@ROWCOUNT=0 INSERT dbo.CountyPresence VALUES(@actor,SYSUTCDATETIME());
 DELETE dbo.CountyPresence WHERE LastSeen<DATEADD(day,-1,SYSUTCDATETIME());
 COMMIT;
 SELECT SiteTitle,Revision,(SELECT COUNT(*) FROM dbo.CountyPresence WHERE LastSeen>=DATEADD(second,-90,SYSUTCDATETIME())) OnlineUsers FROM dbo.CountySettings WHERE Id=1;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyListRoles AS
 SELECT Sid,Account,WindowsRole,AssignedRole,Revision FROM dbo.CountyAccount ORDER BY Account;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyLegendPreferences
 @sid nvarchar(184), @project nvarchar(240)=NULL, @hidden bit=NULL, @import bit=0, @planner bit=0, @calendar bit=0
AS
BEGIN
 SET NOCOUNT ON;
 SET XACT_ABORT ON;
 DECLARE @surface tinyint=CASE WHEN @planner=1 THEN 1 WHEN @calendar=1 THEN 2 ELSE 0 END;
 IF @project IS NOT NULL
 BEGIN
  BEGIN TRAN;
  IF EXISTS(SELECT 1 FROM dbo.ScheduleLegendPreference WITH(UPDLOCK,HOLDLOCK)
            WHERE AccountSid=@sid AND Surface=@surface AND ProjectKey=@project)
  BEGIN
   IF @import=0 UPDATE dbo.ScheduleLegendPreference SET Hidden=@hidden WHERE AccountSid=@sid AND Surface=@surface AND ProjectKey=@project;
  END
  ELSE INSERT dbo.ScheduleLegendPreference(AccountSid,Surface,ProjectKey,Hidden) VALUES(@sid,@surface,@project,@hidden);
  COMMIT;
 END;
 SELECT ProjectKey FROM dbo.ScheduleLegendPreference WHERE AccountSid=@sid AND Surface=@surface AND Hidden=1;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyHelpSummary AS
BEGIN
 SET NOCOUNT ON;
 SELECT Topic,SUM(CONVERT(int,Helpful)) AS Positive,COUNT(*)-SUM(CONVERT(int,Helpful)) AS Negative
 FROM dbo.HelpRating GROUP BY Topic ORDER BY Negative DESC,Topic;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyHelpRating
 @topic varchar(90),@sid nvarchar(184),@vote bit=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF @vote IS NOT NULL
 BEGIN
  BEGIN TRAN;
  UPDATE dbo.HelpRating WITH(UPDLOCK,HOLDLOCK) SET Helpful=@vote,UpdatedUtc=SYSUTCDATETIME() WHERE Topic=@topic AND VoterSid=@sid;
  IF @@ROWCOUNT=0 INSERT dbo.HelpRating(Topic,VoterSid,Helpful) VALUES(@topic,@sid,@vote);
  COMMIT;
 END;
 SELECT Helpful FROM dbo.HelpRating WHERE Topic=@topic AND VoterSid=@sid;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyObserveAccount @sid varchar(184),@name nvarchar(256),@inherited varchar(16) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 IF EXISTS(SELECT 1 FROM dbo.CountyAccount WITH(UPDLOCK,HOLDLOCK) WHERE Sid=@sid)
  UPDATE dbo.CountyAccount SET Account=@name,WindowsRole=@inherited WHERE Sid=@sid AND (Account<>@name OR ISNULL(WindowsRole,'')<>@inherited);
 ELSE IF @inherited<>''
  INSERT dbo.CountyAccount(Sid,Account,WindowsRole) VALUES(@sid,@name,@inherited);
 COMMIT;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.AssignmentSyncState AS
BEGIN
 SET NOCOUNT ON;
 SELECT Enabled FROM dbo.AssignmentSyncSettings WITH(HOLDLOCK) WHERE Id=1;
 SELECT Sid,Account,COALESCE(AssignedRole,WindowsRole,'') FROM dbo.CountyAccount;
END

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.AssignmentRequireBackup @revision uniqueidentifier AS
 IF NOT EXISTS(SELECT 1 FROM dbo.AssignmentBackupReceipt WHERE Revision=@revision) THROW 50312,'Run Backup-AssignmentReconcile.ps1 on the server before applying this preview.',1;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.AssignmentSyncSet @enabled bit,@actorSid varchar(184),@inherited varchar(16) AS
BEGIN
 IF COALESCE((SELECT AssignedRole FROM dbo.CountyAccount WHERE Sid=@actorSid),@inherited)<>'Administrator' THROW 50201,'Administrator required.',1;
 UPDATE dbo.AssignmentSyncSettings SET Enabled=@enabled WHERE Id=1;
END

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.BoardThread @task uniqueidentifier,@actor nvarchar(256),@kind varchar(8),@body nvarchar(2000)=NULL,@bytes varbinary(max)=NULL,@id bigint=NULL AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.AssignmentSyncLog @actor nvarchar(256),@entries nvarchar(max) AS
 UPDATE c SET AssignmentDetails=@entries FROM dbo.MeridianChange c
 JOIN dbo.MeridianWorkspace w ON w.Revision=c.AfterRevision AND w.Id=1
 WHERE c.Actor=@actor;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

-- The legacy store is one JSON document. Patch only the affected arrays/rows in it.
-- The update uses the workspace revision and fires its existing history trigger once.
CREATE   PROCEDURE dbo.AssignmentPatch @revision uniqueidentifier,@ops nvarchar(max),@actor nvarchar(256) AS
BEGIN
 SET NOCOUNT ON;
 DECLARE @json nvarchar(max),@i int=0,@path nvarchar(512),@value nvarchar(max),@count int=(SELECT COUNT(*) FROM OPENJSON(@ops));
 SELECT @json=Payload FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1 AND Revision=@revision;
 IF @json IS NULL BEGIN SELECT 0;RETURN;END
 WHILE @i<@count BEGIN
  SELECT @path=path,@value=value FROM OPENJSON(JSON_QUERY(@ops,CONCAT('$[',@i,']'))) WITH(path nvarchar(512),value nvarchar(max) AS JSON);
  SET @json=JSON_MODIFY(@json,@path,JSON_QUERY(@value));SET @i+=1;
 END
 IF @count>0 UPDATE dbo.MeridianWorkspace SET Payload=@json,Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor WHERE Id=1;
 SELECT 1;
END

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.CountyDelete @revision uniqueidentifier,@number int,@key nvarchar(100),@payload nvarchar(max),@actor nvarchar(256) AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.CountyPost @project nvarchar(100),@task nvarchar(100),@actor nvarchar(256),@text nvarchar(2000),@name nvarchar(160),@file varbinary(max) AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyMeetingReview
 @reader nvarchar(184),@owner nvarchar(184),@name nvarchar(80),@workspace uniqueidentifier,
 @snapshot nvarchar(max)=NULL,@expected uniqueidentifier=NULL,@groupRevision varchar(16)=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 BEGIN TRAN;
 DECLARE @members nvarchar(max),@revision varchar(16),@current uniqueidentifier;
 SELECT @members=g.Projects,@revision=CONVERT(char(16),CONVERT(binary(8),g.Revision),2)
 FROM dbo.ScheduleProjectGroup g WITH(HOLDLOCK)
 WHERE g.AccountSid=@owner AND g.Name=@name AND (@owner=@reader OR EXISTS(
 SELECT 1 FROM OPENJSON(g.SharedWith) j JOIN dbo.CountyGroupRecipients u ON u.Sid=j.value WHERE u.Sid=@reader));
 IF @members IS NULL THROW 50431,'Group unavailable',1;
 IF NOT EXISTS(SELECT 1 FROM dbo.MeridianWorkspace WITH(HOLDLOCK) WHERE Id=1 AND Revision=@workspace)
 THROW 50432,'Schedule changed',1;
 IF @snapshot IS NOT NULL
 BEGIN
  SELECT @current=Token FROM dbo.ScheduleMeetingReview WITH(UPDLOCK,HOLDLOCK) WHERE OwnerSid=@owner AND GroupName=@name AND ReaderSid=@reader;
  IF @groupRevision IS NULL OR @revision<>@groupRevision OR (@current IS NULL AND @expected IS NOT NULL) OR (@current IS NOT NULL AND (@expected IS NULL OR @current<>@expected))
   THROW 50432,'Review changed',1;
  IF @current IS NULL INSERT dbo.ScheduleMeetingReview VALUES(@owner,@name,@reader,@snapshot,SYSUTCDATETIME(),NEWID());
  ELSE UPDATE dbo.ScheduleMeetingReview SET Snapshot=@snapshot,ReviewedUtc=SYSUTCDATETIME(),Token=NEWID() WHERE OwnerSid=@owner AND GroupName=@name AND ReaderSid=@reader;
 END;
 SELECT @members,@revision,r.Snapshot,r.ReviewedUtc,r.Token FROM (VALUES(1)) v(n)
 LEFT JOIN dbo.ScheduleMeetingReview r ON r.OwnerSid=@owner AND r.GroupName=@name AND r.ReaderSid=@reader;
 COMMIT;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyGroupUsers @sid nvarchar(184)
AS SELECT Sid,Account FROM dbo.CountyGroupRecipients WHERE Sid<>@sid ORDER BY Account;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountySharedGroups @sid nvarchar(184)
AS
 SELECT g.Name,g.Projects,g.AccountSid,COALESCE(a.Account,g.AccountSid)
 FROM dbo.ScheduleProjectGroup g LEFT JOIN dbo.CountyAccount a ON a.Sid=g.AccountSid
 WHERE EXISTS(SELECT 1 FROM OPENJSON(g.SharedWith) j JOIN dbo.CountyGroupRecipients u ON u.Sid=j.value WHERE u.Sid=@sid)
 ORDER BY g.Name,g.AccountSid;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.CountyScheduleView
 @sid nvarchar(184), @gantt varchar(8)=NULL, @calendar varchar(8)=NULL,
 @projects nvarchar(max)=NULL, @import bit=0, @planner varchar(8)=NULL, @plannerProjects nvarchar(max)=NULL,
 @ganttProjects nvarchar(max)=NULL, @calendarProjects nvarchar(max)=NULL, @groupName nvarchar(80)=NULL,
 @oldName nvarchar(80)=NULL,@expected varchar(16)=NULL,@remove bit=0,@sharedWith nvarchar(max)=NULL
AS
BEGIN
 SET NOCOUNT ON; SET XACT_ABORT ON;
 IF @remove=1
 BEGIN
  DELETE dbo.ScheduleProjectGroup WHERE AccountSid=@sid AND Name=@oldName AND CONVERT(char(16),CONVERT(binary(8),Revision),2)=@expected COLLATE Latin1_General_100_BIN2;
  IF @@ROWCOUNT=0 THROW 50424,'Group changed or was removed',1;
 END
 ELSE IF @gantt IS NOT NULL OR @calendar IS NOT NULL OR @projects IS NOT NULL OR @planner IS NOT NULL OR @plannerProjects IS NOT NULL OR @ganttProjects IS NOT NULL OR @calendarProjects IS NOT NULL
 BEGIN
  BEGIN TRAN;
  IF @groupName IS NOT NULL
  BEGIN
   DECLARE @members nvarchar(max)=COALESCE(@ganttProjects,@calendarProjects,@plannerProjects),@existing nvarchar(max);
   IF @oldName IS NOT NULL
   BEGIN
    IF @sharedWith IS NOT NULL AND EXISTS(
     SELECT 1 FROM OPENJSON(@sharedWith) j WHERE j.type<>1 OR j.value=@sid OR NOT EXISTS(
       SELECT 1 FROM dbo.CountyGroupRecipients u WHERE u.Sid=j.value))
     THROW 50427,'Recipient unavailable',1;
    UPDATE dbo.ScheduleProjectGroup SET Name=@groupName,Projects=@members,SharedWith=COALESCE(@sharedWith,SharedWith)
     WHERE AccountSid=@sid AND Name=@oldName AND CONVERT(char(16),CONVERT(binary(8),Revision),2)=@expected COLLATE Latin1_General_100_BIN2;
    IF @@ROWCOUNT=0 THROW 50424,'Group changed or was removed',1;
   END
   ELSE
   BEGIN
   SELECT @existing=Projects FROM dbo.ScheduleProjectGroup WITH(UPDLOCK,HOLDLOCK) WHERE AccountSid=@sid AND Name=@groupName;
   IF @existing IS NULL INSERT dbo.ScheduleProjectGroup(AccountSid,Name,Projects) VALUES(@sid,@groupName,@members);
   ELSE IF @existing COLLATE Latin1_General_100_BIN2 <> @members COLLATE Latin1_General_100_BIN2 THROW 50420,'Group name already used',1;
   END
  END;
  IF EXISTS(SELECT 1 FROM dbo.ScheduleViewPreference WITH(UPDLOCK,HOLDLOCK) WHERE AccountSid=@sid)
   UPDATE dbo.ScheduleViewPreference SET
    GanttProjects=COALESCE(@ganttProjects,GanttProjects),
    CalendarProjects=COALESCE(@calendarProjects,CalendarProjects),
    PlannerScope=COALESCE(@planner,PlannerScope),
    PlannerProjects=COALESCE(@plannerProjects,PlannerProjects),
    Gantt=CASE WHEN @import=1 THEN COALESCE(Gantt,@gantt) ELSE COALESCE(@gantt,Gantt) END,
    Calendar=CASE WHEN @import=1 THEN COALESCE(Calendar,@calendar) ELSE COALESCE(@calendar,Calendar) END,
    Projects=CASE WHEN @import=1 THEN COALESCE(Projects,@projects) ELSE COALESCE(@projects,Projects) END
   WHERE AccountSid=@sid;
  ELSE INSERT dbo.ScheduleViewPreference(AccountSid,Gantt,Calendar,Projects,PlannerScope,PlannerProjects,GanttProjects,CalendarProjects) VALUES(@sid,@gantt,@calendar,@projects,@planner,@plannerProjects,@ganttProjects,@calendarProjects);
  COMMIT;
 END;
 SELECT Gantt,Calendar,Projects,PlannerScope,PlannerProjects,COALESCE(GanttProjects,Projects),COALESCE(CalendarProjects,Projects) FROM dbo.ScheduleViewPreference WHERE AccountSid=@sid;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.CountySave @revision uniqueidentifier,@payload nvarchar(max),@actor nvarchar(256) AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.SaveWorkspace
 @revision uniqueidentifier,@payload nvarchar(max),@actor nvarchar(256)
AS
BEGIN
 SET NOCOUNT ON;
 UPDATE dbo.MeridianWorkspace SET Payload=@payload,Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor
 WHERE Id=1 AND Revision=@revision;
 SELECT @@ROWCOUNT;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE dbo.ReadWorkspace AS
 SELECT Revision,Payload FROM dbo.MeridianWorkspace WHERE Id=1;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianWatch AS
 SELECT Revision,(SELECT ISNULL(MAX(EntryId),0) FROM dbo.MeridianDiscussion) AS LastEntry FROM dbo.MeridianWorkspace WHERE Id=1;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianUndoRange @revision uniqueidentifier,@first bigint,@actor nvarchar(256),@admin bit AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianUndo @revision uniqueidentifier,@actor nvarchar(256),@admin bit AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianHoursDecide @id bigint,@approve bit,@rate decimal(18,4),@actor nvarchar(256) AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianHoursSubmit @project int,@task int,@worker nvarchar(256),@date date,@hours decimal(6,2),@note nvarchar(300) AS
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
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.MeridianArchiveSource @project int AS
BEGIN
 SET NOCOUNT ON;
 SELECT SigningKey FROM dbo.MeridianArchiveIdentity WHERE Id=1;
 SELECT ProjectJson FROM dbo.Projects WHERE ProjectNumber=@project;
 SELECT ProjectNumber,COALESCE(JSON_VALUE(ProjectJson,'$.key'),CONCAT('original-',ProjectNumber-1)) AS ProjectKey FROM dbo.Projects;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROC dbo.CountyHoursSubmit @revision uniqueidentifier,@project int,@task int,@worker nvarchar(256),@date date,@hours decimal(6,2),@note nvarchar(300) AS
BEGIN
 SET NOCOUNT ON;SET XACT_ABORT ON;BEGIN TRAN;
 IF NOT EXISTS(SELECT 1 FROM dbo.MeridianWorkspace WITH(UPDLOCK,HOLDLOCK) WHERE Id=1 AND Revision=@revision) THROW 50004,'Project changed. Refresh the timesheet.',1;
 EXEC dbo.MeridianHoursSubmit @project,@task,@worker,@date,@hours,@note;
 COMMIT;
END;

GO
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   TRIGGER [dbo].[MeridianLogSave] ON [dbo].[MeridianWorkspace] AFTER UPDATE AS
BEGIN
 SET NOCOUNT ON;
 INSERT dbo.MeridianChange(ChangedUtc,Actor,AfterRevision,BeforePayload)
 SELECT i.SavedUtc,i.SavedBy,i.Revision,COMPRESS(d.Payload) FROM inserted i JOIN deleted d ON d.Id=i.Id;
 -- Keep permanent event metadata and at most 40 compressed undo snapshots.
 DECLARE @last bigint=(SELECT MAX(ChangeId) FROM dbo.MeridianChange);
 UPDATE dbo.MeridianChange SET BeforePayload=NULL WHERE ChangeId<=@last-40 AND BeforePayload IS NOT NULL;
END;

GO
ALTER TABLE [dbo].[MeridianWorkspace] ENABLE TRIGGER [MeridianLogSave]
GO
GO
