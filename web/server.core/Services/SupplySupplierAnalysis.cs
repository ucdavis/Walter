using System.Text.RegularExpressions;
using Dapper;

namespace server.core.Services;

public sealed record SupplierResolution(SupplySupplier? Match, IReadOnlyList<SupplySupplier> Choices);
public sealed record SupplierExample(int SourceRowId, string? CategoryCode, string? CategoryName, decimal Amount, string Field, string Fragment);

public sealed partial class DatamartService
{
    /// <summary>Resolves an exact identity or a unique name fragment. Similar spelling only suggests candidates.</summary>
    public async Task<SupplierResolution> ResolveSupplySupplierAsync(string query, CancellationToken ct, bool suggestSimilarNames = true)
    {
        var suppliers = await ExecuteQueryAsync<SupplySupplier>("""
            SELECT SupplierNumber, MIN(Supplier) Supplier FROM dbo.SupplyChainPurchaseLine
            GROUP BY SupplierNumber ORDER BY MIN(Supplier), SupplierNumber
            """, ct: ct);
        var resolution = ResolveSupplierName(query, suppliers);
        if (resolution.Match != null) return resolution;
        if (resolution.Choices.Count > 0)
        {
            // Initials can identify several suppliers. Require independent corroboration and no competing mention.
            if (resolution.Choices.Count < 20 && Regex.IsMatch(query, "^[A-Za-z]{2,5}$")
                && resolution.Choices.All(s => Initials(Words(s.Supplier)) == query.ToUpperInvariant()))
            {
                var hits = await ExecuteQueryAsync<InitialHits>("""
                    SELECT SupplierNumber, COUNT(DISTINCT SourceRowId) MatchedRows,
                        COUNT(DISTINCT CONVERT(nvarchar(500), Description)) DistinctDescriptions
                    FROM dbo.SupplyChainPurchaseLine
                    CROSS APPLY (VALUES (ItemDescription), (PoDescription)) evidence(Description)
                    WHERE SupplierNumber IN @numbers
                        AND CONCAT(N' ', Description, N' ') COLLATE Latin1_General_100_CI_AS LIKE @pattern
                    GROUP BY SupplierNumber
                    """, new { numbers = resolution.Choices.Select(s => s.SupplierNumber).ToArray(),
                        pattern = $"%[^a-z0-9]{query}[^a-z0-9]%" }, ct: ct);
                if (hits is [{ MatchedRows: >= 2, DistinctDescriptions: >= 2 } hit])
                    return new(resolution.Choices.Single(s => s.SupplierNumber == hit.SupplierNumber), []);
            }
            return resolution;
        }
        return suggestSimilarNames ? new(null, await SearchSupplySuppliersAsync(query, ct)) : resolution;
    }

    /// <summary>Uses matching purchase lines to distinguish suppliers that share the requested name.</summary>
    public async Task<SupplierResolution> ResolveProductSupplierAsync(string name, SupplyProductSearch search, CancellationToken ct)
    {
        var resolution = await ResolveSupplySupplierAsync(name, ct, suggestSimilarNames: false);
        // Product evidence cannot establish that a loosely similar name identifies the requested supplier.
        if (resolution.Match == null && resolution.Choices.Count == 0)
            return new(null, await SearchSupplySuppliersAsync(name, ct));
        // A full candidate page may omit another match. Ask for a more specific name in that case.
        if (resolution.Match != null || resolution.Choices.Count >= 20) return resolution;

        var parameters = new DynamicParameters(new { supplierNumbers = resolution.Choices.Select(s => s.SupplierNumber).ToArray() });
        var sql = PurchaseSearchSql(search, parameters, supplierOnly: false, candidateSuppliersOnly: true)
            + " SELECT DISTINCT SupplierNumber FROM #Selected";
        var numbers = await ExecuteQueryAsync<string>(sql, parameters, ct: ct);
        var choices = resolution.Choices.Where(s => numbers.Contains(s.SupplierNumber)).ToList();
        return choices.Count switch {
            0 => resolution,
            1 => new(choices[0], []),
            _ => new(null, choices)
        };
    }

    private sealed record InitialHits(string SupplierNumber, int MatchedRows, int DistinctDescriptions);

    public static SupplierResolution ResolveSupplierName(string query, IEnumerable<SupplySupplier> suppliers)
    {
        var key = Compact(query);
        if (key.Length == 0) return new(null, []);
        var names = suppliers.Select(s => (Supplier: s, Words: Words(s.Supplier))).ToList();
        var exactId = names.FirstOrDefault(n => n.Supplier.SupplierNumber == query).Supplier;
        if (exactId != null) return new(exactId, []);
        var exact = names.Where(n => string.Concat(n.Words) == key).Select(n => n.Supplier).ToList();
        if (exact.Count > 0) return Resolve(exact);
        var queryWords = Words(query);
        // A complete word sequence avoids binding a short name to an unrelated substring.
        var phrase = " " + string.Join(" ", queryWords) + " ";
        var matches = names.Where(n => (" " + string.Join(" ", n.Words) + " ").Contains(phrase)
            || (key.Length >= 3 && Initials(n.Words) == key)).Select(n => n.Supplier).ToList();
        return Resolve(matches);

        static SupplierResolution Resolve(List<SupplySupplier> matches) =>
            matches.Count == 1 ? new(matches[0], []) : new(null, matches.Take(20).ToList());
    }

    private static string Compact(string value) => string.Concat(Words(value));
    private static string[] Words(string value) => Regex.Split(value.Trim().ToUpperInvariant(), @"[^\p{L}\p{Nd}]+")
            .Where(w => w.Length > 0).ToArray();
    private static string Initials(string[] words)
    {
        var end = words.Length;
        while (end > 1 && words[end - 1] is "INC" or "LLC" or "LTD" or "LP" or "CO" or "CORP" or "COMPANY"
                or "CORPORATION" or "INCORPORATED" or "LIMITED") end--;
        return string.Concat(words.Take(end).Select(w => w[0]));
    }

    /// <summary>Samples distinct item and PO fragments across categories. Repeated invoice references rank last.</summary>
    public async Task<IReadOnlyList<SupplierExample>> GetSupplierExamplesAsync(string supplierNumber, CancellationToken ct)
    {
        var candidates = await ExecuteQueryAsync<SupplierExample>("""
            WITH Fragments AS (
                SELECT SourceRowId, CategoryCode, CategoryName, Amount, Field,
                    CAST(LEFT(Description, 160) AS nvarchar(160)) Fragment,
                    CASE WHEN Description LIKE '%invoice%' THEN 1 ELSE 0 END Invoice
                FROM dbo.SupplyChainPurchaseLine
                CROSS APPLY (VALUES ('item', TRIM(ItemDescription)), ('PO', TRIM(PoDescription))) d(Field, Description)
                WHERE SupplierNumber = @supplierNumber AND LEN(Description) >= 5
                    AND Description NOT LIKE '%@%.%' AND Description NOT LIKE '%https://%'
            ), DistinctRows AS (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY CategoryCode, Fragment ORDER BY SourceRowId, Field) DuplicateRank
                FROM Fragments
            ), Ranked AS (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY CategoryCode ORDER BY Invoice, LEN(Fragment) DESC, SourceRowId, Field) ExampleRank
                FROM DistinctRows WHERE DuplicateRank = 1
            )
            SELECT TOP (160) SourceRowId, CategoryCode, CategoryName, Amount, Field, Fragment FROM Ranked
            ORDER BY ExampleRank, Invoice, ABS(Amount) DESC, CategoryCode, SourceRowId, Field
            """, new { supplierNumber }, ct: ct);
        var examples = new List<SupplierExample>();
        var sampledRows = new HashSet<int>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var invoiceTails = candidates.Select(c => InvoiceTail(c.Fragment))
            .Where(t => t != null && Regex.IsMatch(t, @"^[A-Z]{2,}(?: [A-Z]{2,}){1,2}$", RegexOptions.IgnoreCase))
            .OfType<string>().Distinct(StringComparer.OrdinalIgnoreCase).OrderByDescending(t => t.Length).ToList();
        foreach (var candidate in candidates)
        {
            var fragment = SupplierFragment(candidate.Fragment, invoiceTails);
            if (fragment == null || sampledRows.Contains(candidate.SourceRowId) || !seen.Add(fragment)) continue;
            sampledRows.Add(candidate.SourceRowId);
            examples.Add(candidate with { Fragment = fragment });
            if (examples.Count == 12) break;
        }
        return examples;
    }

    private static string? InvoiceTail(string text)
    {
        var match = Regex.Match(text, @"\binvoice\s*#?\s*\d+\s+(.+)$", RegexOptions.IgnoreCase);
        return match.Success ? match.Groups[1].Value.Trim() : null;
    }

    /// <summary>Only use invoice text after a descriptive separator or a repeated standalone prefix.</summary>
    internal static string? SupplierFragment(string text, IReadOnlyList<string> invoiceTails)
    {
        var fragment = Regex.Replace(text, @"\s+", " ").Trim();
        if (fragment.Contains("invoice", StringComparison.OrdinalIgnoreCase))
        {
            if (InvoiceTail(fragment) is not { } tail) return null;
            var slash = tail.LastIndexOf('/');
            if (slash >= 0) fragment = tail[(slash + 1)..];
            else
            {
                var prefix = invoiceTails.FirstOrDefault(t => tail.StartsWith(t + " ", StringComparison.OrdinalIgnoreCase));
                if (prefix == null || invoiceTails.Contains(tail, StringComparer.OrdinalIgnoreCase)) return null;
                fragment = tail[prefix.Length..];
            }
            fragment = Regex.Replace(fragment, @"[-#]\w*\d\w*.*$|\s*\*+.*$|\s+credit(?:\s|$).*$", "", RegexOptions.IgnoreCase).Trim();
            // An isolated invoice or department tag cannot identify a purchased product.
            if (!Regex.IsMatch(fragment, @"\p{L}{2,}\s+\p{L}{2,}")) return null;
        }
        fragment = Regex.Replace(fragment, @"^[A-Z0-9]{3,}-[A-Z0-9]{4,}\s+-\s+", "");
        return SupplyEvidenceSearch.ItemSnippet(fragment);
    }

    public async Task<SupplyLine?> GetSupplierEvidenceRowAsync(string supplierNumber, int rowId, CancellationToken ct) =>
        (await ExecuteQueryAsync<SupplyLine>("""
            SELECT SourceRowId, PoDescription, ItemDescription, CategoryCode, CategoryName, Amount
            FROM dbo.SupplyChainPurchaseLine WHERE SupplierNumber = @supplierNumber AND SourceRowId = @rowId
            """, new { supplierNumber, rowId }, ct: ct)).SingleOrDefault();
}
