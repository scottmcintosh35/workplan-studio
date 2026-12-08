using System;
using System.Data.SqlClient;
using System.Web;

// Server-rendered account pages (sign in, first administrator, my account, users).
// They load only scripts from this site, so they work under the strict Content-Security-Policy.
public static class LocalPages {
    public static string E(object value){return HttpUtility.HtmlEncode(Convert.ToString(value)??"");}
    const string Mark="<span class='app-mark' aria-hidden='true'><i></i><i></i><i></i></span>";

    public static string SiteTitle(){
        try{
            using(var db=new SqlConnection(PlannerAccess.Connection)){
                db.Open();
                using(var cmd=LocalAuth.Proc(db,"dbo.LocalSiteTitle")){var t=cmd.ExecuteScalar() as string;return string.IsNullOrWhiteSpace(t)?"Workplan Studio":t;}
            }
        }catch(SqlException){return "Workplan Studio";}
    }

    static string Nav(string current,bool admin){
        var links=admin?new[]{new[]{"Users","/users.aspx"},new[]{"Account audit","/users.aspx?view=audit"},new[]{"My account","/account.aspx"},new[]{"Back to workspace","/"}}
                       :new[]{new[]{"My account","/account.aspx"},new[]{"Back to workspace","/"}};
        var s="<nav aria-label='Account'>";
        foreach(var l in links)s+="<a href='"+l[1]+"'"+(l[1]==current?" aria-current=page":"")+">"+l[0]+"</a>";
        return s+"</nav>";
    }

    // auth=true: centered card (sign-in pages). Otherwise a full-width page with navigation.
    public static void Render(HttpContext c,string title,string body,bool auth,string current="",bool admin=false,int status=200){
        string site=SiteTitle();
        c.Response.StatusCode=status;c.Response.TrySkipIisCustomErrors=true;
        c.Response.ContentType="text/html";c.Response.Charset="utf-8";
        c.Response.Cache.SetCacheability(HttpCacheability.NoCache);c.Response.Cache.SetNoStore();
        string heading=auth?"<div class='card-brand'>"+Mark+"<div><strong>"+E(site)+"</strong><small>Project planner</small></div></div>":Nav(current,admin);
        c.Response.Write("<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'>"
            +"<title>"+E(title)+" | "+E(site)+"</title><link rel=icon href='/favicon.svg' type='image/svg+xml'>"
            +"<script src='/theme-init.js'></script><link rel=stylesheet href='/theme.css'><link rel=stylesheet href='/accounts.css'><link rel=stylesheet href='/modern.css'>"
            +"<script defer src='/accounts.js'></script></head><body class='account-page "+(auth?"auth":"administration")+"'>"
            +"<header class='mast'>"+Mark+E(site)+"</header><main>"+heading+"<h1>"+E(title)+"</h1>"+body
            +(auth?"<footer>Authorized users only.</footer>":"")+"</main></body></html>");
    }

    public static string Field(string name,string label,string type="text",string value="",bool required=true,string autocomplete="",int max=0){
        string id="field-"+name;
        return "<div class='field'><label for='"+id+"'>"+E(label)+"</label><div class='input-wrap'><input id='"+id+"' name='"+name+"' type='"+type+"' value='"+E(value)+"'"
            +(required?" required":"")+(max>0?" maxlength="+max:"")+(autocomplete!=""?" autocomplete='"+autocomplete+"'":"")+(name=="username"?" autofocus":"")+">"
            +(type=="password"?"<button type=button class='reveal' aria-controls='"+id+"' aria-label='Show "+E(label)+"'>Show</button>":"")+"</div></div>";
    }

    public static string RoleSelect(string name,string selected){
        string s="<div class='field'><label for='field-"+name+"'>Role</label><select id='field-"+name+"' name='"+name+"'>";
        foreach(var r in LocalAuth.Roles)s+="<option"+(r==selected?" selected":"")+">"+r+"</option>";
        return s+"</select></div>";
    }

    public static string RoleHelp(){
        return "<ul class='role-help'><li><b>Administrator</b>: manage users, delete projects, change the site title, edit plans and approve hours.</li>"
            +"<li><b>Manager</b>: edit project plans and approve submitted hours.</li><li><b>Editor</b>: create and edit projects and tasks.</li>"
            +"<li><b>Staff</b>: read plans, post comments and files, and submit hours.</li><li><b>Reader</b>: view plans and discussions.</li></ul>";
    }

    public static bool Profile(string username,string full,string email){
        if(username==null||!System.Text.RegularExpressions.Regex.IsMatch(username,@"\A[a-zA-Z0-9._-]{1,64}\z"))return false;
        if(string.IsNullOrWhiteSpace(full)||full.Length>160||email==null||email.Length>254)return false;
        if(email=="")return true;
        try{return new System.Net.Mail.MailAddress(email).Address==email;}catch(FormatException){return false;}
    }
}
