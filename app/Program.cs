using Microsoft.Data.SqlClient;

// Container healthcheck: the runtime image has no curl, so probe /ready from the app itself.
if (args is ["healthcheck"])
{
    var port = (Environment.GetEnvironmentVariable("ASPNETCORE_HTTP_PORTS") ?? "8080").Split(';', ',')[0].Trim();
    using var probe = new HttpClient(new HttpClientHandler { UseProxy = false }) { Timeout = TimeSpan.FromSeconds(5) };
    try
    {
        using var reply = await probe.GetAsync($"http://127.0.0.1:{port}/ready");
        Environment.ExitCode = reply.IsSuccessStatusCode ? 0 : 1;
    }
    catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { Environment.ExitCode = 1; }
    return;
}
if (args is ["db-init"])
{
    await Provision.Run();
    return;
}
var builder = WebApplication.CreateBuilder(args);

if (args is ["reset-admin", var username])
{

    Environment.ExitCode = await LocalAccounts.Reset(username);
    return;
}
LocalAccounts.Configure(builder);
var app = builder.Build();
LocalAccounts.Install(app);
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGet("/ready", async (CancellationToken stop) =>
{
    try
    {
        await using var connection = new SqlConnection(PlannerDatabase.Connect(false));
        await connection.OpenAsync(stop);
        await using var command = new SqlCommand("EXEC dbo.LinuxTestReady", connection);
        {
            // Also require the latest account migration, so an app upgraded without re-running db-init reports not ready.
            await using var accountCheck = new SqlCommand("SELECT CASE WHEN COL_LENGTH('localid.Person','LastLoginUtc') IS NOT NULL AND OBJECT_ID('localid.PruneAudit','P') IS NOT NULL AND OBJECT_ID('localid.DataProtectionKey','U') IS NOT NULL THEN (SELECT COUNT(*) FROM localid.Role WHERE Name IN ('Administrator','Project Manager','Contributor','Viewer')) ELSE 0 END", connection);
            if (!Equals(await accountCheck.ExecuteScalarAsync(stop), 4))
                return Results.StatusCode(503);
        }
        return Equals(await command.ExecuteScalarAsync(stop), 1)
            ? Results.Ok(new
            {
                schema = 1,
                ready = true
            })
            : Results.StatusCode(503);
    }
    catch (SqlException) { return Results.StatusCode(503); }
});
// Compatibility paths are handled by authenticated middleware; never serve source files.
app.Map("/{page}.aspx", () => Results.Unauthorized());
await app.RunAsync();

static class PlannerDatabase
{
    public static string Secret(string name) => Environment.GetEnvironmentVariable(name)
        is { Length: > 0 } value ? value : throw new InvalidOperationException($"Missing {name}");
    public static string Connect(bool admin) => new SqlConnectionStringBuilder
    {
        DataSource = Environment.GetEnvironmentVariable("SQL_HOST") ?? "localhost,1433",
        InitialCatalog = admin ? "master" : "MeridianPlanner",
        UserID = admin ? Environment.GetEnvironmentVariable("SQL_ADMIN_USER") ?? "sa" : "planner_app",
        Password = Secret(admin ? "MSSQL_SA_PASSWORD" : "PLANNER_APP_PASSWORD"),
        Encrypt = true,
        TrustServerCertificate = bool.Parse(Environment.GetEnvironmentVariable("SQL_TRUST_CERT") ?? "false"),
        ConnectTimeout = 5,
        ApplicationName = "Workplan Studio"
    }.ConnectionString;
}
