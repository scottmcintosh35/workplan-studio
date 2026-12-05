using System.Data;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;

static class Provision
{
    const string Database = "MeridianPlanner";
    static SqlCommand Command(SqlConnection db, string query, SqlTransaction? tx = null)
        => new(query, db, tx)
        {
            CommandTimeout = 600
        };

    static async Task Execute(SqlConnection db, string query, SqlTransaction? tx = null)
    {
        using var cmd = Command(db, query, tx);
        await cmd.ExecuteNonQueryAsync();
    }

    public static async Task Run()
    {
        await using var db = new SqlConnection(PlannerDatabase.Connect(true));
        await db.OpenAsync();
        await Execute(db, """
            DECLARE @r int;
            EXEC @r=sys.sp_getapplock @Resource='MeridianLinuxTestInit',@LockMode='Exclusive',
                @LockOwner='Session',@LockTimeout=30000;
            IF @r<0 THROW 51000,'Database initialization is already running.',1;
            """);
        using var exists = Command(db, "SELECT DB_ID('MeridianPlanner')");
        bool fresh = await exists.ExecuteScalarAsync() is DBNull;
        if (fresh)
            await Execute(db, "CREATE DATABASE [MeridianPlanner]");

        string password = PlannerDatabase.Secret("PLANNER_APP_PASSWORD");
        if (password.Length > 128)
            throw new InvalidOperationException("Application password exceeds SQL login limit.");
        using (var login = Command(db, """
            IF SUSER_ID('planner_app') IS NULL BEGIN
                DECLARE @ddl nvarchar(max)=N'CREATE LOGIN planner_app WITH PASSWORD='+QUOTENAME(@pwd,'''')+N', CHECK_POLICY=ON';
                EXEC (@ddl);
            END;
            """))
        {
            login.Parameters.Add("@pwd", SqlDbType.NVarChar, 128).Value = password;
            await login.ExecuteNonQueryAsync();
        }
        db.ChangeDatabase(Database);
        using var tx = db.BeginTransaction();
        using var baseTable = Command(db, "SELECT OBJECT_ID('dbo.MeridianWorkspace','U')", tx);
        if (await baseTable.ExecuteScalarAsync() is DBNull)
        {

            await Script(db, tx, "Base.sql");
            using var seed = Command(db, """
                INSERT dbo.MeridianWorkspace(Id,Revision,Payload,SavedUtc,SavedBy)
                VALUES(1,NEWID(),@seed,SYSUTCDATETIME(),'Initial workspace')
                """, tx);
            seed.Parameters.Add("@seed", SqlDbType.NVarChar, -1).Value = "[]";
            await seed.ExecuteNonQueryAsync();
        }
        await Execute(db, """
            IF (SELECT COUNT(*) FROM dbo.MeridianWorkspace WHERE Id=1 AND ISJSON(Payload,ARRAY)=1)<>1
                THROW 51001,'Missing or invalid workspace row.',1;
            IF USER_ID('planner_app') IS NULL CREATE USER planner_app FOR LOGIN planner_app;
            ELSE ALTER USER planner_app WITH LOGIN=planner_app;
            GRANT EXECUTE ON dbo.ReadWorkspace TO planner_app;
            GRANT EXECUTE ON dbo.SaveWorkspace TO planner_app;
            """, tx);
        // Keep Windows T-SQL source authoritative. Substitute only the grant recipient.
        foreach (string script in new[] { "Collaboration.sql", "Planner.sql", "Help.sql", "Legend.sql" })
            await Script(db, tx, script);
        await Execute(db, """
            IF OBJECT_ID('dbo.LinuxTestSchema','U') IS NULL
              CREATE TABLE dbo.LinuxTestSchema(Version int NOT NULL PRIMARY KEY);
            IF EXISTS (SELECT 1 FROM dbo.LinuxTestSchema WHERE Version<>1)
              THROW 51002,'Unexpected Linux foundation schema version.',1;
            IF NOT EXISTS (SELECT 1 FROM dbo.LinuxTestSchema) INSERT dbo.LinuxTestSchema VALUES(1);
            """, tx);
        await Execute(db, """
            CREATE OR ALTER PROCEDURE dbo.LinuxTestReady AS
            SELECT CASE WHEN EXISTS (SELECT 1 FROM dbo.LinuxTestSchema WHERE Version=1)
             AND EXISTS (SELECT 1 FROM dbo.MeridianWorkspace WHERE Id=1)
             AND EXISTS (SELECT 1 FROM dbo.BoardMigration WHERE Version=1)
             AND OBJECT_ID('dbo.CountyMeetingReview','P') IS NOT NULL THEN 1 ELSE 0 END;
            """, tx);
        await Execute(db, "GRANT EXECUTE ON dbo.LinuxTestReady TO planner_app", tx);
        await Script(db, tx, "Accounts.sql");
        tx.Commit();
        await using var app = new SqlConnection(PlannerDatabase.Connect(false));
        await app.OpenAsync();
        using var ready = Command(app, "EXEC dbo.LinuxTestReady");
        if (!Equals(await ready.ExecuteScalarAsync(), 1))
            throw new InvalidOperationException("Runtime readiness failed.");
        Console.WriteLine("Test database ready (foundation version 1).");
    }

    static async Task Script(SqlConnection db, SqlTransaction tx, string file)
    {
        string text = await File.ReadAllTextAsync(Path.Combine("schema", file));
        text = text.Replace(@"[IIS APPPOOL\MeridianPlanner]", "[planner_app]");
        foreach (string batch in Regex.Split(text, @"(?im)^[ \t]*GO[ \t]*\r?$"))
            if (!string.IsNullOrWhiteSpace(batch))
                await Execute(db, batch, tx);
    }

}
