using Microsoft.AspNetCore.DataProtection;


static class AccountRenderChecks
{
    public static async Task Run()
    {
        var b = WebApplication.CreateBuilder();
        b.Logging.ClearProviders();
        b.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
        b.Services.AddAntiforgery();
        await using var app = b.Build();
        var actor = new LocalActor(Guid.NewGuid(), "alex", "Administrator", false, ["users.manage"]);
        object[] sample = [Guid.NewGuid(), "sam", "Sam Test", "sam@example.test", "Viewer", true, false, Guid.NewGuid(), DateTime.UtcNow];
        var grants = new[] { ("projects.view", "Viewer") }.ToLookup(x => x.Item1, x => x.Item2);
        // Find the repository root (the folder holding web/index.html) from wherever the test runs,
        // so both `dotnet run --project tests/WorkspacePolicy` and the built DLL work.
        string cwd = Directory.GetCurrentDirectory();
        while (!File.Exists(Path.Combine(cwd, "web", "index.html")))
            cwd = Path.GetDirectoryName(cwd) ?? throw new Exception("Run the tests from inside the repository.");
        async Task Render(HttpContext c)
        {
            c.Items["appearance"] = new Appearance("Facilities & Planning", "Planning services");
            string page = c.Request.Path.Value!;
            IResult r = page switch
            {
                "/login" => LocalAccounts.SigninView(c, false),
                "/setup" => LocalAccounts.SigninView(c, true),
                "/password" or "/account" => LocalAccounts.PersonalView(c, actor, page),
                "/admin/settings" => LocalAccounts.SettingsView(c, (Appearance)c.Items["appearance"]!, "", 200),
                "/admin/audit" => LocalAccounts.AuditTable(c, [[DateTime.UtcNow, "alex", "login-failed", ""]]),
                "/admin/users" => LocalAccounts.RenderUsers(c, actor, ["Viewer", "Administrator"], ["projects.view"], [sample], c.Request.Query.ContainsKey("id") ? sample : null, grants, []),
                "/" => Results.Content(LocalAccounts.RenderWorkspace(c, File.ReadAllText(Path.Combine(cwd, "web", "index.html")), actor), "text/html"),
                _ => Results.NotFound()
            };
            await r.ExecuteAsync(c);
        }
        foreach (var (path, mustContain) in new[] { ("/login", "Authorized users only."), ("/setup", "name='confirm'"), ("/password", "name='old'"), ("/account", "/logout"), ("/admin/settings", "preview-label"), ("/admin/users", "Last login (UTC)"), ("/admin/users?new=1", "name='perm.projects.view'"), ("/admin/users?id=" + sample[0], "Confirm deletion"), ("/admin/audit", "login-failed"), ("/", "<span aria-hidden='true'>&#x25BE;</span></summary>") })
        {
            await using var scope = app.Services.CreateAsyncScope();
            var ctx = new DefaultHttpContext { RequestServices = scope.ServiceProvider };
            var uri = new Uri("http://localhost" + path);
            ctx.Request.Method = "GET";
            ctx.Request.Scheme = "http";
            ctx.Request.Host = new HostString("localhost");
            ctx.Request.Path = uri.AbsolutePath;
            ctx.Request.QueryString = new QueryString(uri.Query);
            using var stream = new MemoryStream();
            ctx.Response.Body = stream;
            await Render(ctx);
            stream.Position = 0;
            string content = await new StreamReader(stream).ReadToEndAsync();
            if (!content.Contains(mustContain) || !content.Contains("Facilities &amp; Planning") || content.Contains("Workplan Studio"))
                throw new Exception("Rendering failed: " + path);
            if (path == "/")
            {
                var body = content[(content.IndexOf("</header>", StringComparison.Ordinal) + 9)..];
                // Injected head content stays in the head, and the page carries no inline scripts, which the
                // Content-Security-Policy (script-src 'self') would block.
                if (body.Contains("/accounts.js") || body.Contains("compat.js") ||
                   !body.Contains("<script src=\"workspace.js\"></script>") ||
                   System.Text.RegularExpressions.Regex.IsMatch(content, @"<script(?![^>]*\bsrc=)[^>]*>"))
                    throw new Exception("Workspace page has inline scripts or misplaced head content.");
            }
            Console.WriteLine("Passed rendered page " + path.Split('?')[0]);
        }
        // Every fragment the server rewrites must still exist, or the rewrite silently stops.
        var shell = File.ReadAllText(Path.Combine(cwd, "web", "index.html"));
        var script = File.ReadAllText(Path.Combine(cwd, "web", "workspace.js"));
        if (LocalAccounts.MissingShellAnchors(shell, script) is { Length: > 0 } missing)
            throw new Exception("index.html/workspace.js no longer contain rewritten fragment(s): " + string.Join(" | ", missing));
        // A user without Planner or report access gets those parts removed or disabled.
        {
            await using var scope = app.Services.CreateAsyncScope();
            var ctx = new DefaultHttpContext { RequestServices = scope.ServiceProvider };
            ctx.Request.Method = "GET";
            ctx.Request.Scheme = "http";
            ctx.Request.Host = new HostString("localhost");
            ctx.Request.Path = "/";
            ctx.Items["appearance"] = new Appearance("Facilities & Planning", "Planning services");
            var limited = new LocalActor(Guid.NewGuid(), "val", "Viewer", false, ["projects.view"]);
            var html = LocalAccounts.RenderWorkspace(ctx, shell, limited);
            var js = LocalAccounts.AdaptScript(script, limited);
            if (html.Contains("<script src=\"planner.js\"></script>") ||
               !html.Contains("#boardTab,[data-mode=planner]{display:none!important}") ||
               !js.Contains("function view(mode){if(['report','bench'].includes(mode))return;") ||
               !js.Contains("function reportDesigner(){return;") ||
               !js.Contains("$('userPermissions').onclick=()=>location.assign('/admin/users');") ||
               !js.Contains("document.getElementById('userPermissions').hidden=true;") ||
               !js.Contains("document.title=state.title;") ||
               js.Contains("countyState.role!=='Administrator'"))
                throw new Exception("Per-user workspace adjustments were not applied.");
            // A full-access user keeps Planner and reports.
            var everything = new LocalActor(Guid.NewGuid(), "ada", "Administrator", false, ["projects.view", "projects.delete", "planner.access", "reports.view", "users.manage"]);
            if (!LocalAccounts.RenderWorkspace(ctx, shell, everything).Contains("<script src=\"planner.js\"></script>") ||
                LocalAccounts.AdaptScript(script, everything).Contains("function reportDesigner(){return;"))
                throw new Exception("Full-access user lost Planner or reports.");
        }
        Console.WriteLine("Passed per-user workspace adjustments, no inline scripts, and index.html/workspace.js fragment check");
    }
}
