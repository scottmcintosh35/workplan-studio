using System.Data;
using System.Globalization;
using Microsoft.Data.SqlClient;

static partial class LocalAccounts
{
    // Matches the CHECK on dbo.MeridianDiscussion.Attachment and the browser's own limit.
    const int MaxAttachment = 3_000_000;

    // Undo restores a whole earlier workspace snapshot, bypassing the per-field write checks, so it
    // needs every permission such a snapshot can touch. Undoing someone else's save also needs users.manage.
    static readonly string[] UndoGrants = ["projects.create", "projects.edit", "projects.delete", "tasks.edit", "resources.manage", "planner.access", "reports.view"];

    static bool CanEdit(LocalActor actor) =>
        actor.Grants.Overlaps(["projects.create", "projects.edit", "tasks.edit", "tasks.assigned", "resources.manage"]);

    // The Activity panel: live refresh, discussion and attachments, the shared save history with undo,
    // and timesheet submission and approval. The stored procedures are in schema/Collaboration.sql.
    static async Task<IResult> Team(HttpContext c, AccountStore db, LocalActor actor, bool post)
    {
        if (!actor.Can("projects.view"))
            return Error(403, "View projects permission required.");
        if (post && c.Request.Headers["X-Meridian"] != "team")
            return Results.StatusCode(403);
        bool edit = CanEdit(actor), admin = actor.Can("users.manage"), undo = UndoGrants.All(actor.Can);
        bool review = actor.Can("resources.manage") && actor.Can("projects.edit");
        var q = c.Request.Query;
        switch (q["op"].ToString(), post)
        {
            case ("watch", false):
                return Results.Json((await ResultSets(db, "EXEC dbo.MeridianWatch"))[0]);

            case ("feed", false):
                {
                    if (!Key(q["project"], out var project, required: true) || !Key(q["task"], out var task))
                        return Results.BadRequest();
                    var sets = await ResultSets(db, "EXEC dbo.MeridianFeed @p0,@p1", project, task);
                    return Results.Json(new
                    {
                        post = edit,
                        undo,
                        admin,
                        changes = sets[0],
                        entries = sets[1]
                    });
                }

            case ("file", false):
                {
                    if (!long.TryParse(q["id"], out var id))
                        return Results.BadRequest();
                    var rows = await db.Rows("EXEC dbo.MeridianFile @p0", id);
                    if (rows.Count == 0)
                        return Results.NotFound();
                    // Always a download, never rendered: uploaded files are untrusted.
                    return Results.File((byte[])rows[0][1], "application/octet-stream", (string)rows[0][0]);
                }

            case ("post", true):
                {
                    if (!edit)
                        return Error(403, "Editing permission required to post.");
                    if (!Key(q["project"], out var project, required: true) || !Key(q["task"], out var task) || !c.Request.HasFormContentType)
                        return Results.BadRequest();
                    var form = await c.Request.ReadFormAsync();
                    string message = form["message"].ToString().Trim();
                    var file = form.Files["attachment"];
                    if (message.Length > 2000 || (message.Length == 0 && file == null) || file?.Length > MaxAttachment)
                        return Results.BadRequest();
                    string? name = null;
                    byte[]? bytes = null;
                    if (file != null)
                    {
                        name = FileName(file.FileName);
                        using var buffer = new MemoryStream();
                        await file.CopyToAsync(buffer);
                        bytes = buffer.ToArray();
                    }
                    await Exec(db, "dbo.CountyPost",
                        ("@project", SqlDbType.NVarChar, project), ("@task", SqlDbType.NVarChar, task), ("@actor", SqlDbType.NVarChar, actor.Name),
                        ("@text", SqlDbType.NVarChar, message), ("@name", SqlDbType.NVarChar, name), ("@file", SqlDbType.VarBinary, bytes));
                    return Results.Json(true);
                }

            case ("undo", true):
                {
                    if (!undo)
                        return Error(403, "Undo needs full project editing permissions.");
                    if (!Guid.TryParse(c.Request.Headers["X-Revision"], out var revision))
                        return Results.BadRequest();
                    long first;
                    if (c.Request.HasFormContentType && (await c.Request.ReadFormAsync()).TryGetValue("first", out var given))
                    {
                        if (!long.TryParse(given, out first))
                            return Results.BadRequest();
                    }
                    else
                    {
                        // "Undo the latest save" is the range that starts at the newest change. (dbo.MeridianUndo
                        // does the same, but rolls back inside the request's transaction when it declines.)
                        var latest = (await ResultSets(db, "EXEC dbo.MeridianFeed N'',N''"))[0].FirstOrDefault();
                        if (latest == null)
                            return Results.Conflict();
                        first = (long)latest["ChangeId"]!;
                    }
                    var done = await db.One("EXEC dbo.MeridianUndoRange @p0,@p1,@p2,@p3", revision, first, actor.Name, admin);
                    return Equals(done, 1) ? Results.Json(true) : Results.Conflict();
                }

            case ("hours", false):
                return Results.Json(new
                {
                    rows = (await ResultSets(db, "EXEC dbo.MeridianHoursList @p0,@p1", actor.Name, review))[0],
                    review
                });

            case ("submit", true):
                {
                    if (!edit)
                        return Error(403, "Editing permission required to submit time.");
                    if (!Guid.TryParse(c.Request.Headers["X-Revision"], out var revision) || !c.Request.HasFormContentType)
                        return Results.BadRequest();
                    var f = await c.Request.ReadFormAsync();
                    if (!int.TryParse(f["project"], out var project) || project < 1 || !int.TryParse(f["task"], out var task) || task < 0
                        || !DateTime.TryParseExact(f["date"], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
                        || !decimal.TryParse(f["hours"], NumberStyles.Number, CultureInfo.InvariantCulture, out var hours) || hours <= 0 || hours > 24
                        || f["note"].ToString().Length > 300)
                        return Results.BadRequest();
                    await Exec(db, "dbo.CountyHoursSubmit",
                        ("@revision", SqlDbType.UniqueIdentifier, revision), ("@project", SqlDbType.Int, project), ("@task", SqlDbType.Int, task),
                        ("@worker", SqlDbType.NVarChar, actor.Name), ("@date", SqlDbType.Date, date),
                        ("@hours", SqlDbType.Decimal, Math.Round(hours, 2)), ("@note", SqlDbType.NVarChar, f["note"].ToString()));
                    return Results.Json(true);
                }

            case ("decide", true):
                {
                    if (!review)
                        return Error(403, "Time review needs resource and project editing permissions.");
                    var f = await c.Request.ReadFormAsync();
                    bool approve = f["decision"] == "approve";
                    if (!long.TryParse(f["id"], out var id) || !(approve || f["decision"] == "reject"))
                        return Results.BadRequest();
                    if (!decimal.TryParse(f["rate"], NumberStyles.Number, CultureInfo.InvariantCulture, out var rate))
                        rate = 0;
                    if (rate < 0 || rate > 1_000_000)
                        return Results.BadRequest();
                    await Exec(db, "dbo.MeridianHoursDecide",
                        ("@id", SqlDbType.BigInt, id), ("@approve", SqlDbType.Bit, approve), ("@rate", SqlDbType.Decimal, Math.Round(rate, 4)), ("@actor", SqlDbType.NVarChar, actor.Name));
                    return Results.Json(true);
                }
        }
        return Results.BadRequest();
    }

    // Project and task keys as the browser builds them; both columns are nvarchar(100).
    static bool Key(string? value, out string key, bool required = false)
    {
        key = value ?? "";
        return key.Length <= 100 && (!required || key.Length > 0);
    }

    // Keeps the extension when shortening to the 160 characters dbo.MeridianDiscussion.FileName holds.
    static string FileName(string raw)
    {
        string name = Path.GetFileName(raw.Replace('\\', '/')).Trim();
        if (name.Length == 0)
            name = "attachment";
        if (name.Length <= 160)
            return name;
        string ext = Path.GetExtension(name);
        if (ext.Length > 20)
            ext = "";
        return name[..(160 - ext.Length)] + ext;
    }

    static async Task Exec(AccountStore db, string procedure, params (string Name, SqlDbType Type, object? Value)[] args)
    {
        using var cmd = new SqlCommand(procedure, db.Db, db.Tx) { CommandType = CommandType.StoredProcedure };
        foreach (var (name, type, value) in args)
        {
            var p = cmd.Parameters.Add(name, type);
            if (type is SqlDbType.NVarChar or SqlDbType.VarBinary)
                p.Size = -1;
            if (type == SqlDbType.Decimal)
                (p.Precision, p.Scale) = name == "@rate" ? ((byte)18, (byte)4) : ((byte)6, (byte)2);
            p.Value = value ?? DBNull.Value;
        }
        await cmd.ExecuteNonQueryAsync();
    }

    // Every result set as a list of rows keyed by column name, which is the JSON shape the browser
    // reads. SQL datetime2 values are UTC, so they are marked as such and serialize with a trailing Z.
    static async Task<List<List<Dictionary<string, object?>>>> ResultSets(AccountStore db, string sql, params object?[] args)
    {
        using var cmd = new SqlCommand(sql, db.Db, db.Tx);
        for (int i = 0; i < args.Length; i++)
            cmd.Parameters.AddWithValue("@p" + i, args[i] ?? DBNull.Value);
        using var reader = await cmd.ExecuteReaderAsync();
        var sets = new List<List<Dictionary<string, object?>>>();
        do
        {
            var rows = new List<Dictionary<string, object?>>();
            while (await reader.ReadAsync())
            {
                var row = new Dictionary<string, object?>(reader.FieldCount);
                for (int i = 0; i < reader.FieldCount; i++)
                    row[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetValue(i) is DateTime t ? DateTime.SpecifyKind(t, DateTimeKind.Utc) : reader.GetValue(i);
                rows.Add(row);
            }
            sets.Add(rows);
        } while (await reader.NextResultAsync());
        return sets;
    }
}
