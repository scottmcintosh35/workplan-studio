using System.Text;
static partial class LocalAccounts
{
    static IResult AdminError(HttpContext c, int status, string message) => Page(c, "Users", "<p class=error role=alert>" + E(message) + "</p><a class=btn href='/admin/users'>Return to users</a>", status);
    static string Stamp(object value) => value is DateTime date ? date.ToString("yyyy-MM-dd HH:mm") : "—";
    static string Badge(string text, string kind) => "<span class='badge " + kind + "'>" + E(text) + "</span>";
    internal static IResult AuditTable(HttpContext c, List<object[]> events)
    {
        var rows = new StringBuilder();
        foreach (var e in events)
        {
            var kind = (string)e[2];
            rows.Append("<tr><td>" + Stamp(e[0]) + "</td><td>" + E(e[1]) + "</td><td>" + Badge(kind, kind == "login-failed" ? "danger" : kind.Contains("created") ? "good" : kind.Contains("permission") ? "info" : "neutral") + "</td><td>" + E(e[3]) + "</td></tr>");
        }
        return Page(c, "Account audit", "<section class=surface><label for='audit-filter'>Search audit log</label><input type=search id='audit-filter'><div class=scroll><table><thead><tr><th>Date/time (UTC)</th><th>User</th><th>Event</th><th>Details</th></tr></thead><tbody id='audit-rows'>" + rows + "</tbody></table></div><p id='audit-empty' " + (events.Count > 0 ? "hidden" : "") + ">No matching events.</p></section>");
    }
    static string Switch(string name, string label, string hint, bool on) => "<label class=switch><input type=checkbox name='" + name + "' " + (on ? "checked" : "") + "><span><b>" + label + "</b><small>" + hint + "</small></span></label>";
    static async Task<IResult> UserView(HttpContext c, AccountStore db, LocalActor actor, string[] roles, string[] keys)
    {
        var accounts = await db.Rows("""
            SELECT Id,Username,FullName,Email,Role,Enabled,MustChange,Revision,LastLoginUtc
            FROM localid.Person ORDER BY Username
            """);
        var selected = accounts.FirstOrDefault(r => r[0].ToString() == c.Request.Query["id"]);
        var defaults = (await db.Rows("SELECT Role,Permission FROM localid.RolePermission")).ToLookup(r => (string)r[1], r => (string)r[0]);
        var prefs = selected == null ? new List<object[]>() : await db.Rows("SELECT Permission,Allowed FROM localid.UserPermission WHERE Person=@p0", selected[0]);
        return RenderUsers(c, actor, roles, keys, accounts, selected, defaults, prefs);
    }
    internal static IResult RenderUsers(HttpContext c, LocalActor actor, string[] roles, string[] keys, List<object[]> accounts, object[]? selected, ILookup<string, string> defaults, List<object[]> prefs)
    {
        bool create = c.Request.Query["new"] == "1";
        if (selected == null && !create)
        {
            var body = new StringBuilder();
            string? notice = c.Request.Query["notice"].ToString() switch
            {
                "saved" => "Account saved.",
                "deleted" => "Account deleted.",
                _ => null
            };
            if (notice != null)
                body.Append("<p class=success role=status>" + notice + "</p>");
            body.Append("<div class='table-tools'><a class='btn primary' href='?new=1'>+ New user</a></div><div class='surface scroll'><table><thead><tr><th>Username</th><th>Full name</th><th>Email</th><th>Role</th><th>Status</th><th>Last login (UTC)</th><th>Actions</th></tr></thead><tbody>");
            foreach (var r in accounts)
            {
                var url = "?id=" + r[0];
                bool active = (bool)r[5];
                string actions = (Guid)r[0] == actor.Id ? "<a href='/account'>My account</a>" : "<a href='" + url + "'>Edit</a> <a href='" + url + "#field-password'>Reset password</a> <a href='" + url + "&amp;state=" + (active ? "disable" : "enable") + "#access-state'>" + (active ? "Disable" : "Enable") + "</a> <a class=danger-link href='" + url + "&amp;delete=1#delete'>Delete</a>";
                body.Append("<tr><th scope=row>" + E(r[1]) + "</th><td>" + E(r[2]) + "</td><td>" + E(r[3]) + "</td><td>" + Badge((string)r[4], (string)r[4] == "Administrator" ? "navy" : "info") + "</td><td>" + Badge(active ? "Enabled" : "Disabled", active ? "good" : "neutral") + "</td><td>" + Stamp(r[8]) + "</td><td class=actions>" + actions + "</td></tr>");
            }
            body.Append("</tbody></table>" + (accounts.Count == 0 ? "<p>No users yet.</p>" : "") + "</div>");
            return Page(c, "Users", body.ToString());
        }
        var row = selected;
        if (row != null && (Guid)row[0] == actor.Id)
            return Page(c, "My account", "<a href='/account'>Open my account</a>");
        string hidden = row == null ? "" : "<input type=hidden name=id value='" + row[0] + "'><input type=hidden name=revision value='" + row[7] + "'>";
        string role = row?[4].ToString() ?? "Viewer";
        var f = new StringBuilder(hidden + "<input type=hidden name=action value='" + (row == null ? "create" : "save") + "'><section class=form-grid>");
        f.Append(row == null ? Field("username", "Username") : "<div><label>Username</label><strong>" + E(row[1]) + "</strong></div>");
        f.Append(Field("full", "Full name", value: row?[2].ToString() ?? "") + Field("email", "Email", "email", row?[3].ToString() ?? ""));
        f.Append("<div><label for=role>Role</label><select id=role name=role>" + string.Concat(roles.Select(r => "<option" + (r == role ? " selected" : "") + ">" + E(r) + "</option>")) + "</select></div>");
        f.Append("<div>" + Field("password", create ? "Temporary password" : "Reset password", "password", "", create) + "<small>" + (create ? "Use 12–128 characters." : "Leave blank to keep the current password.") + "</small></div></section>");
        f.Append("<section class=form-grid id=access-state>" + Switch("enabled", "Enabled", "Allow this account to sign in.", row == null || c.Request.Query["state"] == "enable" || ((bool)row[5] && c.Request.Query["state"] != "disable")) + Switch("force", "Require password change", "Prompt at the next sign-in.", row == null || (bool)row[6]) + "</section>");
        f.Append("<h2>Individual permissions</h2><p>Permissions set here override the user's role.</p><div class=perm-grid>");
        var labels = new Dictionary<string, string> { { "projects.view", "View projects" }, { "projects.create", "Create projects" }, { "projects.edit", "Edit projects" }, { "projects.delete", "Delete projects" }, { "tasks.edit", "Edit all tasks" }, { "tasks.assigned", "Edit assigned tasks" }, { "resources.manage", "Manage resources" }, { "reports.view", "View reports" }, { "planner.access", "Access Planner" }, { "users.manage", "Manage users" } };
        foreach (string group in new[] { "Projects", "Tasks", "Resources", "Reports", "Planner", "Administration" })
        {
            f.Append("<fieldset><legend>" + group + "</legend>");
            foreach (var k in keys.Where(k => k.StartsWith((group == "Administration" ? "users" : group.ToLowerInvariant()) + ".")))
            {
                var v = prefs.FirstOrDefault(r => (string)r[0] == k);
                string mode = v == null ? "inherit" : (bool)v[1] ? "allow" : "deny";
                f.Append("<label class=permission><span>" + E(labels.GetValueOrDefault(k, k)) + "<small>" + E(k) + "</small></span><select name='perm." + E(k) + "'>" + string.Concat(new[] { "inherit", "allow", "deny" }.Select(s => "<option value='" + s + "' " + (s == mode ? "selected" : "") + ">" + char.ToUpper(s[0]) + s[1..] + "</option>")) + "</select></label><small data-grants='" + E(string.Join("|", defaults[k])) + "'>Inherited: " + (defaults[k].Contains(role) ? "Allowed" : "Denied") + "</small>");
            }
            f.Append("</fieldset>");
        }
        f.Append("</div><div class=form-footer><button class=primary>Save</button><a class=btn href='/admin/users'>Cancel</a></div>");
        string bodyForm = "<form method=post class=surface data-enabled='" + (row != null && (bool)row[5] ? "true" : "false") + "'>" + Token(c) + f + "</form>";
        if (row != null)
            bodyForm += "<details id=delete class='surface delete' " + (c.Request.Query["delete"] == "1" ? "open" : "") + "><summary>Delete account</summary><p>Permanently delete " + E(row[1]) + "? This also ends their sessions.</p>" + Form(c, hidden + "<input type=hidden name=action value=delete>", "Confirm deletion") + "</details>";
        return Page(c, create ? "Create account" : "Edit account", bodyForm);
    }
}
