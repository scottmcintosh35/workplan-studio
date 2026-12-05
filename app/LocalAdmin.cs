static partial class LocalAccounts
{
    static async Task<HashSet<string>> Grants(AccountStore db, string role, Guid? id = null)
    {
        var g = (await db.Rows("SELECT Permission FROM localid.RolePermission WHERE Role=@p0", role)).Select(r => (string)r[0]).ToHashSet();
        if (id != null && role != "Administrator")
            foreach (var r in await db.Rows("SELECT Permission,Allowed FROM localid.UserPermission WHERE Person=@p0", id))
            {
                if ((bool)r[1])
                    g.Add((string)r[0]);
                else
                    g.Remove((string)r[0]);
            }
        return g;
    }
    static async Task<IResult> Admin(HttpContext c, AccountStore db, LocalActor actor, string path, bool post)
    {
        if (path == "/admin/audit" && !post)
        {
            var events = await db.Rows("SELECT TOP(300) AtUtc,Actor,Event,Detail FROM localid.Audit ORDER BY Id DESC");
            return AuditTable(c, events);
        }
        if (path != "/admin/users")
            return Results.NotFound();
        var roles = (await db.Rows("SELECT Name FROM localid.Role ORDER BY Name")).Select(x => (string)x[0]).ToArray();
        var keys = (await db.Rows("SELECT Name FROM localid.Permission ORDER BY Name")).Select(x => (string)x[0]).ToArray();
        if (post)
        {
            await c.RequestServices.GetRequiredService<Microsoft.AspNetCore.Antiforgery.IAntiforgery>().ValidateRequestAsync(c);
            var f = await c.Request.ReadFormAsync();
            string action = f["action"].ToString(), role = f["role"].ToString(), pw = f["password"].ToString();
            bool create = action == "create", delete = action == "delete", enabled = f["enabled"] == "on";
            if (!create && !delete && action != "save")
                return AdminError(c, 400, "Unknown account operation.");
            Guid id = Guid.NewGuid();
            if (!create && !Guid.TryParse(f["id"], out id))
                return AdminError(c, 400, "Missing account.");
            if (id == actor.Id)
                return AdminError(c, 403, "Use Change my password for your own account.");
            var prior = await db.Rows("SELECT Username,Role,Enabled,Revision FROM localid.Person WHERE Id=@p0", id);
            string name = create ? f["username"].ToString().Trim() : prior.Count > 0 ? (string)prior[0][0] : "";
            if (!create && (prior.Count == 0 || !Guid.TryParse(f["revision"], out var rev) || rev != (Guid)prior[0][3]))
                return AdminError(c, 409, "Account changed. Reload before saving.");
            if (!create && (string)prior[0][1] == "Administrator" && (bool)prior[0][2] && (delete || !enabled || role != "Administrator") &&
                (int)(await db.One("SELECT COUNT(*) FROM localid.Person WHERE Role='Administrator' AND Enabled=1"))! <= 1)
                return AdminError(c, 409, "Keep at least one enabled administrator.");
            if (prior.Count > 0 && actor.Role != "Administrator")
            {
                var before = await Grants(db, (string)prior[0][1], id);
                if (before.Contains("users.manage") || !before.IsSubsetOf(actor.Grants))
                    return AdminError(c, 403, "This account exceeds your delegated authority.");
            }
            if (delete)
            {
                await db.Run("DELETE localid.Person WHERE Id=@p0", id);
                await db.Audit(actor.Name, "user-deleted", name);
                return Results.Redirect("/admin/users?notice=deleted");
            }
            string full = f["full"].ToString().Trim(), email = f["email"].ToString().Trim();
            if (!Profile(name, full, email) || !roles.Contains(role) || ((create || pw != "") && !LocalPassword.Valid(pw)))
                return AdminError(c, 400, "Check account details, role and password length (12–128).");
            var grants = await Grants(db, role);
            var overrides = new Dictionary<string, bool>();
            foreach (var k in keys)
            {
                string v = f["perm." + k].ToString();
                if (v == "" || v == "inherit" || role == "Administrator")
                    continue;
                if (v != "allow" && v != "deny")
                    return AdminError(c, 400, "Invalid permission.");
                overrides[k] = v == "allow";
                if (v == "allow")
                    grants.Add(k);
                else
                    grants.Remove(k);
            }
            if (actor.Role != "Administrator" && (role == "Administrator" || grants.Contains("users.manage") || !grants.IsSubsetOf(actor.Grants)))
                return AdminError(c, 403, "These permissions exceed your delegated authority.");
            if (create)
                await db.Run("INSERT localid.Person(Id,Username,FullName,Email,Hash,Role,Enabled,MustChange) VALUES(@p0,@p1,@p2,@p3,@p4,@p5,@p6,@p7)", id, name, full, email, LocalPassword.Hash(pw), role, enabled, f["force"] == "on");
            else
            {
                await db.Run("UPDATE localid.Person SET FullName=@p1,Email=@p2,Role=@p3,Enabled=@p4,MustChange=@p5,Revision=NEWID() WHERE Id=@p0; DELETE localid.Session WHERE Person=@p0; DELETE localid.UserPermission WHERE Person=@p0", id, full, email, role, enabled, f["force"] == "on");
                if (pw != "")
                    await db.Run("UPDATE localid.Person SET Hash=@p1,Failures=0,LockedUntil=NULL WHERE Id=@p0", id, LocalPassword.Hash(pw));
            }
            foreach (var pair in overrides)
                await db.Run("INSERT localid.UserPermission VALUES(@p0,@p1,@p2)", id, pair.Key, pair.Value);
            await db.Audit(actor.Name, create ? "user-created" : "permissions-and-profile-saved", name + " / " + role + " / " + (enabled ? "enabled" : "disabled") + " / " + string.Join(",", overrides.Select(x => x.Key + "=" + x.Value)));
            if (!create && pw != "")
                await db.Audit(actor.Name, "password-reset", name);
            return Results.Redirect("/admin/users?notice=saved");
        }
        return await UserView(c, db, actor, roles, keys);
    }
    public static async Task<int> Reset(string name)
    {
        if (Console.IsInputRedirected)
        {
            Console.Error.WriteLine("Use an interactive terminal.");
            return 1;
        }
        string Read()
        {
            var s = new System.Text.StringBuilder();
            while (true)
            {
                var k = Console.ReadKey(true);
                if (k.Key == ConsoleKey.Enter)
                    break;
                if (k.Key == ConsoleKey.Backspace)
                {
                    if (s.Length > 0)
                        s.Length--;
                }
                else if (!char.IsControl(k.KeyChar))
                    s.Append(k.KeyChar);
            }
            Console.WriteLine();
            return s.ToString();
        }
        Console.Write("New temporary password: ");
        var pw = Read();
        Console.Write("Confirm: ");
        if (pw != Read() || !LocalPassword.Valid(pw))
        {
            Console.Error.WriteLine("Passwords must match and contain 12–128 characters.");
            return 1;
        }
        await using var db = new AccountStore();
        await db.Open(true);
        var id = await db.One("SELECT Id FROM localid.Person WHERE Username=@p0 AND Enabled=1 AND Role='Administrator'", name);
        if (id == null)
        {
            Console.Error.WriteLine("Enabled administrator not found.");
            return 1;
        }
        await db.Run("UPDATE localid.Person SET Hash=@p1,MustChange=1,LockedUntil=NULL,Failures=0,Revision=NEWID() WHERE Id=@p0; DELETE localid.Session WHERE Person=@p0", id, LocalPassword.Hash(pw));
        await db.Audit("container-console", "administrator-password-reset", name);
        await db.Tx.CommitAsync();
        return 0;
    }
}
