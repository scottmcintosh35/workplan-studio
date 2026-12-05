using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Microsoft.Data.SqlClient;

// Stores data-protection key XML in localid.DataProtectionKey. The framework reads it rarely
// (it caches the key ring), so the synchronous calls this interface requires are acceptable.
sealed class DataProtectionStore : IXmlRepository
{
    public IReadOnlyCollection<XElement> GetAllElements()
    {
        using var db = new SqlConnection(PlannerDatabase.Connect(false));
        db.Open();
        using var cmd = new SqlCommand("SELECT Xml FROM localid.DataProtectionKey ORDER BY Id", db);
        using var reader = cmd.ExecuteReader();
        var keys = new List<XElement>();
        while (reader.Read())
            keys.Add(XElement.Parse(reader.GetString(0)));
        return keys;
    }

    public void StoreElement(XElement element, string friendlyName)
    {
        using var db = new SqlConnection(PlannerDatabase.Connect(false));
        db.Open();
        using var cmd = new SqlCommand("INSERT localid.DataProtectionKey(FriendlyName,Xml) VALUES(@name,@xml)", db);
        cmd.Parameters.AddWithValue("@name", (object?)friendlyName ?? DBNull.Value);
        cmd.Parameters.AddWithValue("@xml", element.ToString(SaveOptions.DisableFormatting));
        cmd.ExecuteNonQuery();
    }
}
