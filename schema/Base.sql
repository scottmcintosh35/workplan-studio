CREATE TABLE dbo.MeridianWorkspace(
 Id tinyint NOT NULL PRIMARY KEY CHECK(Id=1),
 Revision uniqueidentifier NOT NULL,
 Payload nvarchar(max) NOT NULL CHECK(ISJSON(Payload,ARRAY)=1),
 SavedUtc datetime2 NOT NULL,
 SavedBy nvarchar(256) NOT NULL
);
GO
CREATE OR ALTER PROCEDURE dbo.ReadWorkspace AS
 SELECT Revision,Payload FROM dbo.MeridianWorkspace WHERE Id=1;
GO
CREATE OR ALTER PROCEDURE dbo.SaveWorkspace
 @revision uniqueidentifier,@payload nvarchar(max),@actor nvarchar(256)
AS
BEGIN
 SET NOCOUNT ON;
 UPDATE dbo.MeridianWorkspace SET Payload=@payload,Revision=NEWID(),SavedUtc=SYSUTCDATETIME(),SavedBy=@actor
 WHERE Id=1 AND Revision=@revision;
 SELECT @@ROWCOUNT;
END;
GO
CREATE OR ALTER VIEW dbo.Projects AS
 SELECT CONVERT(int,j.[key])+1 AS ProjectNumber,JSON_VALUE(j.value,'$.name') AS ProjectName,
 TRY_CONVERT(decimal(19,4),JSON_VALUE(j.value,'$.budget')) AS Budget,j.value AS ProjectJson
 FROM dbo.MeridianWorkspace w CROSS APPLY OPENJSON(w.Payload) j;
GO
CREATE OR ALTER VIEW dbo.Tasks AS
 SELECT p.ProjectNumber,p.ProjectName,TRY_CONVERT(int,JSON_VALUE(t.value,'$.id')) AS TaskID,
 JSON_VALUE(t.value,'$.name') AS TaskName,t.value AS TaskJson
 FROM dbo.Projects p CROSS APPLY OPENJSON(p.ProjectJson,'$.tasks') t;
