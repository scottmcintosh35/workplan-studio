using System.Data;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Data.SqlClient;

static partial class LocalAccounts
{
    const int ArchiveLimit = 4_000_000;
    const int SignatureSize = 32;

    internal static byte[] SignArchive(JsonObject envelope, byte[] key)
    {
        using var output = new MemoryStream();
        output.Write(new byte[SignatureSize]);
        using (var gzip = new GZipStream(output, CompressionLevel.Optimal, true))
            JsonSerializer.Serialize(gzip, envelope);
        var bytes = output.ToArray();
        HMACSHA256.HashData(key, bytes.AsSpan(SignatureSize), bytes.AsSpan(0, SignatureSize));
        return bytes;
    }

    internal static JsonObject? OpenArchive(byte[] bytes, byte[] key)
    {
        if (bytes.Length <= SignatureSize || bytes.Length > ArchiveLimit)
            return null;
        var expected = HMACSHA256.HashData(key, bytes.AsSpan(SignatureSize));
        if (!CryptographicOperations.FixedTimeEquals(expected, bytes.AsSpan(0, SignatureSize)))
            return null;
        using var input = new MemoryStream(bytes, SignatureSize, bytes.Length - SignatureSize, false);
        using var gzip = new GZipStream(input, CompressionMode.Decompress);
        return JsonNode.Parse(gzip) as JsonObject;
    }

    static void ProjectArchive(JsonObject envelope, LocalActor actor)
    {
        var project = envelope["project"]!.AsObject();
        envelope.Remove("project");
        var temporary = new JsonArray(project);
        WorkspaceAccess.Project(temporary, actor);
        temporary.Clear();
        envelope["project"] = project;
    }

    static async Task<IResult> Archive(HttpContext c, AccountStore db, LocalActor actor, bool post)
    {
        int project = 0;
        if (post)
        {
            if (!actor.Can("projects.create") || c.Request.Headers["X-Meridian"] != "archive")
                return Results.StatusCode(403);
            if (c.Request.ContentLength is > ArchiveLimit or <= SignatureSize)
                return Results.BadRequest();
        }
        else if (!int.TryParse(c.Request.Query["project"], out project) || project < 1)
            return Results.BadRequest();
        using var cmd = new SqlCommand("dbo.MeridianArchiveSource", db.Db, db.Tx) { CommandType = CommandType.StoredProcedure };
        cmd.Parameters.Add("@project", SqlDbType.Int).Value = project;
        byte[] key;
        using (var reader = await cmd.ExecuteReaderAsync())
        {
            if (!await reader.ReadAsync())
                return Results.StatusCode(503);
            key = (byte[])reader[0];
            if (!post)
            {
                if (!await reader.NextResultAsync() || !await reader.ReadAsync())
                    return Results.NotFound();
                var data = JsonNode.Parse(reader.GetString(0))!.AsObject();
                if ((data["key"]?.ToString() ?? "original-" + (project - 1)) != c.Request.Query["key"])
                    return Results.Conflict();
                var refs = new JsonObject();
                if (await reader.NextResultAsync())
                    while (await reader.ReadAsync())
                        refs[reader[0].ToString()!] = reader.GetString(1);
                var envelope = new JsonObject { ["version"] = 1, ["source"] = project, ["references"] = refs, ["project"] = data };
                ProjectArchive(envelope, actor);
                byte[] bytes = SignArchive(envelope, key);
                return bytes.Length > ArchiveLimit ? Results.StatusCode(413) : Results.File(bytes, "application/octet-stream", "Project.meridian");
            }
        }
        using var buffer = new MemoryStream();
        byte[] chunk = new byte[65536];
        int n;
        while ((n = await c.Request.Body.ReadAsync(chunk)) > 0)
        {
            if (buffer.Length + n > ArchiveLimit)
                return Results.BadRequest();
            buffer.Write(chunk, 0, n);
        }
        try
        {
            var envelope = OpenArchive(buffer.ToArray(), key);
            if (envelope?["project"] is not JsonObject)
                return Results.BadRequest();
            ProjectArchive(envelope, actor);
            return Results.Json(envelope);
        }
        catch (InvalidDataException) { return Results.BadRequest(); }
        catch (JsonException) { return Results.BadRequest(); }
    }
}
