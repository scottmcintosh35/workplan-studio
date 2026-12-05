// Domain-qualified spellings are optional login aliases for local password accounts.
static class AccountName
{
    public static string Normalize(string input, string? domain)
    {
        var name = input.Trim();
        int separator = name.IndexOf('\\');
        if (separator < 0)
            return name;
        if (separator == 0 || string.IsNullOrWhiteSpace(domain) ||
            !name[..separator].Equals(domain.Trim(), StringComparison.OrdinalIgnoreCase) ||
            name.LastIndexOf('\\') != separator)
            return "";
        return name[(separator + 1)..];
    }
}
