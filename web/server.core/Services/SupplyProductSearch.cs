using System.Text.RegularExpressions;

namespace server.core.Services;

public sealed record SupplyProductSearch
{
    public string Keywords { get; }
    public string BaseQuery { get; }
    internal string[] ExtraWords => Terms(Keywords).Except(Terms(BaseQuery)).ToArray();

    private SupplyProductSearch(string keywords, string baseQuery) => (Keywords, BaseQuery) = (keywords, baseQuery);

    /// <summary>All base words must match the item description or category name. Refinements must add their words to the item description.</summary>
    public static SupplyProductSearch? Parse(string? query, string? baseQuery = null)
    {
        if (string.IsNullOrWhiteSpace(query) || query.Length > 100 || query.Contains('\0')) return null;
        baseQuery ??= query;
        if (string.IsNullOrWhiteSpace(baseQuery) || baseQuery.Length > 100 || baseQuery.Contains('\0') ||
            Terms(baseQuery).Except(Terms(query)).Any()) return null;
        return new(query.Trim(), baseQuery.Trim());
    }

    internal static string[] Terms(string query) =>
        Regex.Replace(query, @"\bzip[\s-]*loc(?:k(?:ed)?)?\b", "ziploc", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)
            .ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries).Distinct().ToArray();

    internal static string[] Variants(string term)
    {
        if (term == "ziploc")
            return ["ziploc", "ziplock", "zip loc", "zip lock", "zip-loc", "zip-lock", "ziplocked", "zip locked", "zip-locked"];
        if (term.Length <= 2 || !term.All(char.IsLetter)) return [term];

        if (term.EndsWith("ies", StringComparison.Ordinal) && term.Length > 3)
            return [term, term[..^3] + "y", term[..^1]];
        if (term.EndsWith("oes", StringComparison.Ordinal))
            return term.Length <= 5 ? [term, term[..^1], term[..^2]] : [term, term[..^2]];
        if (Regex.IsMatch(term, "(?:ch|sh|x|ss|zz)es$")) return [term, term[..^2]];
        if (term.EndsWith('s') && !term.EndsWith("ss", StringComparison.Ordinal))
            return [term, term[..^1]];
        if (term.EndsWith('y') && !"aeiou".Contains(term[^2])) return [term, term[..^1] + "ies"];
        if (term.EndsWith('o')) return [term, term + "es", term + "s"];
        return [term, term + (Regex.IsMatch(term, "(?:ch|sh|x|ss|zz)$") ? "es" : "s")];
    }
}
