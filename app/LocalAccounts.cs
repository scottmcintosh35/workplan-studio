using System.Net;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Data.SqlClient;
using System.Security.Claims;
using System.Threading.RateLimiting;

static partial class LocalAccounts
{
    const string Cookie = "County.Local.Session";
    internal static string E(object? value) => WebUtility.HtmlEncode(value?.ToString() ?? "");
    static IResult Error(int status, string message) => Results.Json(new { error = message }, statusCode: status);
    static string Token(HttpContext c)
    {
        var t = c.RequestServices.GetRequiredService<IAntiforgery>().GetAndStoreTokens(c);
        return "<input type=hidden name='" + E(t.FormFieldName) + "' value='" + E(t.RequestToken) + "'>";
    }
    static string Form(HttpContext c, string fields, string submit, string action = "") => "<form method=post action='" + E(action) + "'>" + Token(c) + fields + "<button>" + E(submit) + "</button></form>";
    static bool Profile(string username, string full, string email) => Regex.IsMatch(username, @"\A[a-zA-Z0-9._-]{1,64}\z") && full.Length is > 0 and <= 160 && email.Length <= 254 && System.Net.Mail.MailAddress.TryCreate(email, out var mail) && mail.Address == email;
    internal const long MaxBody = 16 * 1024 * 1024;
    // Days of account audit history to keep; 0 (the default) keeps everything.
    internal static int AuditRetentionDays => int.TryParse(Environment.GetEnvironmentVariable("AUDIT_RETENTION_DAYS"), out var d) ? d : 0;
    internal static int SignInAttempts => int.TryParse(Environment.GetEnvironmentVariable("SIGNIN_ATTEMPTS_PER_MINUTE"), out var n) && n > 0 ? n : 30;
    static bool Secure => bool.Parse(Environment.GetEnvironmentVariable("COOKIE_SECURE") ?? "false");
    static CookieOptions Options() => new() { HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = Secure, Path = "/" };
    // Generic code whose source is public. planner.js (permission-gated), help.js and help-content.js
    // (branded per site) and the site configuration scripts still go through the session check.
    static readonly HashSet<string> PublicScripts = ["/compat.js", "/accounts.js", "/theme-init.js", "/meeting.js", "/planner-model.js", "/directory.js", "/exceljs.min.js"];
    internal static bool PublicAsset(string path) => PublicScripts.Contains(path) ||
        Path.GetExtension(path).ToLowerInvariant() is ".css" or ".png" or ".svg" or ".ico" or ".woff" or ".woff2";
    public static void Configure(WebApplicationBuilder b)
    {
        if (!Uri.TryCreate(Environment.GetEnvironmentVariable("APP_BASE_URL") ?? "http://localhost:8080", UriKind.Absolute, out var uri) || (uri.Scheme != "http" && uri.Scheme != "https") || uri.AbsolutePath != "/" || uri.UserInfo != "" || uri.Query != "" || uri.Fragment != "")
            throw new InvalidOperationException("Set APP_BASE_URL to the site's HTTP(S) origin.");
        if ((uri.Scheme == "https") != Secure)
            throw new InvalidOperationException("Match COOKIE_SECURE to APP_BASE_URL scheme.");
        // The largest legitimate bodies are workspace saves and archives of about 4 million
        // characters (up to ~12 MB as UTF-8). Kestrel enforces this while streaming, so
        // oversized uploads are cut off before they are buffered.
        if (AuditRetentionDays is < 0 or (> 0 and < 90))
            throw new InvalidOperationException("Set AUDIT_RETENTION_DAYS to 0 (keep all) or at least 90.");
        if (AuditRetentionDays > 0)
            b.Services.AddHostedService<AuditPruner>();
        b.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = MaxBody);
        // Throttle password guessing per client address, in addition to the per-account lockout.
        // Behind a reverse proxy every user shares the proxy's address (forwarded headers are not
        // trusted), so the default is generous enough for a team signing in at the same time.
        b.Services.AddRateLimiter(o =>
        {
            o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(c =>
                HttpMethods.IsPost(c.Request.Method) && c.Request.Path.Value is "/login" or "/setup"
                    ? RateLimitPartition.GetFixedWindowLimiter(c.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                        _ => new FixedWindowRateLimiterOptions { PermitLimit = SignInAttempts, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 })
                    : RateLimitPartition.GetNoLimiter(""));
            o.OnRejected = async (ctx, _) =>
            {
                ctx.HttpContext.Response.Headers.RetryAfter = "60";
                await Page(ctx.HttpContext, "Sign in", "<p class=error role=alert>Too many sign-in attempts from this network. Wait a minute and try again.</p>", 429).ExecuteAsync(ctx.HttpContext);
            };
        });
        b.Services.AddDataProtection().SetApplicationName("Workplan Studio");
        b.Services.Configure<Microsoft.AspNetCore.DataProtection.KeyManagement.KeyManagementOptions>(o => o.XmlRepository = new DataProtectionStore());
        b.Services.AddAntiforgery(o => { o.Cookie.HttpOnly = true; o.Cookie.SameSite = SameSiteMode.Strict; o.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest; });
    }
    public static void Install(WebApplication app)
    {
        // Warn at startup if index.html or workspace.js has drifted from the fragments the server rewrites per user.
        var shell = Path.Combine(app.Environment.WebRootPath, "index.html");
        var script = Path.Combine(app.Environment.WebRootPath, "workspace.js");
        if (File.Exists(shell) && File.Exists(script) && MissingShellAnchors(File.ReadAllText(shell), File.ReadAllText(script)) is { Length: > 0 } missing)
            app.Logger.LogWarning("index.html/workspace.js no longer contain {Count} fragment(s) the server rewrites per user; those UI adjustments are not applied: {Missing}", missing.Length, string.Join(" | ", missing));
        // Compute the decoy hash off the request path so the first failed sign-in is not slower.
        _ = Task.Run(() => LocalPassword.Decoy);
        // TLS terminates at nginx. Stamp all outbound cookies without trusting client proxy headers.
        if (Secure)
            app.UseCookiePolicy(new CookiePolicyOptions { Secure = CookieSecurePolicy.Always });
        // Security headers for every response, including static files and /ready.
        // Scripts may only come from this site: no inline scripts, event-handler attributes, eval or
        // third-party script hosts, which blocks most XSS payloads. Styles stay unrestricted because the
        // pages and print windows use inline style attributes and elements.
        app.Use((c, next) =>
        {
            var h = c.Response.Headers;
            h["X-Content-Type-Options"] = "nosniff";
            h["X-Frame-Options"] = "SAMEORIGIN";
            h["Referrer-Policy"] = "same-origin";
            h["Cross-Origin-Opener-Policy"] = "same-origin";
            h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";
            h.ContentSecurityPolicy = "script-src 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'";
            if (Secure)
                h.StrictTransportSecurity = "max-age=15552000";
            return next(c);
        });
        app.UseRateLimiter();
        app.Use(async (c, next) =>
        {
            var path = c.Request.Path.Value ?? "/";
            bool post = HttpMethods.IsPost(c.Request.Method), get = HttpMethods.IsGet(c.Request.Method);
            if (path == "/_local-mode")
            {
                c.Response.StatusCode = 204;
                return;
            }
            if (path == "/ready")
            {
                await next();
                return;
            }
            // Assets with no per-user content skip the session lookup and its SQL round trip.
            // no-cache keeps browsers revalidating (cheap 304s via ETag) so upgrades are picked up.
            if (PublicAsset(path))
            {
                if (get)
                    c.Response.Headers.CacheControl = "no-cache";
                await next();
                return;
            }
            c.Response.Headers.CacheControl = "no-store";
            if (!get && !post)
            {
                c.Response.StatusCode = 405;
                return;
            }
            try
            {
                await using var db = new AccountStore();
                await db.Open(post);
                var actor = await db.Who(c.Request.Cookies[Cookie]);
                if (actor != null)
                    c.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, actor.Id.ToString()), new Claim(ClaimTypes.Name, actor.Name)], "Local"));
                if (!Path.HasExtension(path) || path is "/index.html" or "/switch-account.html" or "/county.aspx" or "/help.html" or "/help.js" or "/help-content.js")
                    c.Items["appearance"] = await Appearance.Load(db);
                IResult? response;
                if (path is "/setup" or "/login")
                    response = await Access(c, db, path == "/setup", post);
                else if (actor == null)
                    response = path.EndsWith(".aspx", StringComparison.OrdinalIgnoreCase) ? Results.Unauthorized() : Results.Redirect("/login");
                else if (path is "/account" or "/switch-account.html" or "/logout" or "/password")
                    response = await Personal(c, db, actor, path, post);
                else if (actor.MustChange)
                    response = path.EndsWith(".aspx") ? Error(403, "Change your temporary password first.") : Results.Redirect("/password");
                else if (path.StartsWith("/admin/", StringComparison.Ordinal))
                    response = actor.Can("users.manage") ? (path == "/admin/settings" ? await Settings(c, db, actor, post) : await Admin(c, db, actor, path, post)) : Error(403, "User management permission required.");
                else if (path.StartsWith("/test", StringComparison.OrdinalIgnoreCase) || path == "/permissions.aspx")
                    response = Error(404, "Use Account > Users.");
                else if (path == "/schedule-view.aspx")
                    response = actor.Can("projects.view") ? await ScheduleView(c, db, actor, post) : Results.StatusCode(403);
                else if (path == "/meeting.aspx")
                    response = await Meeting(c, db, actor, post);
                else if (path == "/team.aspx")
                    response = await Team(c, db, actor, post);
                else if (path == "/help-feedback.aspx")
                    response = await HelpFeedback(c, db, actor, post);
                else if (path.EndsWith(".aspx", StringComparison.OrdinalIgnoreCase))
                    response = await Workspace(c, db, actor, path, post);
                else if (path is "/" or "/index.html")
                {
                    if (!actor.Can("projects.view"))
                        response = Results.Redirect("/account");
                    else
                    {
                        string html = await File.ReadAllTextAsync(Path.Combine(app.Environment.WebRootPath, "index.html"));
                        html = RenderWorkspace(c, html, actor);
                        response = Results.Content(html, "text/html; charset=utf-8");
                    }
                }
                else if (get && path == "/workspace.js")
                {
                    // Adjusted per user, so it is served here (with no-store) rather than as a static file.
                    if (!actor.Can("projects.view"))
                        response = Error(403, "View projects permission required.");
                    else
                    {
                        var js = await File.ReadAllTextAsync(Path.Combine(app.Environment.WebRootPath, "workspace.js"));
                        response = Results.Content(AdaptScript(js, actor), "text/javascript; charset=utf-8");
                    }
                }
                else if (get && path is ("/help.html" or "/help.js" or "/help-content.js"))
                {
                    var asset = await File.ReadAllTextAsync(Path.Combine(app.Environment.WebRootPath, path[1..]));
                    bool html = path.EndsWith(".html");
                    var label = html ? E(Brand(c).Label) : string.Concat(Brand(c).Label.Select(ch => "\\u" + ((int)ch).ToString("x4")));

                    if (path == "/help.js")
                        asset = asset.Replace("a.title+' | Help Center'", "a.title+' | Help Center | " + label + "'");
                    response = Results.Content(asset, html ? "text/html; charset=utf-8" : "text/javascript; charset=utf-8");
                }
                else if (path == "/planner.js" && !actor.Can("planner.access"))
                    response = Error(403, "Planner access required.");
                else
                    response = post ? Results.StatusCode(405) : null;
                await db.Tx.CommitAsync();
                if (response == null)
                    await next();
                else
                    await response.ExecuteAsync(c);
            }
            catch (AntiforgeryValidationException) { await Error(400, "Reload the form and try again.").ExecuteAsync(c); }
            catch (BadHttpRequestException ex) when (!c.Response.HasStarted) { c.Response.StatusCode = ex.StatusCode; }
            catch (SqlException ex) when (path is "/team.aspx" or "/meeting.aspx" or "/planner.aspx")
            {
                // Errors raised by the stored procedures: unknown or archived project or task, a time
                // entry already reviewed, a project, task, schedule or review that changed meanwhile, a
                // Planner card that was removed, or a meeting group that is no longer available.
                c.Response.StatusCode = ex.Number switch
                {
                    50001 or 50002 => 400,
                    50003 or 50004 or 50005 or 50432 => 409,
                    50301 => 404,
                    50431 => 403,
                    _ => 503
                };
            }
            catch (SqlException ex) when (path == "/schedule-view.aspx")
            {
                c.Response.StatusCode = ex.Number switch
                {
                    50427 => 422,
                    50424 => 412,
                    50420 or 2601 or 2627 => 409,
                    _ => 503
                };
            }
            catch (SqlException ex) { var duplicate = ex.Number is 2627 or 2601; if (path == "/admin/users" && duplicate) { await AdminError(c, 409, "That username is in use.").ExecuteAsync(c); return; } await Error(duplicate ? 409 : 503, duplicate ? "That username is in use." : "Database unavailable. Check the account migration and SQL service.").ExecuteAsync(c); }
        });
    }
    internal static IResult SigninView(HttpContext c, bool setup, string message = "", int status = 200)
    {
        string fields = Field("username", "Username") + (setup ? Field("full", "Full name") + Field("email", "Email", "email") : "") + Field("password", "Password", "password") + (setup ? Field("confirm", "Confirm password", "password") : "");
        return Page(c, setup ? "Create administrator account" : "Sign in", LoginFields(c, fields, setup ? "Create administrator" : "Sign in", message), status);
    }
    static async Task<IResult> Access(HttpContext c, AccountStore db, bool setup, bool post)
    {
        bool enrolled = (int)(await db.One("SELECT CASE WHEN EXISTS(SELECT 1 FROM localid.Bootstrap) OR EXISTS(SELECT 1 FROM localid.Person) THEN 1 ELSE 0 END"))! == 1;
        if (setup == enrolled)
            return setup ? Results.NotFound() : Results.Redirect("/setup");
        if (!post)
            return SigninView(c, setup);
        await c.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(c);
        var f = await c.Request.ReadFormAsync();
        string name = AccountName.Normalize(f["username"].ToString(), Environment.GetEnvironmentVariable("ACCOUNT_DOMAIN")), pw = f["password"].ToString();
        if (setup)
        {
            string full = f["full"].ToString().Trim(), email = f["email"].ToString().Trim();
            if (!Profile(name, full, email) || !LocalPassword.Valid(pw) || pw != f["confirm"])
                return SigninView(c, true, "Check username, name, email and matching passwords (12–128 characters).", 400);
            await db.Run("INSERT localid.Bootstrap(Id) VALUES(1); INSERT localid.Person(Username,FullName,Email,Hash,Role) VALUES(@p0,@p1,@p2,@p3,'Administrator')", name, full, email, LocalPassword.Hash(pw));
            await db.Audit(name, "administrator-created", name);
            return Results.Redirect("/login");
        }
        var found = await db.Rows("SELECT Id,Hash,Enabled,MustChange,CASE WHEN LockedUntil>SYSUTCDATETIME() THEN 1 ELSE 0 END FROM localid.Person WHERE Username=@p0", name.Length <= 64 ? name : "");
        // Always run one Argon2 verification so unknown, disabled and locked accounts
        // take as long to reject as a wrong password and cannot be told apart by timing.
        bool eligible = found.Count > 0 && (bool)found[0][2] && (int)found[0][4] == 0;
        bool verified = LocalPassword.Verify(eligible ? (string)found[0][1] : LocalPassword.Decoy, pw);
        if (!eligible || !verified)
        {
            if (found.Count > 0 && (int)found[0][4] == 0)
                await db.Run("UPDATE localid.Person SET Failures=CASE WHEN Failures>=4 THEN 0 ELSE Failures+1 END,LockedUntil=CASE WHEN Failures>=4 THEN DATEADD(minute,15,SYSUTCDATETIME()) END WHERE Id=@p0", found[0][0]);
            await db.Audit(name[..Math.Min(name.Length, 64)], "login-failed", "");
            return SigninView(c, false, "Sign-in failed. Check your credentials or try again later.", 401);
        }
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        var id = found[0][0];
        await db.Run("DELETE FROM localid.Session WHERE Expires<=SYSUTCDATETIME() OR Token=@p2; UPDATE localid.Person SET Failures=0,LockedUntil=NULL,LastLoginUtc=SYSUTCDATETIME() WHERE Id=@p0; INSERT localid.Session VALUES(@p1,@p0,DATEADD(hour,4,SYSUTCDATETIME()))", id, AccountStore.TokenHash(token), AccountStore.TokenHash(c.Request.Cookies[Cookie] ?? ""));
        await db.Audit(name, "login-success", "");
        c.Response.Cookies.Append(Cookie, token, Options());
        return Results.Redirect((bool)found[0][3] ? "/password" : "/");
    }
    static async Task<IResult> Personal(HttpContext c, AccountStore db, LocalActor user, string path, bool post)
    {
        if (post)
        {
            await c.RequestServices.GetRequiredService<IAntiforgery>().ValidateRequestAsync(c);
            if (path == "/logout")
            {
                await db.Run("DELETE localid.Session WHERE Token=@p0", AccountStore.TokenHash(c.Request.Cookies[Cookie]!));
                await db.Audit(user.Name, "logout", "");
                c.Response.Cookies.Delete(Cookie, Options());
                return Results.Redirect("/login");
            }
            if (path != "/password")
                return Results.StatusCode(405);
            var f = await c.Request.ReadFormAsync();
            string pw = f["password"].ToString();
            if (!LocalPassword.Valid(pw) || pw != f["confirm"] || pw == f["old"])
                return PasswordError(c, 400, "Choose a different matching password of 12–128 characters.");
            var hash = (string)(await db.One("SELECT Hash FROM localid.Person WHERE Id=@p0", user.Id))!;
            if (!LocalPassword.Verify(hash, f["old"].ToString()))
                return PasswordError(c, 403, "Current password was incorrect.");
            await db.Run("UPDATE localid.Person SET Hash=@p1,MustChange=0,Revision=NEWID() WHERE Id=@p0; DELETE localid.Session WHERE Person=@p0", user.Id, LocalPassword.Hash(pw));
            await db.Audit(user.Name, "password-changed", "");
            return Results.Redirect("/login");
        }
        return PersonalView(c, user, path);
    }
    internal static IResult PersonalView(HttpContext c, LocalActor user, string path)
    {
        if (path == "/password")
            return Page(c, "Change my password", Form(c, Field("old", "Current password", "password") + Field("password", "New password", "password") + Field("confirm", "Confirm password", "password"), "Change password"));
        return Page(c, "Account", "<p>" + E(user.Name) + " · " + E(user.Role) + "</p><p><a href='/'>Workspace</a> · <a href='/password'>Change my password</a>" + (user.Can("users.manage") ? " · <a href='/admin/users'>Manage users</a>" : "") + "</p>" + Form(c, "", "Sign out", "/logout"));
    }
}
