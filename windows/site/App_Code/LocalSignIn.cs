using System;
using System.Collections.Concurrent;
using System.Configuration;
using System.Data;
using System.Data.SqlClient;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Web;

// Username and password sign-in for Workplan Studio, replacing Windows authentication.
// Every request except the sign-in page and a few style assets needs a valid session cookie.

public sealed class LocalUser : IIdentity {
    public Guid Id; public string FullName, Role, Sid, Email; public bool MustChange;
    string name;
    public LocalUser(Guid id,string username,string full,string role,bool mustChange,string sid,string email){
        Id=id;name=username;FullName=full;Role=role;MustChange=mustChange;Sid=sid;Email=email;
    }
    public string Name{get{return name;}}
    public string AuthenticationType{get{return "Local";}}
    public bool IsAuthenticated{get{return true;}}
}

public static class LocalAuth {
    public const string Cookie="Workplan.Session";
    public static readonly string[] Roles={"Administrator","Manager","Editor","Staff","Reader"};
    const int Iterations=210000, SaltBytes=16, HashBytes=32;

    public static int SessionHours{get{
        int h;return int.TryParse(ConfigurationManager.AppSettings["SessionHours"],out h)&&h>=1&&h<=24?h:8;
    }}

    public static bool ValidPassword(string pw){return pw!=null&&pw.Length>=12&&pw.Length<=128;}

    public static string Hash(string password){
        var salt=new byte[SaltBytes];
        using(var rng=RandomNumberGenerator.Create())rng.GetBytes(salt);
        using(var kdf=new Rfc2898DeriveBytes(Encoding.UTF8.GetBytes(password),salt,Iterations,HashAlgorithmName.SHA256))
            return "pbkdf2-sha256$"+Iterations+"$"+Convert.ToBase64String(salt)+"$"+Convert.ToBase64String(kdf.GetBytes(HashBytes));
    }

    public static bool Verify(string stored,string password){
        if(password==null||password.Length>128||stored==null)return false;
        var parts=stored.Split('$');int n;
        if(parts.Length!=4||parts[0]!="pbkdf2-sha256"||!int.TryParse(parts[1],out n)||n<100000||n>5000000)return false;
        byte[] salt,expected;
        try{salt=Convert.FromBase64String(parts[2]);expected=Convert.FromBase64String(parts[3]);}catch(FormatException){return false;}
        using(var kdf=new Rfc2898DeriveBytes(Encoding.UTF8.GetBytes(password),salt,n,HashAlgorithmName.SHA256)){
            var actual=kdf.GetBytes(expected.Length);
            int diff=actual.Length^expected.Length;
            for(int i=0;i<actual.Length&&i<expected.Length;i++)diff|=actual[i]^expected[i];
            return diff==0;
        }
    }

    // Unknown, disabled and locked accounts are checked against this so they take as long to
    // reject as a wrong password.
    static readonly Lazy<string> decoy=new Lazy<string>(()=>Hash(NewToken()));
    public static string Decoy{get{return decoy.Value;}}

    public static string NewToken(){
        var b=new byte[32];using(var rng=RandomNumberGenerator.Create())rng.GetBytes(b);
        var s=new StringBuilder(64);foreach(var x in b)s.Append(x.ToString("x2"));return s.ToString();
    }

    public static string NewTemporaryPassword(){
        const string chars="ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
        var b=new byte[16];using(var rng=RandomNumberGenerator.Create())rng.GetBytes(b);
        var s=new StringBuilder();
        for(int i=0;i<b.Length;i++){if(i>0&&i%4==0)s.Append('-');s.Append(chars[b[i]%chars.Length]);}
        return s.ToString();
    }

    public static byte[] TokenHash(string token){
        using(var sha=SHA256.Create())return sha.ComputeHash(Encoding.ASCII.GetBytes(token??""));
    }

    public static string Address(HttpRequest r){var a=r.UserHostAddress??"";return a.Length>45?a.Substring(0,45):a;}

    public static void SetCookie(HttpContext c,string token){
        var cookie=new HttpCookie(Cookie,token){HttpOnly=true,Secure=c.Request.IsSecureConnection,Path="/",SameSite=SameSiteMode.Strict};
        c.Response.Cookies.Add(cookie);
    }
    public static void ClearCookie(HttpContext c){
        var cookie=new HttpCookie(Cookie,""){HttpOnly=true,Secure=c.Request.IsSecureConnection,Path="/",SameSite=SameSiteMode.Strict,Expires=DateTime.UtcNow.AddDays(-1)};
        c.Response.Cookies.Add(cookie);
    }

    public static SqlCommand Proc(SqlConnection db,string name){
        var cmd=db.CreateCommand();cmd.CommandType=CommandType.StoredProcedure;cmd.CommandText=name;return cmd;
    }

    public static LocalUser Current(HttpContext c){return c.User==null?null:c.User.Identity as LocalUser;}

    // Simple per-address throttle for the sign-in form, on top of the per-account lockout.
    static readonly ConcurrentDictionary<string,Tuple<DateTime,int>> attempts=new ConcurrentDictionary<string,Tuple<DateTime,int>>();
    public static bool Throttled(HttpRequest r){
        int limit;if(!int.TryParse(ConfigurationManager.AppSettings["SignInAttemptsPerMinute"],out limit)||limit<1)limit=30;
        var now=DateTime.UtcNow;
        var entry=attempts.AddOrUpdate(Address(r),k=>Tuple.Create(now,1),(k,old)=>now-old.Item1>TimeSpan.FromMinutes(1)?Tuple.Create(now,1):Tuple.Create(old.Item1,old.Item2+1));
        if(attempts.Count>10000)foreach(var k in attempts.Keys){Tuple<DateTime,int> v;if(attempts.TryGetValue(k,out v)&&now-v.Item1>TimeSpan.FromMinutes(1))attempts.TryRemove(k,out v);}
        return entry.Item2>limit;
    }
}

public sealed class LocalSignInModule : IHttpModule {
    // Shown before sign-in. Everything else, including the workspace scripts, requires a session.
    static readonly string[] Public={"/login.aspx","/accounts.css","/accounts.js","/theme.css","/modern.css","/theme-init.js","/favicon.svg"};

    public void Init(HttpApplication app){app.PostAuthenticateRequest+=Check;}
    public void Dispose(){}

    static bool IsPublic(string path){foreach(var p in Public)if(string.Equals(path,p,StringComparison.OrdinalIgnoreCase))return true;return false;}

    static void Stop(HttpContext c,int status,string message){
        c.Response.Clear();c.Response.StatusCode=status;c.Response.TrySkipIisCustomErrors=true;
        c.Response.ContentType="application/json";
        c.Response.Write(new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(new{error=message}));
        c.ApplicationInstance.CompleteRequest();
    }
    static void Go(HttpContext c,string url){c.Response.Redirect(url,false);c.ApplicationInstance.CompleteRequest();}

    // Cookies are SameSite=Strict; posts must also come from this site's own pages.
    static bool SameOrigin(HttpRequest r){
        string origin=r.Headers["Origin"];
        Uri u=null;
        if(!string.IsNullOrEmpty(origin)){if(origin=="null"||!Uri.TryCreate(origin,UriKind.Absolute,out u))return false;}
        else if(r.UrlReferrer!=null)u=r.UrlReferrer;
        else return false;
        return string.Equals(u.Host,r.Url.Host,StringComparison.OrdinalIgnoreCase)&&u.Port==r.Url.Port&&u.Scheme==r.Url.Scheme;
    }

    void Check(object sender,EventArgs e){
        var c=((HttpApplication)sender).Context;
        string path=c.Request.Path;
        bool api=path.EndsWith(".aspx",StringComparison.OrdinalIgnoreCase)&&!path.Equals("/login.aspx",StringComparison.OrdinalIgnoreCase)
            &&!path.Equals("/account.aspx",StringComparison.OrdinalIgnoreCase)&&!path.Equals("/users.aspx",StringComparison.OrdinalIgnoreCase);
        if(c.Request.HttpMethod!="GET"&&c.Request.HttpMethod!="HEAD"&&!SameOrigin(c.Request)){Stop(c,403,"Cross-site request refused.");return;}
        if(IsPublic(path))return;
        c.Response.Cache.SetCacheability(HttpCacheability.NoCache);
        c.Response.Cache.SetNoStore();
        var cookie=c.Request.Cookies[LocalAuth.Cookie];
        LocalUser user=null;
        if(cookie!=null&&cookie.Value.Length==64){
            try{
                using(var db=new SqlConnection(PlannerAccess.Connection)){
                    db.Open();
                    using(var cmd=LocalAuth.Proc(db,"dbo.LocalSessionResolve")){
                        cmd.Parameters.Add("@token",SqlDbType.Binary,32).Value=LocalAuth.TokenHash(cookie.Value);
                        using(var r=cmd.ExecuteReader())if(r.Read())
                            user=new LocalUser(r.GetGuid(0),r.GetString(1),r.GetString(2),r.GetString(3),r.GetBoolean(4),r.GetString(5),r.GetString(6));
                    }
                }
            }catch(SqlException){Stop(c,503,"The account database is unavailable.");return;}
        }
        if(user==null){
            if(api)Stop(c,401,"Sign in required.");
            else Go(c,"/login.aspx");
            return;
        }
        c.User=new GenericPrincipal(user,new[]{user.Role});
        if(user.MustChange&&!path.Equals("/account.aspx",StringComparison.OrdinalIgnoreCase)){
            if(api)Stop(c,403,"Change your temporary password first.");
            else Go(c,"/account.aspx?change=1");
        }
    }
}
