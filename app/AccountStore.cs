using Microsoft.Data.SqlClient;
using System.Data;
using System.Security.Cryptography;
using System.Text;

sealed class AccountStore : IAsyncDisposable
{
    public SqlConnection Db { get; } = new(PlannerDatabase.Connect(false));
    public SqlTransaction Tx { get; private set; } = null!;
    public async Task Open(bool writing)
    {
        await Db.OpenAsync();
        Tx = (SqlTransaction)await Db.BeginTransactionAsync();
        // Serialize mutations with permission checks, including the first enrollment.
        await Run("DECLARE @n int; EXEC @n=sys.sp_getapplock @Resource='PlannerLocalSecurity',@LockMode=@p0,@LockOwner='Transaction',@LockTimeout=15000; IF @n<0 THROW 51003,'Security operations busy.',1;", writing ? "Exclusive" : "Shared");
    }
    SqlCommand Cmd(string sql, params object?[] args)
    {
        var cmd = new SqlCommand(sql, Db, Tx);
        for (int i = 0; i < args.Length; i++)
            cmd.Parameters.AddWithValue("@p" + i, args[i] ?? DBNull.Value);
        return cmd;
    }
    public async Task Run(string sql, params object?[] args)
    {
        using var cmd = Cmd(sql, args);
        await cmd.ExecuteNonQueryAsync();
    }
    public async Task<object?> One(string sql, params object?[] args)
    {
        using var cmd = Cmd(sql, args);
        return await cmd.ExecuteScalarAsync();
    }
    public async Task<List<object[]>> Rows(string sql, params object?[] args)
    {
        using var cmd = Cmd(sql, args);
        using var reader = await cmd.ExecuteReaderAsync();
        var all = new List<object[]>();
        while (await reader.ReadAsync())
        {
            var row = new object[reader.FieldCount];
            reader.GetValues(row);
            all.Add(row);
        }
        return all;
    }
    public Task Audit(string actor, string kind, string detail) => Run("INSERT localid.Audit(Actor,Event,Detail) VALUES(@p0,@p1,@p2)", actor, kind, detail);
    public static byte[] TokenHash(string token) => SHA256.HashData(Encoding.ASCII.GetBytes(token));
    public async Task<LocalActor?> Who(string? token)
    {
        if (token?.Length != 64)
            return null;
        var rows = await Rows("SELECT p.Id,p.Username,p.Role,p.MustChange FROM localid.Session s JOIN localid.Person p ON p.Id=s.Person WHERE s.Token=@p0 AND s.Expires>SYSUTCDATETIME() AND p.Enabled=1", TokenHash(token));
        if (rows.Count == 0)
            return null;
        var r = rows[0];
        var perms = await Rows("""
            SELECT k.Name FROM localid.Permission k LEFT JOIN localid.RolePermission rp ON rp.Permission=k.Name AND rp.Role=@p0
            LEFT JOIN localid.UserPermission up ON up.Person=@p1 AND up.Permission=k.Name
            WHERE @p0='Administrator' OR COALESCE(up.Allowed,CASE WHEN rp.Role IS NULL THEN 0 ELSE 1 END)=1
            """, r[2], r[0]);
        return new((Guid)r[0], (string)r[1], (string)r[2], (bool)r[3], perms.Select(x => (string)x[0]).ToHashSet());
    }
    public async ValueTask DisposeAsync()
    {
        if (Tx != null)
            await Tx.DisposeAsync();
        await Db.DisposeAsync();
    }
}
record LocalActor(Guid Id, string Name, string Role, bool MustChange, HashSet<string> Grants)
{
    public bool Can(string key) => Grants.Contains(key);
}
