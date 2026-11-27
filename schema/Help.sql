IF OBJECT_ID(N'dbo.HelpRating',N'U') IS NULL
 CREATE TABLE dbo.HelpRating(
  Topic varchar(90) NOT NULL, VoterSid nvarchar(184) NOT NULL, Helpful bit NOT NULL,
  UpdatedUtc datetime2 NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT PK_HelpRating PRIMARY KEY(Topic,VoterSid)
 );
GO
CREATE OR ALTER PROCEDURE dbo.CountyHelpRating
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
CREATE OR ALTER PROCEDURE dbo.CountyHelpSummary AS
BEGIN
 SET NOCOUNT ON;
 SELECT Topic,SUM(CONVERT(int,Helpful)) AS Positive,COUNT(*)-SUM(CONVERT(int,Helpful)) AS Negative
 FROM dbo.HelpRating GROUP BY Topic ORDER BY Negative DESC,Topic;
END;
GO
GRANT EXECUTE ON dbo.CountyHelpRating TO [IIS APPPOOL\MeridianPlanner];
GRANT EXECUTE ON dbo.CountyHelpSummary TO [IIS APPPOOL\MeridianPlanner];
