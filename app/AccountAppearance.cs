using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Antiforgery;

record Appearance(string Label, string Subtitle)
{
    public static async Task<Appearance> Load(AccountStore db)
    {
        var row = (await db.Rows("SELECT Label,Subtitle FROM localid.Appearance WHERE Id=1")).SingleOrDefault();
        return row == null ? new("Project Planner", "") : new((string)row[0], (string)row[1]);
    }
}
static partial class LocalAccounts
{
    static IResult PasswordError(HttpContext c, int status, string message) => Page(c, "Change my password", "<p class=error role=alert>" + E(message) + "</p><a class=btn href='/password'>Try again</a>", status);
    static Appearance Brand(HttpContext c) => c.Items["appearance"] as Appearance ?? new("Project Planner", "");
    const string Mark = "<span class='app-mark' aria-hidden='true'><i></i><i></i><i></i></span>";
    static string Nav(string current) => "<nav aria-label='Administration'>" + string.Concat(new[] { ("Users", "/admin/users"), ("Account audit", "/admin/audit"), ("Settings", "/admin/settings"), ("Back to workspace", "/") }.Select(x => "<a href='" + x.Item2 + "' " + (x.Item2 == current ? "aria-current=page" : "") + ">" + x.Item1 + "</a>")) + "</nav>";
    static IResult Page(HttpContext c, string title, string body, int status = 200)
    {
        var brand = Brand(c);
        bool admin = c.Request.Path.StartsWithSegments("/admin");
        var heading = admin ? Nav(c.Request.Path.Value!) : "<div class='card-brand'>" + Mark + "<div><strong>" + E(brand.Label) + "</strong><small>" + E(brand.Subtitle) + "</small></div></div>";
        return Results.Content("<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>" + E(title) + " | " + E(brand.Label) + "</title><script src='/theme-init.js'></script><link rel=stylesheet href='/theme.css'><link rel=stylesheet href='/accounts.css'><link rel=stylesheet href='/modern.css'><script defer src='/accounts.js'></script></head><body class='account-page " + (admin ? "administration" : "auth") + "'><header class='mast'>" + Mark + E(brand.Label) + "</header><main>" + heading + "<h1>" + E(title) + "</h1>" + body + (c.Request.Path == "/login" ? "<footer>Authorized users only.</footer>" : "") + "</main></body></html>", "text/html; charset=utf-8", statusCode: status);
    }
    static string Field(string name, string label, string type = "text", string value = "", bool required = true)
    {
        var id = "field-" + name;
        return "<div class='field'><label for='" + id + "'>" + E(label) + "</label><div class='input-wrap'><input id='" + id + "' name='" + name + "' type='" + type + "' value='" + E(value) + "' " + (required ? "required " : "") + (name == "username" ? "autofocus " : "") + ">" + (type == "password" ? "<button type=button class='reveal' aria-controls='" + id + "' aria-label='Show " + E(label) + "'>Show</button>" : "") + "</div></div>";
    }
    static string LoginFields(HttpContext c, string fields, string submit, string message = "") => "<div class='login-alert' " + (message == "" ? "" : "role=alert") + ">" + E(message) + "</div>" + Form(c, fields, submit);
    static async Task<IResult> Settings(HttpContext c, AccountStore db, LocalActor actor, bool post)
    {
        var brand = Brand(c);
        string feedback = c.Request.Query["saved"] == "1" ? "<p class=success role=status>Settings saved.</p>" : "";
        if (post)
        {
            await c.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(c);
            var f = await c.Request.ReadFormAsync();
            string label = f["label"].ToString().Trim(), sub = f["subtitle"].ToString().Trim();
            if (label.Length is > 0 and <= 60 && sub.Length <= 80)
            {
                await db.Run("UPDATE localid.Appearance SET Label=@p0,Subtitle=@p1 WHERE Id=1", label, sub);
                await db.Audit(actor.Name, "appearance-updated", brand.Label + " → " + label + " / " + sub);
                return Results.Redirect("/admin/settings?saved=1");
            }
            feedback = "<p class=error role=alert>Enter a header label of 1–60 characters and a subtitle of up to 80 characters.</p>";
        }
        return SettingsView(c, brand, feedback, post ? 400 : 200);
    }
    internal static IResult SettingsView(HttpContext c, Appearance brand, string feedback, int status)
    {
        string fields = Field("label", "Header label", value: brand.Label).Replace("name='label'", "name='label' maxlength=60") + Field("subtitle", "Subtitle", value: brand.Subtitle, required: false).Replace("name='subtitle'", "name='subtitle' maxlength=80");
        return Page(c, "Settings", feedback + "<section class=surface>" + Form(c, fields + "<h2>Header preview</h2><div class='mast preview'>" + Mark + "<strong id='preview-label'>" + E(brand.Label) + "</strong><span id='preview-subtitle'>" + E(brand.Subtitle) + "</span></div>", "Save settings") + "</section>", status);
    }
    internal static string RenderWorkspace(HttpContext c, string template, LocalActor actor)
    {
        string html = AdaptShell(template, actor);
        const string endHeader = "</header>";
        int split = html.IndexOf(endHeader, StringComparison.Ordinal) + endHeader.Length;
        string workspace = html[split..];
        html = html[..split];
        var brand = Brand(c);
        html = Regex.Replace(html, @"<title>[^<]*</title>", _ => "<title>" + E(brand.Label) + "</title><link rel='stylesheet' href='/accounts.css'><script defer src='/accounts.js'></script>", RegexOptions.None, TimeSpan.FromSeconds(1));
        html = Regex.Replace(html, "(<b id=\"siteTitle\">)[^<]*(</b><span class=\"product-name\">)[^<]*(</span>)", m => m.Groups[1].Value + E(brand.Label) + m.Groups[2].Value + E(brand.Subtitle) + m.Groups[3].Value);
        var menu = "<details class='account-menu'><summary>" + E(actor.Name) + " <span class='role-badge'>" + E(actor.Role) + "</span> <span aria-hidden='true'>&#x25BE;</span></summary><section><label class='theme-row'>Appearance <select class='theme-choice'><option value=light>Light</option><option value=dark>Dark</option><option value=system>Match system</option></select></label><a href='/account'>My account</a>" + (actor.Can("users.manage") ? "<a href='/admin/users'>Users</a><a href='/admin/settings'>Settings</a>" : "") + Form(c, "", "Log out", "/logout") + "</section></details>";
        return html.Replace(HeaderEnd, "</button>" + menu + "</header>", StringComparison.Ordinal) + workspace;
    }
}
