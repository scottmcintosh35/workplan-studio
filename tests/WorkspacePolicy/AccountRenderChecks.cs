using Microsoft.AspNetCore.DataProtection;


static class AccountRenderChecks
{
    public static async Task Run(){
        var b=WebApplication.CreateBuilder();
        b.Logging.ClearProviders();
        b.Services.AddDataProtection().UseEphemeralDataProtectionProvider();b.Services.AddAntiforgery();
        await using var app=b.Build();
        var actor=new LocalActor(Guid.NewGuid(),"alex","Administrator",false,["users.manage"]);
        object[] sample=[Guid.NewGuid(),"sam","Sam Test","sam@example.test","Viewer",true,false,Guid.NewGuid(),DateTime.UtcNow];
        var grants=new[]{("projects.view","Viewer")}.ToLookup(x=>x.Item1,x=>x.Item2);
        string cwd=Directory.GetCurrentDirectory();
        async Task Render(HttpContext c){
            c.Items["appearance"]=new Appearance("Facilities & Planning","Planning services");
            string page=c.Request.Path.Value!;
            IResult r=page switch{
                "/login"=>LocalAccounts.SigninView(c,false),
                "/setup"=>LocalAccounts.SigninView(c,true),
                "/password" or "/account"=>LocalAccounts.PersonalView(c,actor,page),
                "/admin/settings"=>LocalAccounts.SettingsView(c,(Appearance)c.Items["appearance"]!,"",200),
                "/admin/audit"=>LocalAccounts.AuditTable(c,[[DateTime.UtcNow,"alex","login-failed",""]]),
                "/admin/users"=>LocalAccounts.RenderUsers(c,actor,["Viewer","Administrator"],["projects.view"],[sample],c.Request.Query.ContainsKey("id")?sample:null,grants,[]),
                "/"=>Results.Content(LocalAccounts.RenderWorkspace(c,File.ReadAllText(Path.Combine(cwd,"web","index.html")),actor),"text/html"),
                _=>Results.NotFound()
            };await r.ExecuteAsync(c);
        }
        foreach(var (path,mustContain) in new[]{("/login","Authorized users only."),("/setup","name='confirm'"),("/password","name='old'"),("/account","/logout"),("/admin/settings","preview-label"),("/admin/users","Last login (UTC)"),("/admin/users?new=1","name='perm.projects.view'"),("/admin/users?id="+sample[0],"Confirm deletion"),("/admin/audit","login-failed"),("/","<span aria-hidden='true'>&#x25BE;</span></summary>")}){
            await using var scope=app.Services.CreateAsyncScope();
            var ctx=new DefaultHttpContext{RequestServices=scope.ServiceProvider};
            var uri=new Uri("http://localhost"+path);
            ctx.Request.Method="GET";ctx.Request.Scheme="http";ctx.Request.Host=new HostString("localhost");
            ctx.Request.Path=uri.AbsolutePath;ctx.Request.QueryString=new QueryString(uri.Query);
            using var stream=new MemoryStream();ctx.Response.Body=stream;
            await Render(ctx);stream.Position=0;
            string content=await new StreamReader(stream).ReadToEndAsync();
            if(!content.Contains(mustContain)||!content.Contains("Facilities &amp; Planning")||content.Contains("Workplan Studio"))throw new Exception("Rendering failed: "+path);
            if(path=="/"){
                var body=content[(content.IndexOf("</header>",StringComparison.Ordinal)+9)..];
                if(body.Contains("/accounts.js")||body.Contains("if(!crypto.randomUUID)")||
                   !body.Contains("<title>'+esc(t.name)+'</title>"))
                    throw new Exception("Header injection modified inline workspace or chart titles.");
            }
            Console.WriteLine("Passed rendered page "+path.Split('?')[0]);
        }

    }
}
