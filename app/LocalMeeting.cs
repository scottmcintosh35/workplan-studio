using System.Data;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;

static partial class LocalAccounts
{
    [GeneratedRegex(@"\A[0-9A-Fa-f]{16}\z")]
    private static partial Regex GroupRevision();

    // Staff meeting: a project group's look-ahead plus "what changed since I last reviewed", stored per
    // reader in dbo.ScheduleMeetingReview (schema/Legend.sql). Groups are not shared between local
    // accounts (see LocalScheduleView.cs), so a reader can only open their own groups.
    static async Task<IResult> Meeting(HttpContext c, AccountStore db, LocalActor actor, bool post)
    {
        if (!actor.Can("projects.view"))
            return Error(403, "View projects permission required.");
        if (post && (c.Request.Headers["X-Meridian"] != "meeting" || !c.Request.HasFormContentType))
            return Results.StatusCode(403);
        var f = post ? (IEnumerable<KeyValuePair<string, Microsoft.Extensions.Primitives.StringValues>>)await c.Request.ReadFormAsync() : c.Request.Query;
        var input = f.ToDictionary(p => p.Key, p => p.Value.ToString());
        string Field(string name) => input.TryGetValue(name, out var v) ? v : "";

        string sid = actor.Id.ToString(), owner = Field("owner"), name = Field("name");
        if (owner != "" && owner != sid)
            return Results.StatusCode(403);
        if (name.Length is 0 or > 80 || !Guid.TryParse(Field("workspace"), out var workspace))
            return Results.BadRequest();

        using var cmd = new SqlCommand("dbo.CountyMeetingReview", db.Db, db.Tx) { CommandType = CommandType.StoredProcedure };
        cmd.Parameters.Add("@reader", SqlDbType.NVarChar, 184).Value = sid;
        cmd.Parameters.Add("@owner", SqlDbType.NVarChar, 184).Value = sid;
        cmd.Parameters.Add("@name", SqlDbType.NVarChar, 80).Value = name;
        cmd.Parameters.Add("@workspace", SqlDbType.UniqueIdentifier).Value = workspace;
        if (post)
        {
            string snapshot = Field("snapshot"), expected = Field("expected"), revision = Field("groupRevision");
            if (snapshot.Length > 4_000_000 || !GroupRevision().IsMatch(revision))
                return Results.BadRequest();
            try
            {
                if (JsonNode.Parse(snapshot) is not JsonArray)
                    return Results.BadRequest();
            }
            catch (JsonException)
            {
                return Results.BadRequest();
            }
            Guid? token = null;
            if (expected != "")
            {
                if (!Guid.TryParse(expected, out var parsed))
                    return Results.BadRequest();
                token = parsed;
            }
            cmd.Parameters.Add("@snapshot", SqlDbType.NVarChar, -1).Value = snapshot;
            cmd.Parameters.Add("@expected", SqlDbType.UniqueIdentifier).Value = (object?)token ?? DBNull.Value;
            cmd.Parameters.Add("@groupRevision", SqlDbType.VarChar, 16).Value = revision;
        }
        using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync())
            return Results.StatusCode(503);
        return Results.Json(new
        {
            members = JsonNode.Parse(r.GetString(0)),
            revision = r.GetString(1),
            previous = r.IsDBNull(2) ? null : JsonNode.Parse(r.GetString(2)),
            reviewed = r.IsDBNull(3) ? (DateTime?)null : DateTime.SpecifyKind(r.GetDateTime(3), DateTimeKind.Utc),
            token = r.IsDBNull(4) ? (Guid?)null : r.GetGuid(4)
        });
    }

    // Comments, web links and files on a Planner card, kept in dbo.BoardEntry (schema/Planner.sql).
    static async Task<IResult> BoardThread(HttpContext c, AccountStore db, LocalActor actor, string op, bool post)
    {
        if (!Guid.TryParse(c.Request.Query["task"], out var task))
            return Results.BadRequest();
        if (op == "download")
        {
            if (post || !long.TryParse(c.Request.Query["id"], out var id))
                return Results.BadRequest();
            var file = await db.Rows("EXEC dbo.BoardThread @task=@p0,@actor=@p1,@kind='download',@id=@p2", task, actor.Name, id);
            if (file.Count == 0 || file[0][1] is not byte[] bytes)
                return Results.NotFound();
            // Always a download, never rendered: uploaded files are untrusted.
            return Results.File(bytes, "application/octet-stream", (string)file[0][0]);
        }
        string kind = "list";
        string? body = null;
        byte[]? contents = null;
        if (post)
        {
            if (c.Request.Headers["X-Meridian"] != "board" || !c.Request.HasFormContentType)
                return Error(403, "Use Planner.");
            if (!CanEdit(actor))
                return Error(403, "Editing permission required to post.");
            var form = await c.Request.ReadFormAsync();
            kind = form["kind"].ToString();
            switch (kind)
            {
                case "comment":
                    body = form["body"].ToString().Trim();
                    if (body.Length is 0 or > 2000)
                        return Error(400, "Enter a comment of up to 2,000 characters.");
                    break;
                case "link":
                    body = form["body"].ToString().Trim();
                    // The link is shown as a clickable href, so only web addresses are accepted.
                    if (body.Length > 2000 || !Uri.TryCreate(body, UriKind.Absolute, out var url) || url.Scheme is not ("http" or "https"))
                        return Error(400, "Enter a web link that starts with http:// or https://.");
                    break;
                case "file":
                    var upload = form.Files["file"];
                    if (upload == null || upload.Length is 0 or > 1_048_576)
                        return Error(400, "Choose a file up to 1 MB.");
                    body = FileName(upload.FileName);
                    using (var buffer = new MemoryStream())
                    {
                        await upload.CopyToAsync(buffer);
                        contents = buffer.ToArray();
                    }
                    break;
                default:
                    return Results.BadRequest();
            }
        }
        using var cmd = new SqlCommand("dbo.BoardThread", db.Db, db.Tx) { CommandType = CommandType.StoredProcedure };
        cmd.Parameters.Add("@task", SqlDbType.UniqueIdentifier).Value = task;
        cmd.Parameters.Add("@actor", SqlDbType.NVarChar, 256).Value = actor.Name;
        cmd.Parameters.Add("@kind", SqlDbType.VarChar, 8).Value = kind;
        cmd.Parameters.Add("@body", SqlDbType.NVarChar, 2000).Value = (object?)body ?? DBNull.Value;
        cmd.Parameters.Add("@bytes", SqlDbType.VarBinary, -1).Value = (object?)contents ?? DBNull.Value;
        var rows = new List<object>();
        using (var r = await cmd.ExecuteReaderAsync())
            while (await r.ReadAsync())
                rows.Add(new
                {
                    id = r.GetInt64(0),
                    author = r.GetString(1),
                    time = DateTime.SpecifyKind(r.GetDateTime(2), DateTimeKind.Utc),
                    kind = r.GetString(3),
                    body = r.GetString(4)
                });
        return Results.Json(rows);
    }
}
