static partial class LocalAccounts
{
    // Literal fragments of web/index.html that the server rewrites per user. If index.html changes so
    // that one no longer matches, the rewrite silently stops happening, so these are checked by the
    // WorkspacePolicy tests and logged at startup. Server-side permission checks do not depend on them.
    const string HideAdminButtons = "for(const name of ['renameCounty','deleteCounty','userPermissions'])document.getElementById(name).hidden=state.role!=='Administrator';";
    const string EditorGuard = "if(!countyState||countyState.role!=='Administrator'||(deleting&&!p))";
    const string PermissionsClick = "$('userPermissions').onclick=openPermissions;";
    const string PlannerScript = "<script src=\"planner.js\"></script>";
    const string ViewFunction = "function view(mode){";
    const string ReportLibraryFunction = "function reportLibrary(p,kind){";
    const string ReportDesignerFunction = "function reportDesigner(){";
    const string ReportsStandaloneFunction = "function reportsStandalone(){";
    const string TitleSuffix = "document.title=state.title+' | Project planner';";
    const string RoleStatus = "state.role+' \u00b7 '+state.online";
    const string HeaderEnd = "</button></header>";
    const string SiteTitle = "<b id=\"siteTitle\">";
    internal static readonly string[] ShellAnchors = ["<title>",HideAdminButtons,EditorGuard,PermissionsClick,PlannerScript,ViewFunction,
        ReportLibraryFunction,ReportDesignerFunction,ReportsStandaloneFunction,TitleSuffix,RoleStatus,HeaderEnd,SiteTitle];
    internal static string[] MissingShellAnchors(string html) => ShellAnchors.Where(a => !html.Contains(a, StringComparison.Ordinal)).ToArray();

    static string AdaptShell(string html, LocalActor actor)
    {
        string Bool(bool x) => x ? "true" : "false";
        string hide = (!actor.Can("reports.view") ? "[data-tab=report],#cmd-report,[data-mode=report],[data-mode=bench],#reportView,#bench{display:none!important}" : "")
            + (!actor.Can("planner.access") ? "#boardTab,[data-mode=planner]{display:none!important}" : "");
        var head = "<link rel=canonical href='" + E(Environment.GetEnvironmentVariable("APP_BASE_URL")) + "'><style>" + hide + "</style><script>if(!crypto.randomUUID){crypto.randomUUID=()=>{const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const s=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-')}}</script>";
        // Only the document title precedes the workspace. Script strings also contain SVG title tags.
        html = html.Insert(html.IndexOf("<title>", StringComparison.Ordinal), head);
        html = html.Replace(HideAdminButtons,
            "document.getElementById('renameCounty').hidden=true;document.getElementById('deleteCounty').hidden=" + Bool(!actor.Can("projects.delete")) + ";document.getElementById('userPermissions').hidden=" + Bool(!actor.Can("users.manage")) + ";");
        html = html.Replace(EditorGuard, "if(!countyState||!deleting||!p)")
            .Replace(PermissionsClick, "$('userPermissions').onclick=()=>location.assign('/admin/users');");
        if (!actor.Can("planner.access"))
            html = html.Replace(PlannerScript, "");
        if (!actor.Can("reports.view"))
            html = html
            .Replace(ViewFunction, ViewFunction + "if(['report','bench'].includes(mode))return;")
            .Replace(ReportLibraryFunction, ReportLibraryFunction + "return '';")
            .Replace(ReportDesignerFunction, ReportDesignerFunction + "return;")
            .Replace(ReportsStandaloneFunction, ReportsStandaloneFunction + "return;");
        return html;
    }
}
