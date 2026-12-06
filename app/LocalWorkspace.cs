using System.Text.Json;
using System.Text.Json.Nodes;

static partial class LocalAccounts
{
    static object ConvertJson(JsonElement e) => e.ValueKind switch
    {
        JsonValueKind.Object => e.EnumerateObject().ToDictionary(p => p.Name, p => ConvertJson(p.Value)),
        JsonValueKind.Array => e.EnumerateArray().Select(ConvertJson).ToArray(),
        JsonValueKind.String => e.GetString()!,
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        JsonValueKind.Null => null!,
        _ => e.Clone()
    };
    static string TaskKey(JsonNode task) => task["key"]?.ToString() ?? "original-" + task["id"];
    static string[] Assignees(JsonNode task) =>
        (task["resource"]?.ToString() ?? "").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);

    static IEnumerable<JsonObject> LinkedCards(JsonNode? project) =>
        (project?["boards"] as JsonArray ?? []).OfType<JsonObject>()
            .SelectMany(board => (board["cards"] as JsonArray ?? []).OfType<JsonObject>())
            .Where(card => card["link"] != null);

    // Apply membership changes from an existing card to the same task it was
    // linked to before the edit. Creating, copying or relinking a card alone
    // must not silently assign people to another task.
    internal static void SyncPlannerAssignments(JsonArray previous, JsonArray updated)
    {
        var names = StringComparer.OrdinalIgnoreCase;
        static HashSet<string> Members(JsonObject card) =>
            card["assignees"]!.AsArray().Select(n => n!.GetValue<string>().Trim())
                .ToHashSet(StringComparer.OrdinalIgnoreCase);

        for (int i = 0; i < previous.Count; i++)
        {
            var oldCards = LinkedCards(previous[i]).Where(c => c["id"] != null)
                .ToDictionary(c => c["id"]!.GetValue<string>());
            if (oldCards.Count == 0)
                continue;
            var tasks = updated[i]!["tasks"]!.AsArray().OfType<JsonObject>().ToLookup(TaskKey);
            foreach (var group in LinkedCards(updated[i]).GroupBy(c => c["link"]!.GetValue<string>()))
            {
                var add = new HashSet<string>(names);
                var remove = new HashSet<string>(names);
                foreach (var card in group)
                {
                    if (!oldCards.TryGetValue(card["id"]!.GetValue<string>(), out var prior) ||
                        prior["link"]!.GetValue<string>() != group.Key)
                        continue;
                    var before = Members(prior);
                    var after = Members(card);
                    add.UnionWith(after.Except(before, names));
                    remove.UnionWith(before.Except(after, names));
                }
                if (add.Count == 0 && remove.Count == 0)
                    continue;
                if (add.Overlaps(remove) || add.Any(name => name.Contains(',')))
                    throw new ArgumentException("Ambiguous linked assignment.");
                var task = tasks[group.Key].SingleOrDefault();
                if (task == null)
                    continue;
                var current = Assignees(task);
                var result = current.Where(name => !remove.Contains(name)).Concat(add).Distinct(names).ToArray();
                if (!result.ToHashSet(names).SetEquals(current))
                    task["resource"] = string.Join(", ", result);
            }
        }
    }
    // Compare persisted assignments with the authorized Scheduler edit. Other saves
    // leave independent Planner assignments alone, including on older linked cards.
    internal static void SyncSchedulerAssignments(JsonArray previous, JsonArray updated)
    {
        var names = StringComparer.OrdinalIgnoreCase;
        for (int i = 0; i < previous.Count; i++)
        {
            if (updated[i]?["boards"] is not JsonArray boards || boards.Count == 0)
                continue;
            var before = ((JsonArray)previous[i]!["tasks"]!).OfType<JsonObject>().ToLookup(TaskKey);
            var after = ((JsonArray)updated[i]!["tasks"]!).OfType<JsonObject>().ToLookup(TaskKey);
            foreach (var board in boards.OfType<JsonObject>())
                foreach (var card in ((JsonArray)board["cards"]!).OfType<JsonObject>())
                {
                    if (card["link"]?.GetValue<string>() is not string key)
                        continue;
                    var oldTask = before[key].FirstOrDefault();
                    var newTask = after[key].FirstOrDefault();
                    if (oldTask == null || newTask == null)
                        continue;
                    var oldNames = Assignees(oldTask);
                    var newNames = Assignees(newTask);
                    if (oldNames.ToHashSet(names).SetEquals(newNames))
                        continue;
                    var removed = oldNames.Except(newNames, names).ToHashSet(names);
                    var keep = ((JsonArray)card["assignees"]!).Select(n => n!.GetValue<string>())
                        .Where(n => !removed.Contains(n.Trim()));
                    var result = keep.Concat(newNames).DistinctBy(n => n.Trim(), names).ToArray();
                    if (result.Length > 100 || result.Any(n => n.Length > 256))
                        throw new ArgumentException("Linked card assignment limit exceeded.");
                    card["assignees"] = new JsonArray(result.Select(n => (JsonNode?)JsonValue.Create(n)).ToArray());
                }
        }
    }
    static async Task<IResult> Workspace(HttpContext c, AccountStore db, LocalActor actor, string path, bool post)
    {
        if (path == "/account-identity.aspx" && !post)
            return Results.Json(new
            {
                account = actor.Name,
                role = actor.Role
            });
        if (!actor.Can("projects.view"))
            return Error(403, "View projects permission required.");
        if (path == "/archive.aspx")
            return await Archive(c, db, actor, post);
        if (path == "/legend.aspx")
        {
            string surface = c.Request.Query["surface"].ToString();
            if (surface is not ("" or "project" or "gantt" or "calendar" or "planner"))
                return Results.BadRequest();
            string sql = "EXEC dbo.CountyLegendPreferences @sid=@p0,@planner=@p1,@calendar=@p2";
            var args = new List<object?> { actor.Id.ToString(), surface == "planner", surface == "calendar" };
            if (post)
            {
                if (c.Request.Headers["X-Meridian"] != "legend")
                    return Results.StatusCode(403);
                var f = await c.Request.ReadFormAsync();
                string key = f["project"].ToString(), action = f["action"].ToString();
                if (string.IsNullOrWhiteSpace(key) || key.Length > 240 || action is not ("hide" or "show" or "import"))
                    return Results.BadRequest();
                sql += ",@project=@p3,@hidden=@p4,@import=@p5";
                args.AddRange([key, action != "show", action == "import"]);
            }
            return Results.Json((await db.Rows(sql, args.ToArray())).Select(r => r[0]));
        }
        string op = c.Request.Query["op"].ToString();
        bool edit = CanEdit(actor);
        if (path == "/county.aspx" && !post)
        {
            var visit = (await db.Rows("EXEC dbo.CountyVisit @p0", actor.Name)).Single();
            return Results.Json(new
            {
                title = Brand(c).Label,
                revision = visit[1],
                online = visit[2],
                role = actor.Role
            });
        }
        if (path == "/planner.aspx")
        {
            if (!actor.Can("planner.access"))
                return Error(403, "Planner access required.");
            if (op == "" || op == "settings")
            {
                if (post && c.Request.Headers["X-Meridian"] != "board")
                    return Error(403, "Use Planner.");
                var users = await db.Rows("SELECT Username,FullName FROM localid.Person WHERE Enabled=1 ORDER BY Username");
                using var cmd = new Microsoft.Data.SqlClient.SqlCommand("dbo.BoardSettings", db.Db, db.Tx) { CommandType = System.Data.CommandType.StoredProcedure };
                cmd.Parameters.AddWithValue("@sid", actor.Id.ToString());
                if (post)
                {
                    var f = await c.Request.ReadFormAsync();
                    if (!bool.TryParse(f["assignment"], out var assign) || !bool.TryParse(f["due"], out var duePref))
                        return Results.BadRequest();
                    cmd.Parameters.AddWithValue("@assignment", assign);
                    cmd.Parameters.AddWithValue("@due", duePref);
                }
                using var r = await cmd.ExecuteReaderAsync();
                bool a = true, d = true;
                if (await r.NextResultAsync() && await r.ReadAsync())
                {
                    a = r.GetBoolean(0);
                    d = r.GetBoolean(1);
                }
                return Results.Json(new
                {
                    users = users.Select(x => x[0]),
                    people = users.Select(x => new { account = x[0], label = x[1] }),
                    assignment = a,
                    due = d,
                    role = edit ? actor.Role : "Reader"
                });
            }
            if (op is "thread" or "download")
                return await BoardThread(c, db, actor, op, post);
            if (op != "plans")
                return Error(501, "This Planner operation has not been ported.");
        }
        else if (path != "/data.aspx" && !(path == "/county.aspx" && post && op == "delete"))
            return Error(501, "This operation has not been ported.");
        var row = (await db.Rows("EXEC dbo.ReadWorkspace")).Single();
        var revision = (Guid)row[0];
        var old = (JsonArray)JsonNode.Parse((string)row[1])!;
        if (!post)
        {
            WorkspaceAccess.Project(old, actor);
            return Results.Json(new
            {
                user = actor.Name,
                revision,
                edit,
                projects = old
            });
        }
        if (path == "/county.aspx" ? !actor.Can("projects.delete") : !edit)
            return Results.StatusCode(403);
        if (!Guid.TryParse(c.Request.Headers["X-Revision"], out var expected) || revision != expected)
            return Results.StatusCode(409);
        if (path == "/county.aspx")
        {
            if (!actor.Can("projects.delete") || c.Request.Headers["X-Meridian"] != "county")
                return Results.StatusCode(403);
            var f = await c.Request.ReadFormAsync();
            if (!int.TryParse(f["number"], out int n) || n < 1 || n > old.Count)
                return Results.BadRequest();
            var target = (JsonObject)old[n - 1]!;
            var key = target["key"]?.ToString() ?? "original-" + (n - 1);
            if (key != f["key"] || target["name"]?.ToString() != f["name"])
                return Results.Conflict();
            for (int i = 0; i < old.Count; i++)
            {
                var p = (JsonObject)old[i]!;
                p["key"] ??= "original-" + i;
                if (i == n - 1)
                    continue;
                if (int.TryParse(p["master"]?.ToString(), out int master))
                {
                    if (master == n - 1)
                        return Error(409, "Move child projects first.");
                    if (master >= n)
                        p["master"] = master - 1;
                }
                foreach (var task in p["tasks"] as JsonArray ?? [])
                {
                    var t = task!.AsObject();
                    if (string.IsNullOrWhiteSpace(t["external"]?.ToString()))
                        continue;
                    var links = new List<string>();
                    foreach (var link in t["external"]!.ToString().Split(','))
                    {
                        if (string.IsNullOrWhiteSpace(link))
                            continue;
                        var parts = link.Trim().Split('#');
                        if (parts.Length != 2 || !int.TryParse(parts[0], out var project) || project == n)
                            return Error(409, "Resolve incoming project links first.");
                        links.Add((project > n ? project - 1 : project) + "#" + parts[1]);
                    }
                    t["external"] = string.Join(", ", links);
                }
            }
            old.RemoveAt(n - 1);
            return Equals(await db.One("EXEC dbo.CountyDelete @p0,@p1,@p2,@p3,@p4", revision, n, key, old.ToJsonString(), actor.Name), 1) ? Results.Json(true) : Results.Conflict();
        }
        if (!edit || c.Request.Headers["X-Meridian"] != "save")
            return Results.StatusCode(403);
        if (c.Request.Headers["X-Client-Version"] != "county-boards-1")
            return Results.StatusCode(428);
        if (c.Request.ContentLength > MaxBody)
            return Results.StatusCode(413);
        try
        {
            string body = await new StreamReader(c.Request.Body).ReadToEndAsync();
            if (body.Length > 4000000)
                return Results.BadRequest();
            if (JsonNode.Parse(body) is not JsonArray next)
                return Results.BadRequest();
            using var document = JsonDocument.Parse(body);
            BoardSchema.Validate((object[])ConvertJson(document.RootElement));
            if (!WorkspaceAccess.RestorePrivate(old, next, actor) || !WorkspaceAccess.MayWrite(actor, old, next))
                return Error(403, "The change exceeds your task or project permissions.");
            if (actor.Can("planner.access"))
            {
                if (path == "/planner.aspx" && actor.Can("tasks.edit"))
                    SyncPlannerAssignments(old, next);
                SyncSchedulerAssignments(old, next);
            }
            return Equals(await db.One("EXEC dbo.CountySave @p0,@p1,@p2", revision, next.ToJsonString(), actor.Name), 1) ? Results.Json(true) : Results.Conflict();
        }
        catch (Exception ex) when (ex is JsonException or ArgumentException or InvalidOperationException or KeyNotFoundException or InvalidCastException or NullReferenceException)
        {
            // Malformed client data surfaces as these exceptions and is answered with 400. Null and
            // cast failures can also mean a server bug, so log them to keep such bugs visible.
            if (ex is not (JsonException or ArgumentException))
                c.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("Workspace").LogWarning(ex, "Workspace save from {User} rejected as invalid data.", actor.Name);
            return Error(400, "Invalid project or task data.");
        }
    }
}
