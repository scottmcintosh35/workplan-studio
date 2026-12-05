#nullable disable
// Linux copy of App_Code/BoardSchema.cs from the Windows compatibility host.
using System;
using System.Collections.Generic;
using System.Globalization;

// Validate the nested Planner collections at the same write boundary as the project workspace.
public static class BoardSchema
{

    static Dictionary<string, object> Obj(object o)
    {
        var d = o as Dictionary<string, object>;
        if (d == null)
            throw new ArgumentException();
        return d;
    }
    static object[] List(Dictionary<string, object> d, string k, int max)
    {
        object v;
        if (!d.TryGetValue(k, out v) || !(v is object[]) || ((object[])v).Length > max)
            throw new ArgumentException(k);
        return (object[])v;
    }
    static string Text(Dictionary<string, object> d, string k, int max, bool blank = false)
    {
        object o;
        if (!d.TryGetValue(k, out o) || !(o is string))
            throw new ArgumentException(k);
        string s = (string)o;
        if (s.Length > max || (!blank && s.Trim() == ""))
            throw new ArgumentException(k);
        return s;
    }
    static string Key(Dictionary<string, object> d, HashSet<string> ids)
    {
        string id = Text(d, "id", 36);
        Guid g;
        if (!Guid.TryParseExact(id, "D", out g) || !ids.Add(id))
            throw new ArgumentException("Duplicate or invalid ID");
        return id;
    }
    static void Choice(string value, params string[] allowed)
    {
        if (Array.IndexOf(allowed, value) < 0)
            throw new ArgumentException("Invalid option");
    }
    static string DateValue(Dictionary<string, object> d, string k)
    {
        string v = Text(d, k, 10, true);
        DateTime t;
        if (v != "" && !DateTime.TryParseExact(v, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out t))
            throw new ArgumentException(k);
        return v;
    }
    public static void Validate(object[] projects)
    {
        var ids = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var raw in projects)
        {
            var p = Obj(raw);
            if (!p.ContainsKey("boards"))
                continue;
            foreach (var item in List(p, "boards", 300))
            {
                var b = Obj(item);
                Key(b, ids);
                Text(b, "name", 120);
                var buckets = new HashSet<string>();
                foreach (var val in List(b, "buckets", 100))
                {
                    var bucket = Obj(val);
                    buckets.Add(Key(bucket, ids));
                    Text(bucket, "name", 100);
                }
                if (buckets.Count == 0)
                    throw new ArgumentException("Empty bucket list");
                var labels = new HashSet<string>();
                foreach (var val in List(b, "labels", 25))
                {
                    var l = Obj(val);
                    labels.Add(Key(l, ids));
                    Text(l, "name", 60);
                }
                var linked = new HashSet<string>();
                foreach (var val in List(b, "cards", 5000))
                {
                    var t = Obj(val);
                    Key(t, ids);
                    Text(t, "title", 200);
                    Text(t, "notes", 8000, true);
                    if (!buckets.Contains(Text(t, "bucket", 36)))
                        throw new ArgumentException("Unknown bucket");
                    Choice(Text(t, "progress", 20), "Not started", "In progress", "Completed");
                    Choice(Text(t, "priority", 20), "Urgent", "Important", "Medium", "Low");
                    Choice(Text(t, "recurrence", 16, true), "", "Daily", "Weekly", "Monthly");
                    string start = DateValue(t, "start"), due = DateValue(t, "due");
                    if (start != "" && due != "" && String.CompareOrdinal(start, due) > 0)
                        throw new ArgumentException("Due before start");
                    foreach (var label in List(t, "labels", 25))
                        if (!(label is string) || !labels.Contains((string)label))
                            throw new ArgumentException("Unknown label");
                    foreach (var assignee in List(t, "assignees", 100))
                        if (!(assignee is string) || ((string)assignee).Length > 256 || ((string)assignee).Trim() == "")
                            throw new ArgumentException("Invalid assignee");
                    foreach (var entry in List(t, "checklist", 200))
                    {
                        var check = Obj(entry);
                        Key(check, ids);
                        Text(check, "title", 200);
                        if (!(check["done"] is bool))
                            throw new ArgumentException("Invalid check");
                    }
                    if (t.ContainsKey("link") && t["link"] != null && !linked.Add(Text(t, "link", 100)))
                        throw new ArgumentException("Duplicate task link");
                }
            }
        }
    }
}
