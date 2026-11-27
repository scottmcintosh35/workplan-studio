static partial class LocalAccounts
{
    static string AdaptShell(string html,LocalActor actor)
    {
        string Bool(bool x)=>x?"true":"false";
        string hide=(!actor.Can("reports.view")?"[data-tab=report],#cmd-report,[data-mode=report],[data-mode=bench],#reportView,#bench{display:none!important}":"")
            +(!actor.Can("planner.access")?"#boardTab,[data-mode=planner]{display:none!important}":"");
        var head="<link rel=canonical href='"+E(Environment.GetEnvironmentVariable("APP_BASE_URL"))+"'><style>"+hide+"</style><script>if(!crypto.randomUUID){crypto.randomUUID=()=>{const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;const s=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return [s.slice(0,8),s.slice(8,12),s.slice(12,16),s.slice(16,20),s.slice(20)].join('-')}}</script>";
        // Only the document title precedes the workspace. Script strings also contain SVG title tags.
        html=html.Insert(html.IndexOf("<title>",StringComparison.Ordinal),head);
        html=html.Replace("for(const name of ['renameCounty','deleteCounty','userPermissions'])document.getElementById(name).hidden=state.role!=='Administrator';",
            "document.getElementById('renameCounty').hidden=true;document.getElementById('deleteCounty').hidden="+Bool(!actor.Can("projects.delete"))+";document.getElementById('userPermissions').hidden="+Bool(!actor.Can("users.manage"))+";");
        html=html.Replace("if(!p||!countyState||countyState.role!=='Administrator'||(deleting&&!p))","if(!p||!countyState||!deleting)")
            .Replace("if(!countyState||countyState.role!=='Administrator'||(deleting&&!p))","if(!countyState||!deleting||!p)")
            .Replace("$('userPermissions').onclick=openPermissions;","$('userPermissions').onclick=()=>location.assign('/admin/users');");
        if(!actor.Can("planner.access"))html=html.Replace("<script src=\"planner.js\"></script>","");
        if(!actor.Can("reports.view"))html=html
            .Replace("function view(mode){","function view(mode){if(['report','bench'].includes(mode))return;")
            .Replace("function reportLibrary(p,kind){","function reportLibrary(p,kind){return '';")
            .Replace("function reportDesigner(){","function reportDesigner(){return;")
            .Replace("function reportsStandalone(){","function reportsStandalone(){return;");
        return html;
    }
}
