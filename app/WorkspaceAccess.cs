using System.Text.Json.Nodes;

static class WorkspaceAccess
{
    static IEnumerable<string> Changed(JsonObject a, JsonObject b) => a.Select(x => x.Key).Union(b.Select(x => x.Key)).Where(k => a.ContainsKey(k) != b.ContainsKey(k) || !JsonNode.DeepEquals(a[k], b[k]));
    static string S(JsonNode? n) => n?.ToString() ?? "";
    static bool Mine(string value, LocalActor u) => value.Trim().Equals(u.Name, StringComparison.OrdinalIgnoreCase);
    public static bool MayWrite(LocalActor u, JsonArray old, JsonArray next)
    {
        if (!u.Can("projects.view") || old.Count > next.Count)
            return false;
        for (int i = 0; i < next.Count; i++)
        {
            if (next[i] is not JsonObject p || p["tasks"] is not JsonArray tasks)
                return false;
            bool fresh = i >= old.Count;
            if (fresh && !u.Can("projects.create"))
                return false;
            var a = fresh ? new JsonObject() : (JsonObject)old[i]!;
            if (!fresh && S(p["key"]) != (S(a["key"]) == "" ? "original-" + i : S(a["key"])))
                return false;
            foreach (var k in Changed(a, p))
            {
                if (k == "key")
                    continue;
                if (k == "tasks")
                {
                    if (!TaskChanges(u, a["tasks"] as JsonArray ?? [], tasks))
                        return false;
                }
                else if (k == "boards")
                {
                    if (!u.Can("planner.access") || !BoardChanges(u, a["boards"] as JsonArray ?? [], p["boards"] as JsonArray ?? []))
                        return false;
                }
                else if (k == "boardTemplates")
                {
                    if (!u.Can("planner.access") || !u.Can("tasks.edit"))
                        return false;
                }
                else if (k == "roster")
                {
                    if (!u.Can("resources.manage"))
                        return false;
                }
                else if (k == "designedReports")
                {
                    if (!u.Can("reports.view") || !u.Can("projects.edit"))
                        return false;
                }
                else if (k == "lastTaskID")
                {
                    if (!u.Can("tasks.edit"))
                        return false;
                }
                else if (!fresh && !u.Can("projects.edit"))
                    return false;
            }
        }
        return true;
    }
    static bool TaskChanges(LocalActor u, JsonArray old, JsonArray next)
    {
        if (u.Can("tasks.edit"))
            return true;
        if (old.Count != next.Count)
            return false;
        for (int j = 0; j < next.Count; j++)
        {
            var a = (JsonObject)old[j]!;
            var b = (JsonObject)next[j]!;
            foreach (var key in Changed(a, b))
            {
                if (key == "key" && a["key"] == null && S(b["key"]) == "original-" + S(a["id"]))
                    continue;
                if (!u.Can("tasks.assigned") || !S(a["resource"]).Split(',').Any(x => Mine(x, u)))
                    return false;
                if (key is not ("name" or "notes" or "progress" or "physical" or "actualStart" or "actualFinish" or "actualHours" or "start" or "days"))
                    return false;
            }
        }
        return true;
    }
    static bool BoardChanges(LocalActor u, JsonArray old, JsonArray next)
    {
        if (u.Can("tasks.edit"))
            return true;
        if (old.Count != next.Count)
            return false;
        for (int i = 0; i < old.Count; i++)
        {
            var a = (JsonObject)old[i]!;
            var b = (JsonObject)next[i]!;
            if (Changed(a, b).Any(k => k != "cards"))
                return false;
            var ac = (JsonArray)a["cards"]!;
            var bc = (JsonArray)b["cards"]!;
            if (ac.Count != bc.Count)
                return false;
            for (int j = 0; j < ac.Count; j++)
            {
                var prev = (JsonObject)ac[j]!;
                var item = (JsonObject)bc[j]!;
                foreach (var key in Changed(prev, item))
                {
                    if (!u.Can("tasks.assigned") || prev["assignees"] is not JsonArray names || !names.Any(x => Mine(S(x), u)))
                        return false;
                    if (key is not ("title" or "notes" or "progress" or "priority" or "start" or "due" or "checklist" or "labels"))
                        return false;
                }
            }
        }
        return true;
    }
    public static void Project(JsonArray items, LocalActor actor)
    {
        foreach (var node in items)
        {
            var p = node!.AsObject();
            if (!actor.Can("planner.access"))
            {
                p.Remove("boards");
                p.Remove("boardTemplates");
            }
            if (!actor.Can("reports.view"))
                p.Remove("designedReports");
        }
    }
    public static bool RestorePrivate(JsonArray old, JsonArray submitted, LocalActor actor)
    {
        foreach (string key in new[] { "boards", "boardTemplates", "designedReports" })
        {
            if (actor.Can(key == "designedReports" ? "reports.view" : "planner.access"))
                continue;
            for (int i = 0; i < submitted.Count; i++)
            {
                var p = (JsonObject)submitted[i]!;
                if (p.ContainsKey(key))
                    return false;
                if (i < old.Count && ((JsonObject)old[i]!).TryGetPropertyValue(key, out var saved))
                    p[key] = saved?.DeepClone();
            }
        }
        return true;
    }
}
