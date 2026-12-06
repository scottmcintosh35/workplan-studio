using System.Text.RegularExpressions;

static partial class LocalAccounts
{
    // Help topic ids are short lowercase slugs (see web/help-content.js); dbo.HelpRating.Topic is varchar(90).
    [GeneratedRegex("^[a-z0-9][a-z0-9-]{0,89}$")]
    private static partial Regex HelpTopic();

    // "Was this helpful?" ratings in the Help Center. Any signed-in account may rate an article once
    // (a new vote replaces the old one); account administrators can review the totals.
    static async Task<IResult> HelpFeedback(HttpContext c, AccountStore db, LocalActor actor, bool post)
    {
        string op = c.Request.Query["op"].ToString();
        bool admin = actor.Can("users.manage");
        if (op == "summary" && !post)
        {
            if (!admin)
                return Error(403, "User management permission required.");
            var rows = await db.Rows("EXEC dbo.CountyHelpSummary");
            return Results.Json(rows.Select(r => new { topic = (string)r[0], yes = (int)r[1], no = (int)r[2] }));
        }
        if (op != "rating")
            return Results.BadRequest();
        string topic = c.Request.Query["topic"].ToString();
        if (!HelpTopic().IsMatch(topic))
            return Results.BadRequest();
        object? vote = null;
        if (post)
        {
            if (c.Request.Headers["X-Meridian"] != "help")
                return Results.StatusCode(403);
            var f = await c.Request.ReadFormAsync();
            vote = f["vote"].ToString() switch
            {
                "yes" => true,
                "no" => false,
                _ => null
            };
            if (vote == null)
                return Results.BadRequest();
        }
        var saved = await db.One("EXEC dbo.CountyHelpRating @topic=@p0,@sid=@p1,@vote=@p2", topic, actor.Id.ToString(), vote);
        return Results.Json(new
        {
            vote = saved is bool helpful ? (helpful ? "yes" : "no") : null,
            admin
        });
    }
}
