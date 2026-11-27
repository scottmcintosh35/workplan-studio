IF OBJECT_ID('dbo.ScheduleLegendPreference','U') IS NULL
 CREATE TABLE dbo.ScheduleLegendPreference(
  AccountSid nvarchar(184) NOT NULL,
  ProjectKey nvarchar(240) COLLATE Latin1_General_100_BIN2 NOT NULL,
  Hidden bit NOT NULL,
  CONSTRAINT PK_ScheduleLegendPreference PRIMARY KEY(AccountSid,ProjectKey)
 );
GO
-- Copy the former shared legend exactly once. Later upgrades preserve both sets.
IF COL_LENGTH('dbo.ScheduleLegendPreference','Planner') IS NULL AND COL_LENGTH('dbo.ScheduleLegendPreference','Surface') IS NULL
BEGIN
 ALTER TABLE dbo.ScheduleLegendPreference ADD Planner bit NOT NULL DEFAULT(0);
 ALTER TABLE dbo.ScheduleLegendPreference DROP CONSTRAINT PK_ScheduleLegendPreference;
 EXEC(N'ALTER TABLE dbo.ScheduleLegendPreference ADD CONSTRAINT PK_ScheduleLegendPreference PRIMARY KEY(AccountSid,Planner,ProjectKey);
        INSERT dbo.ScheduleLegendPreference(AccountSid,Planner,ProjectKey,Hidden)
        SELECT AccountSid,1,ProjectKey,Hidden FROM dbo.ScheduleLegendPreference WHERE Planner=0;');
END;
GO
-- Surface 0 is Gantt, 1 is Planner, and 2 is the Project calendar.
IF COL_LENGTH('dbo.ScheduleLegendPreference','Surface') IS NULL
BEGIN
 ALTER TABLE dbo.ScheduleLegendPreference DROP CONSTRAINT PK_ScheduleLegendPreference;
 DECLARE @defaultName sysname=(SELECT OBJECT_NAME(default_object_id) FROM sys.columns
   WHERE object_id=OBJECT_ID('dbo.ScheduleLegendPreference') AND name='Planner' AND default_object_id<>0);
 DECLARE @quotedDefault nvarchar(258)=QUOTENAME(@defaultName);
 IF @quotedDefault IS NOT NULL EXEC(N'ALTER TABLE dbo.ScheduleLegendPreference DROP CONSTRAINT '+@quotedDefault);
 EXEC sys.sp_rename 'dbo.ScheduleLegendPreference.Planner','Surface','COLUMN';
 EXEC(N'ALTER TABLE dbo.ScheduleLegendPreference ALTER COLUMN Surface tinyint NOT NULL;
        ALTER TABLE dbo.ScheduleLegendPreference ADD CONSTRAINT PK_ScheduleLegendPreference PRIMARY KEY(AccountSid,Surface,ProjectKey);
        INSERT dbo.ScheduleLegendPreference(AccountSid,Surface,ProjectKey,Hidden)
        SELECT AccountSid,2,ProjectKey,Hidden FROM dbo.ScheduleLegendPreference WHERE Surface=0;');
END;
GO
CREATE OR ALTER PROCEDURE dbo.CountyLegendPreferences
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
GRANT EXECUTE ON dbo.CountyLegendPreferences TO [IIS APPPOOL\MeridianPlanner];
GO
IF OBJECT_ID('dbo.ScheduleViewPreference','U') IS NULL
 CREATE TABLE dbo.ScheduleViewPreference(
  AccountSid nvarchar(184) PRIMARY KEY,
  Gantt varchar(8) NULL CHECK(Gantt IN ('all','selected','custom')),
  Calendar varchar(8) NULL CHECK(Calendar IN ('all','selected','custom')),
  Projects nvarchar(max) NULL CHECK(ISJSON(Projects)=1)
 );
GO
IF COL_LENGTH('dbo.ScheduleViewPreference','PlannerScope') IS NULL
 ALTER TABLE dbo.ScheduleViewPreference ADD PlannerScope varchar(8) NULL CHECK(PlannerScope IN ('plan','all','custom'));
IF COL_LENGTH('dbo.ScheduleViewPreference','PlannerProjects') IS NULL
 ALTER TABLE dbo.ScheduleViewPreference ADD PlannerProjects nvarchar(max) NULL CHECK(ISJSON(PlannerProjects)=1);
GO
IF COL_LENGTH('dbo.ScheduleViewPreference','GanttProjects') IS NULL
 ALTER TABLE dbo.ScheduleViewPreference ADD GanttProjects nvarchar(max) NULL CHECK(ISJSON(GanttProjects)=1);
IF COL_LENGTH('dbo.ScheduleViewPreference','CalendarProjects') IS NULL
 ALTER TABLE dbo.ScheduleViewPreference ADD CalendarProjects nvarchar(max) NULL CHECK(ISJSON(CalendarProjects)=1);
GO
IF OBJECT_ID('dbo.ScheduleProjectGroup','U') IS NULL
 CREATE TABLE dbo.ScheduleProjectGroup(
  AccountSid nvarchar(184) NOT NULL,
  Name nvarchar(80) NOT NULL,
  Projects nvarchar(max) NOT NULL CHECK(ISJSON(Projects)=1),
  CONSTRAINT PK_ScheduleProjectGroup PRIMARY KEY(AccountSid,Name)
 );
GO
IF COL_LENGTH('dbo.ScheduleProjectGroup','Revision') IS NULL
 ALTER TABLE dbo.ScheduleProjectGroup ADD Revision rowversion;
GO
IF COL_LENGTH('dbo.ScheduleProjectGroup','SharedWith') IS NULL
 ALTER TABLE dbo.ScheduleProjectGroup ADD SharedWith nvarchar(max) NOT NULL DEFAULT N'[]' CHECK(ISJSON(SharedWith)=1);
GO
CREATE OR ALTER VIEW dbo.CountyGroupRecipients AS
 SELECT Sid,Account FROM dbo.CountyAccount WHERE COALESCE(AssignedRole,WindowsRole,'') IN ('Administrator','Manager','Editor','Staff','Reader');
GO
CREATE OR ALTER PROCEDURE dbo.CountyGroupUsers @sid nvarchar(184)
AS SELECT Sid,Account FROM dbo.CountyGroupRecipients WHERE Sid<>@sid ORDER BY Account;
GO
CREATE OR ALTER PROCEDURE dbo.CountySharedGroups @sid nvarchar(184)
AS
 SELECT g.Name,g.Projects,g.AccountSid,COALESCE(a.Account,g.AccountSid)
 FROM dbo.ScheduleProjectGroup g LEFT JOIN dbo.CountyAccount a ON a.Sid=g.AccountSid
 WHERE EXISTS(SELECT 1 FROM OPENJSON(g.SharedWith) j JOIN dbo.CountyGroupRecipients u ON u.Sid=j.value WHERE u.Sid=@sid)
 ORDER BY g.Name,g.AccountSid;
GO
GRANT EXECUTE ON dbo.CountySharedGroups TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountyGroupUsers TO [IIS APPPOOL\MeridianPlanner];
GO
CREATE OR ALTER PROCEDURE dbo.CountyScheduleGroups @sid nvarchar(184)
AS SELECT Name,Projects,CONVERT(char(16),CONVERT(binary(8),Revision),2),SharedWith FROM dbo.ScheduleProjectGroup WHERE AccountSid=@sid ORDER BY Name;
GO
GRANT EXECUTE ON dbo.CountyScheduleGroups TO [IIS APPPOOL\MeridianPlanner];
GO
CREATE OR ALTER PROCEDURE dbo.CountyScheduleView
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
GRANT EXECUTE ON dbo.CountyScheduleView TO [IIS APPPOOL\MeridianPlanner];
GO
IF OBJECT_ID('dbo.ScheduleMeetingReview','U') IS NULL
 CREATE TABLE dbo.ScheduleMeetingReview(
  OwnerSid nvarchar(184) NOT NULL, GroupName nvarchar(80) NOT NULL, ReaderSid nvarchar(184) NOT NULL,
  Snapshot nvarchar(max) NOT NULL CHECK(ISJSON(Snapshot)=1), ReviewedUtc datetime2 NOT NULL, Token uniqueidentifier NOT NULL,
  PRIMARY KEY(OwnerSid,GroupName,ReaderSid), FOREIGN KEY(OwnerSid,GroupName) REFERENCES dbo.ScheduleProjectGroup(AccountSid,Name) ON UPDATE CASCADE ON DELETE CASCADE
 );
GO
CREATE OR ALTER PROCEDURE dbo.CountyMeetingReview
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
GRANT EXECUTE ON dbo.CountyMeetingReview TO [IIS APPPOOL\MeridianPlanner];
