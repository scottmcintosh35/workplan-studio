using Microsoft.Data.SqlClient;

// Deletes account audit rows older than AUDIT_RETENTION_DAYS, shortly after startup and then daily.
// The work is done by localid.PruneAudit, which refuses to remove anything newer than 90 days.
sealed class AuditPruner(ILogger<AuditPruner> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        try
        {
            await Task.Delay(TimeSpan.FromMinutes(1), stop);
            using var timer = new PeriodicTimer(TimeSpan.FromHours(24));
            do
                await PruneOnce(stop);
            while (await timer.WaitForNextTickAsync(stop));
        }
        catch (OperationCanceledException) { }
    }

    async Task PruneOnce(CancellationToken stop)
    {
        int days = LocalAccounts.AuditRetentionDays, total = 0, batch;
        try
        {
            await using var db = new SqlConnection(PlannerDatabase.Connect(false));
            await db.OpenAsync(stop);
            do
            {
                await using var cmd = new SqlCommand("EXEC localid.PruneAudit @days", db);
                cmd.Parameters.AddWithValue("@days", days);
                batch = Convert.ToInt32(await cmd.ExecuteScalarAsync(stop));
                total += batch;
            } while (batch > 0);
            if (total > 0)
                log.LogInformation("Removed {Count} account audit rows older than {Days} days.", total, days);
        }
        catch (SqlException e) { log.LogWarning(e, "Account audit pruning failed; will retry in 24 hours."); }
    }
}
