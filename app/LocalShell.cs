static partial class LocalAccounts
{
    // Literal fragments of web/index.html and web/workspace.js that the server rewrites per user. If
    // either file changes so that one no longer matches, the rewrite silently stops happening, so these
    // are checked by the WorkspacePolicy tests and logged at startup. Server-side permission checks do
    // not depend on them; they only hide or disable parts of the UI a user cannot use.
    const string PlannerScript = "<script src=\"planner.js\"></script>";
    const string HeaderEnd = "</button></header>";
    const string SiteTitle = "<b id=\"siteTitle\">";
    internal static readonly string[] PageAnchors = ["<title>", PlannerScript, HeaderEnd, SiteTitle];

    const string HideAdminButtons = "for(const name of ['renameCounty','deleteCounty','userPermissions'])document.getElementById(name).hidden=state.role!=='Administrator';";
    const string EditorGuard = "if(!countyState||countyState.role!=='Administrator'||(deleting&&!p))";
    const string PermissionsClick = "$('userPermissions').onclick=openPermissions;";
    const string ViewFunction = "function view(mode){";
    const string ReportLibraryFunction = "function reportLibrary(p,kind){";
    const string ReportDesignerFunction = "function reportDesigner(){";
    const string ReportsStandaloneFunction = "function reportsStandalone(){";
    const string TitleSuffix = "document.title=state.title+' | Project planner';";
    const string RoleStatus = "state.role+' · '+state.online";
    internal static readonly string[] ScriptAnchors = [HideAdminButtons, EditorGuard, PermissionsClick, ViewFunction,
        ReportLibraryFunction, ReportDesignerFunction, ReportsStandaloneFunction, TitleSuffix, RoleStatus];

    internal static string[] MissingShellAnchors(string page, string script) =>
        PageAnchors.Where(a => !page.Contains(a, StringComparison.Ordinal))
            .Concat(ScriptAnchors.Where(a => !script.Contains(a, StringComparison.Ordinal))).ToArray();

    static string AdaptShell(string html, LocalActor actor)
    {
        string hide = (!actor.Can("reports.view") ? "[data-tab=report],#cmd-report,[data-mode=report],[data-mode=bench],#reportView,#bench{display:none!important}" : "")
            + (!actor.Can("planner.access") ? "#boardTab,[data-mode=planner]{display:none!important}" : "");
        // compat.js must run before the workspace scripts: it adds crypto.randomUUID on plain-HTTP LAN
        // installs, where browsers only offer it in secure contexts.
        var head = "<link rel=canonical href='" + E(Environment.GetEnvironmentVariable("APP_BASE_URL")) + "'><style>" + hide + "</style><script src=\"compat.js\"></script>";
        html = html.Insert(html.IndexOf("<title>", StringComparison.Ordinal), head);
        if (!actor.Can("planner.access"))
            html = html.Replace(PlannerScript, "");
        return html;
    }

    // Per-user adjustments to web/workspace.js, applied when /workspace.js is served.
    internal static string AdaptScript(string js, LocalActor actor)
    {
        string Bool(bool x) => x ? "true" : "false";
        js = js.Replace(HideAdminButtons,
            "document.getElementById('renameCounty').hidden=true;document.getElementById('deleteCounty').hidden=" + Bool(!actor.Can("projects.delete")) + ";document.getElementById('userPermissions').hidden=" + Bool(!actor.Can("users.manage")) + ";");
        js = js.Replace(EditorGuard, "if(!countyState||!deleting||!p)")
            .Replace(PermissionsClick, "$('userPermissions').onclick=()=>location.assign('/admin/users');")
            .Replace(TitleSuffix, "document.title=state.title;")
            .Replace(RoleStatus, "state.online", StringComparison.Ordinal);
        if (!actor.Can("reports.view"))
            js = js
            .Replace(ViewFunction, ViewFunction + "if(['report','bench'].includes(mode))return;")
            .Replace(ReportLibraryFunction, ReportLibraryFunction + "return '';")
            .Replace(ReportDesignerFunction, ReportDesignerFunction + "return;")
            .Replace(ReportsStandaloneFunction, ReportsStandaloneFunction + "return;");
        return js;
    }
}
