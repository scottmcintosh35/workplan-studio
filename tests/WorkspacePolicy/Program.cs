using System.Text.Json.Nodes;
if (AccountName.Normalize(@"TEAM\example", "team") != "example" ||
    AccountName.Normalize(@"TEAM\example", null) != "" ||
    AccountName.Normalize(@"Other\example", "team") != "" ||
    AccountName.Normalize(@"team\one\two", "team") != "" ||
    AccountName.Normalize("example", null) != "example")
    throw new Exception("Account namespace policy");
Console.WriteLine("Passed configurable account namespace");
var original = JsonNode.Parse("""[{"key":"p","name":"Project","budget":100,"tasks":[{"id":1,"resource":"alex","progress":0},{"id":2,"resource":"sam","progress":0}],"boards":[{"id":"plan","cards":[{"id":"a","assignees":["alex"],"progress":"Not started"},{"id":"b","assignees":["sam"],"progress":"Not started"}]}]}]""")!.AsArray();
var contributor = new LocalActor(Guid.NewGuid(), "alex", "Contributor", false, ["projects.view", "tasks.assigned", "planner.access"]);
var viewer = contributor with { Role = "Viewer", Grants = ["projects.view", "planner.access"] };
void Check(string name, LocalActor actor, Action<JsonArray> edit, bool allow)
{
    var draft = original.DeepClone().AsArray();
    edit(draft);
    if (WorkspaceAccess.MayWrite(actor, original, draft) != allow)
        throw new Exception(name);
    Console.WriteLine("Passed " + name);
}
Check("assigned task", contributor, p => p[0]["tasks"][0]["progress"] = 70, true);
Check("other task", contributor, p => p[0]["tasks"][1]["progress"] = 70, false);
Check("assign self then edit", contributor, p => { p[0]["tasks"][1]["resource"] = "alex"; p[0]["tasks"][1]["progress"] = 70; }, false);
Check("editor cannot alter project budget", contributor, p => p[0]["budget"] = 1, false);
Check("Viewer denied", viewer, p => p[0]["tasks"][0]["progress"] = 70, false);
Check("assigned Planner card", contributor, p => p[0]["boards"][0]["cards"][0]["progress"] = "Completed", true);
Check("other Planner card", contributor, p => p[0]["boards"][0]["cards"][1]["progress"] = "Completed", false);
Check("resource permission", contributor, p => p[0]["roster"] = new JsonArray(), false);
// Tasks and cards are compared by position. These cases pin down that a reorder or an identity
// change is refused, so an edit can never be checked against a different task than it touches.
void Swap(JsonArray a) { var first = a[0]!.DeepClone(); a[0] = a[1]!.DeepClone(); a[1] = first; }
Check("contributor cannot reorder tasks", contributor, p => Swap(p[0]["tasks"].AsArray()), false);
Check("contributor cannot reorder then edit own task", contributor, p => { Swap(p[0]["tasks"].AsArray()); p[0]["tasks"][1]["progress"] = 70; }, false);
Check("contributor cannot change a task id", contributor, p => p[0]["tasks"][0]["id"] = 2, false);
Check("contributor cannot change a task key", contributor, p => p[0]["tasks"][0]["key"] = "other", false);
Check("contributor cannot add a task", contributor, p => p[0]["tasks"].AsArray().Add(JsonNode.Parse("""{"id":3,"resource":"alex"}""")), false);
Check("contributor cannot remove a task", contributor, p => p[0]["tasks"].AsArray().RemoveAt(1), false);
Check("contributor cannot reorder cards", contributor, p => Swap(p[0]["boards"][0]["cards"].AsArray()), false);
Check("contributor cannot change a card id", contributor, p => p[0]["boards"][0]["cards"][0]["id"] = "b", false);
Check("contributor cannot reassign own card", contributor, p => p[0]["boards"][0]["cards"][0]["assignees"] = new JsonArray("sam"), false);
Check("contributor cannot remove a project", contributor, p => p.RemoveAt(0), false);
var editor = contributor with { Role = "Project Manager", Grants = ["projects.view", "projects.edit", "tasks.edit", "planner.access"] };
Check("task editor may reorder tasks", editor, p => Swap(p[0]["tasks"].AsArray()), true);
Check("task editor may reorder cards", editor, p => Swap(p[0]["boards"][0]["cards"].AsArray()), true);
// Malformed entries must never be accepted; the endpoint maps the exception to 400.
try
{
    var bad = original.DeepClone().AsArray();
    bad[0]["tasks"][0] = 42;
    if (WorkspaceAccess.MayWrite(contributor, original, bad))
        throw new Exception("Malformed task accepted");
}
catch (InvalidCastException) { }
Console.WriteLine("Passed malformed task rejection");
var restricted = viewer with { Grants = ["projects.view"] };
var projected = original.DeepClone().AsArray();
WorkspaceAccess.Project(projected, restricted);
if (projected[0]["boards"] != null || !WorkspaceAccess.RestorePrivate(original, projected, restricted) || !JsonNode.DeepEquals(original, projected)) throw new Exception("Private boards lost");
if (WorkspaceAccess.RestorePrivate(original, projected, restricted)) throw new Exception("Private boards accepted in client submission");
Console.WriteLine("Passed protected field projection and preservation");

var source = JsonNode.Parse("""[{"key":"p","tasks":[{"id":1,"resource":"first, former"}],"boards":[{"cards":[{"link":"original-1","assignees":["FIRST","former","boardOnly"]},{"link":null,"assignees":["former"]}]},{"cards":[{"link":"original-1","assignees":[]}]}]}]""")!.AsArray();
var assigned = source.DeepClone().AsArray();
assigned[0]!["tasks"]![0]!["resource"] = "first, second, SECOND";
LocalAccounts.SyncSchedulerAssignments(source, assigned);
var boards = assigned[0]!["boards"]!;
if (boards[0]!["cards"]![0]!["assignees"]!.ToJsonString() != """["FIRST","boardOnly","second"]""" ||
   boards[0]!["cards"]![1]!["assignees"]!.ToJsonString() != """["former"]""" ||
   boards[1]!["cards"]![0]!["assignees"]!.ToJsonString() != """["first","second"]""")
    throw new Exception("Linked assignment propagation");
var unrelated = source.DeepClone().AsArray();
unrelated[0]!["tasks"]![0]!["progress"] = 25;
LocalAccounts.SyncSchedulerAssignments(source, unrelated);
if (!JsonNode.DeepEquals(source[0]!["boards"], unrelated[0]!["boards"])) throw new Exception("Unrelated progress changed assignments");
Console.WriteLine("Passed linked assignment additions, removals, multiple plans, legacy links, case duplicates, board-only assignees and unrelated edits.");
var linked = JsonNode.Parse("""[{"key":"p","tasks":[{"id":1,"resource":"retain, former"}],"boards":[{"cards":[{"id":"a","link":"original-1","assignees":["former","cardOnly"]}]},{"cards":[{"id":"b","link":"original-1","assignees":["former"]}]}]}]""")!.AsArray();
var editCard = linked.DeepClone().AsArray();
editCard[0]!["boards"]![0]!["cards"]![0]!["assignees"] = JsonNode.Parse("""["cardOnly","newUser","NEWUSER"]""");
LocalAccounts.SyncPlannerAssignments(linked, editCard);
LocalAccounts.SyncSchedulerAssignments(linked, editCard);
if (editCard[0]!["tasks"]![0]!["resource"]!.ToString() != "retain, newUser" ||
   editCard[0]!["boards"]![1]!["cards"]![0]!["assignees"]!.ToJsonString() != """["retain","newUser"]""")
    throw new Exception("Planner assignment delta or sibling propagation failed");
var detached = linked.DeepClone().AsArray();
detached[0]!["boards"]![0]!["cards"]![0]!["link"] = null;
LocalAccounts.SyncPlannerAssignments(linked, detached);
if (!JsonNode.DeepEquals(linked[0]!["tasks"], detached[0]!["tasks"])) throw new Exception("Unlink changed resources");
Console.WriteLine("Passed Planner-to-Scheduler assignment additions, removals, case folding, independent assignments, sibling propagation and unlink.");
var signingKey = System.Security.Cryptography.RandomNumberGenerator.GetBytes(32);
var originalArchive = JsonNode.Parse("""{"version":1,"source":1,"references":{"1":"test"},"project":{"name":"Test","tasks":[{"id":1,"name":"Pack sample kit"}]}}""")!.AsObject();
var archiveBytes = LocalAccounts.SignArchive(originalArchive, signingKey);
if (!JsonNode.DeepEquals(originalArchive, LocalAccounts.OpenArchive(archiveBytes, signingKey))) throw new Exception("Archive round trip");
archiveBytes[^1] ^= 1;
if (LocalAccounts.OpenArchive(archiveBytes, signingKey) != null) throw new Exception("Modified archive accepted");
Console.WriteLine("Passed signed archive round trip and modified-file rejection");
await AccountRenderChecks.Run();
void CheckSchedule(int expected, params (string Key, string Value)[] fields)
{
    using var command = new Microsoft.Data.SqlClient.SqlCommand();
    var form = new FormCollection(fields.ToDictionary(x => x.Key, x => (Microsoft.Extensions.Primitives.StringValues)x.Value));
    int actual = LocalAccounts.BindScheduleForm(command, form);
    if (actual != expected || command.Parameters.Contains("@sid"))
        throw new Exception("Schedule validation failed: " + actual);
    if (expected == 200 && fields.Any(f => f.Key == "import") && !Equals(command.Parameters["@import"].Value, true))
        throw new Exception("Missing legacy import flag");
}
CheckSchedule(200, ("gantt", "custom"), ("ganttProjects", "[\"p\"]"), ("sid", "other-account"));
CheckSchedule(200, ("calendar", "selected"), ("projects", "[]"), ("import", "1"));
CheckSchedule(200, ("planner", "plan"));
CheckSchedule(200, ("gantt", "custom"), ("ganttProjects", "[\"p\"]"), ("groupName", "Meeting"));
CheckSchedule(200, ("groupAction", "delete"), ("oldName", "Meeting"), ("expected", "000000000000002A"));
CheckSchedule(400, ("groupAction", "delete"), ("oldName", "Meeting"), ("expected", "broken"));
CheckSchedule(400, ("gantt", "custom"), ("ganttProjects", "{}"));
CheckSchedule(400, ("calendar", "invalid"));
Console.WriteLine("Passed schedule scopes, selected projects, legacy import, groups, account isolation and invalid inputs.");
