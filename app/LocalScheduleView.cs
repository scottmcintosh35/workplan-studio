using System.Data;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Data.SqlClient;

static partial class LocalAccounts
{
    static readonly string[] ScheduleLists = ["projects", "ganttProjects", "calendarProjects", "plannerProjects"];

    // Field names come from the existing browser contract. Account identity always comes from the session.
    internal static int BindScheduleForm(SqlCommand cmd, IFormCollection form)
    {
        string? Field(string name) => form.TryGetValue(name, out var values) ? values.ToString() : null;
        string? gantt = Field("gantt"), calendar = Field("calendar"), planner = Field("planner");
        if (gantt is not (null or "all" or "selected" or "custom") ||
           calendar is not (null or "all" or "selected" or "custom") ||
           planner is not (null or "plan" or "all" or "custom"))
            return 400;
        var lists = new Dictionary<string, string[]>();
        try
        {
            foreach (var key in ScheduleLists)
            {
                if (Field(key) is not string raw)
                    continue;
                if (raw.Length > 1_000_000)
                    return 400;
                var items = JsonSerializer.Deserialize<string[]>(raw);
                if (items == null || items.Any(x => string.IsNullOrWhiteSpace(x) || x.Length > 240))
                    return 400;
                lists[key] = items;
                cmd.Parameters.Add("@" + key, SqlDbType.NVarChar, -1).Value = JsonSerializer.Serialize(items);
            }
            if (Field("sharedWith") is string shares)
            {
                if (Field("groupAction") != "edit" || shares.Length > 100000)
                    return 400;
                var recipients = JsonSerializer.Deserialize<string[]>(shares);
                if (recipients == null)
                    return 400;
                // The installed sharing directory resolves Windows SIDs, not local accounts.
                if (recipients.Length > 0)
                    return 422;
                cmd.Parameters.Add("@sharedWith", SqlDbType.NVarChar, -1).Value = "[]";
            }
        }
        catch (JsonException) { return 400; }
        string? action = Field("groupAction"), name = Field("groupName")?.Trim();
        if (action != null)
        {
            string? old = Field("oldName"), expected = Field("expected");
            if (action is not ("edit" or "delete") || string.IsNullOrWhiteSpace(old) || old.Length > 80 ||
               expected == null || !Regex.IsMatch(expected, @"\A[0-9A-Fa-f]{16}\z") || (action == "edit" && name == null))
                return 400;
            cmd.Parameters.Add("@oldName", SqlDbType.NVarChar, 80).Value = old;
            cmd.Parameters.Add("@expected", SqlDbType.VarChar, 16).Value = expected;
            cmd.Parameters.Add("@remove", SqlDbType.Bit).Value = action == "delete";
        }
        if (action != "delete" && gantt == null && calendar == null && planner == null && lists.Count == 0)
            return 400;
        if (name != null)
        {
            var key = gantt == "custom" ? "ganttProjects" : calendar == "custom" ? "calendarProjects" : planner == "custom" ? "plannerProjects" : "";
            if (name.Length is 0 or > 80 || !lists.TryGetValue(key, out var members) || members.Length == 0)
                return 400;
            cmd.Parameters.Add("@groupName", SqlDbType.NVarChar, 80).Value = name;
        }
        foreach (var k in new[] { "gantt", "calendar", "planner" })
            if (Field(k) is string value)
                cmd.Parameters.Add("@" + k, SqlDbType.VarChar, 8).Value = value;
        cmd.Parameters.Add("@import", SqlDbType.Bit).Value = Field("import") == "1";
        return 200;
    }

    static async Task<IResult> ScheduleView(HttpContext c, AccountStore db, LocalActor actor, bool post)
    {
        var sid = actor.Id.ToString();
        using var cmd = new SqlCommand("dbo.CountyScheduleView", db.Db, db.Tx) { CommandType = CommandType.StoredProcedure };
        cmd.Parameters.Add("@sid", SqlDbType.NVarChar, 184).Value = sid;
        if (post)
        {
            if (c.Request.Headers["X-Meridian"] != "schedule")
                return Results.StatusCode(403);
            if (!c.Request.HasFormContentType)
                return Results.BadRequest();
            int status = BindScheduleForm(cmd, await c.Request.ReadFormAsync());
            if (status != 200)
                return Results.StatusCode(status);
        }
        var prefs = new Dictionary<string, object?>();
        using (var r = await cmd.ExecuteReaderAsync())
        {
            if (await r.ReadAsync())
            {
                string[] keys = ["gantt", "calendar", "projects", "planner", "plannerProjects", "ganttProjects", "calendarProjects"];
                for (int i = 0; i < keys.Length; i++)
                {
                    if (i is 0 or 1 or 3)
                        prefs[keys[i]] = r.IsDBNull(i) ? null : r.GetString(i);
                    else
                        prefs[keys[i]] = r.IsDBNull(i) ? Array.Empty<string>() : JsonSerializer.Deserialize<string[]>(r.GetString(i));
                }
            }
        }
        var groups = await db.Rows("EXEC dbo.CountyScheduleGroups @p0", sid);
        prefs["groups"] = groups.Select(r => new { name = r[0], projects = JsonSerializer.Deserialize<string[]>((string)r[1]), revision = r[2], sharedWith = JsonSerializer.Deserialize<string[]>((string)r[3]) });
        prefs["sharedGroups"] = Array.Empty<object>();
        prefs["groupUsers"] = Array.Empty<object>();
        return Results.Json(prefs);
    }
}
