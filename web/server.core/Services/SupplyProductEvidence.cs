using System.Text.RegularExpressions;
using Dapper;

namespace server.core.Services;

public sealed record SupplyEvidenceLine(int SourceRowId, string SupplierNumber, string Supplier, string? ItemEvidence,
    string? CategoryCode, string? CategoryName, decimal Amount);
public sealed record SupplyProductEvidence(int CandidateLineCount, IReadOnlyList<SupplyEvidenceLine> Lines);

public sealed class SupplyEvidenceSearch
{
    internal IReadOnlyList<string[]> Alternatives { get; }
    internal string[] Refinement { get; }
    private SupplyEvidenceSearch(List<string[]> alternatives, string[] refinement) =>
        (Alternatives, Refinement) = (alternatives, refinement);

    public static SupplyEvidenceSearch? Parse(string[]? terms, string? refinement)
    {
        if (terms is not { Length: >= 1 and <= 8 }) return null;
        var alternatives = new List<string[]>();
        foreach (var phrase in terms)
        {
            if (Words(phrase) is not { } words) return null;
            if (!alternatives.Any(existing => existing.SequenceEqual(words))) alternatives.Add(words);
        }
        var extra = refinement is null ? [] : Words(refinement);
        return extra is null ? null : new(alternatives, extra);
    }

    private static string[]? Words(string? phrase)
    {
        if (string.IsNullOrWhiteSpace(phrase) || phrase.Length > 100 || phrase.Contains('\0')) return null;
        var words = SupplyProductSearch.Terms(Regex.Replace(phrase, @"[^\p{L}\p{Nd}]+", " "));
        return words.Length is >= 1 and <= 6 ? words : null;
    }

    // Replacement-order boilerplate can precede the only description of the goods.
    private static readonly Regex ReplacementOrderPrefix = new(
        @"^\s*(?:create|replace|replacing|reissue|convert|transfer)\b.{0,90}?\b(?:p\.?o\.?|purchase order)\s*#?\s*[A-Z-]*\d{4,}\s*",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);

    // Contact details and purchasing references commonly follow the actual product name.
    private static readonly Regex AdministrativeSuffix = new(
        @"\b(?:ship to|deliver to|requested by|requested for|prepared for|billing address|shipping address|invoice detail|attention|attn|e-?mail|telephone|phone|fax)\b"
        + @"|\bcontact(?:\s*:|\s+(?:person|info(?:rmation)?|name|details)\b|\s+\S+(?:\s+\S+)?\s+(?:at|via)\b)"
        + @"|\b(?:p\.?o\.?|purchase\s+order|quote|invoice|requisition|contract|account)\s*(?:(?:number|no\.?)\s*|[#:]\s*)?[A-Z-]*\d"
        + @"|\b(?:UCD|PR)\d{6,}\b|\S+@\S+|https?://|(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.NonBacktracking);

    /// <summary>Limits model-visible item text and drops the suffix beginning with a contact or purchasing reference.</summary>
    internal static string? ItemSnippet(string? item)
    {
        if (string.IsNullOrWhiteSpace(item)) return null;
        item = ReplacementOrderPrefix.Replace(item, "");
        var stop = AdministrativeSuffix.Match(item);
        var text = stop.Success ? item[..stop.Index] : item;
        text = Regex.Replace(text, @"\s+", " ").Trim().TrimEnd(',', ';', '-', ':').TrimEnd();
        return text.Length == 0 ? null : text[..Math.Min(180, text.Length)];
    }
}

public sealed partial class DatamartService
{
    private sealed record EvidenceRow(int SourceRowId, string SupplierNumber, string Supplier, string? ItemDescription,
        string? CategoryCode, string? CategoryName, decimal Amount, int CandidateLineCount);

    /// <summary>Counts distinct candidate purchase lines and samples evidence across terms, suppliers and categories.</summary>
    public async Task<SupplyProductEvidence> GetProductEvidenceAsync(SupplyEvidenceSearch search, string? supplierNumber,
        string? categoryCode, bool uncategorized, CancellationToken ct, string? excludeSupplierNumber = null)
    {
        var parameters = new DynamicParameters(new { supplierNumber, excludeSupplierNumber, categoryCode, uncategorized });
        var wordIndex = 0;
        string[] WordPatterns(string term) => SupplyProductSearch.Variants(term).Select(variant =>
        {
            var name = $"word{wordIndex++}";
            parameters.Add(name, $"%[^a-z0-9]{EscapeLike(variant)}[^a-z0-9]%");
            return "@" + name;
        }).ToArray();

        static string Matches(string column, string[][] words) => string.Join(" AND ", words.Select(patterns =>
            "(" + string.Join(" OR ", patterns.Select(pattern => HasWord(column, pattern))) + ")"));

        var patternsByWord = new Dictionary<string, string[]>();
        var filters = new List<string>();
        var matches = new List<string>();
        foreach (var terms in search.Alternatives)
        {
            foreach (var term in terms)
                if (!patternsByWord.ContainsKey(term)) patternsByWord.Add(term, WordPatterns(term));
            var words = terms.Select(term => patternsByWord[term]).ToArray();
            var index = matches.Count;
            matches.Add($"({index}, {words.Length}, CASE WHEN {Matches("ItemDescription", words)} THEN 0 " +
                $"WHEN {Matches("CategoryName", words)} THEN 1 END)");
            var prefix = terms.Select(CommonVariantPrefix).MaxBy(stem => stem.Length)!;
            parameters.Add($"prefix{index}", "%" + EscapeLike(prefix) + "%");
            filters.AddRange(new[] { "ItemDescription", "CategoryName" }.Select(column =>
                $"{column} COLLATE Latin1_General_100_CI_AS LIKE @prefix{index} ESCAPE N'~'"));
        }
        var refinement = search.Refinement.Length == 0 ? "" :
            "AND " + Matches("ItemDescription", search.Refinement.Select(WordPatterns).ToArray());

        var partialWords = patternsByWord.Where(pair => pair.Key.Length >= 3).Take(12).Select((pair, index) =>
            $"({index}, CASE WHEN {Matches("c.ItemDescription", [pair.Value])} " +
            $"AND NOT ({Matches("c.CategoryName", [pair.Value])}) THEN 1 ELSE 0 END)").ToArray();

        // Materialize the inexpensive substring filter once before running boundary checks on the survivors.
        var sql = $"""
            SET NOCOUNT ON;
            SELECT SourceRowId, SupplierNumber, Supplier, ItemDescription, CategoryCode, CategoryName, Amount
            INTO #Possible FROM dbo.SupplyChainPurchaseLine
            WHERE (@supplierNumber IS NULL OR SupplierNumber = @supplierNumber)
                AND (@excludeSupplierNumber IS NULL OR SupplierNumber <> @excludeSupplierNumber) AND {CategoryFilter}
                AND ({string.Join(" OR ", filters)}) {refinement}
            OPTION (RECOMPILE);

            SELECT p.SourceRowId, p.SupplierNumber, p.Supplier, LEFT(p.ItemDescription, 512) ItemDescription,
                p.CategoryCode, p.CategoryName, p.Amount, m.Alternative, m.MatchRank, m.OriginalRank
            INTO #Candidates FROM #Possible p CROSS APPLY (
                SELECT TOP (1) Alternative, MatchRank,
                    MIN(CASE WHEN Alternative = 0 THEN MatchRank END) OVER () OriginalRank
                FROM (VALUES {string.Join(", ", matches)}) v(Alternative, WordCount, MatchRank)
                WHERE MatchRank IS NOT NULL ORDER BY MatchRank, WordCount DESC, Alternative
            ) m;

            -- Reserve one informative line for each leading supplier of the original phrase.
            -- Rank on net spend across all its matches before choosing one representative.
            WITH Leaders AS (
                SELECT TOP (10) SupplierNumber FROM #Candidates WHERE OriginalRank IS NOT NULL
                GROUP BY SupplierNumber ORDER BY SUM(Amount) DESC, SupplierNumber
            ), Ranked AS (
                SELECT c.SourceRowId, ROW_NUMBER() OVER (PARTITION BY c.SupplierNumber ORDER BY
                    CASE WHEN NULLIF(TRIM(c.ItemDescription), N'') IS NULL THEN 1 ELSE 0 END,
                    c.Amount DESC, c.OriginalRank, c.SourceRowId) Position
                FROM #Candidates c JOIN Leaders l ON l.SupplierNumber = c.SupplierNumber
                WHERE c.OriginalRank IS NOT NULL
            )
            SELECT SourceRowId INTO #Representatives FROM Ranked WHERE Position = 1;

            WITH Items AS (
                SELECT c.*, CASE WHEN r.SourceRowId IS NULL THEN 1 ELSE 0 END SamplePriority,
                    ROW_NUMBER() OVER (PARTITION BY SupplierNumber, CategoryCode, LEFT(TRIM(ItemDescription), 180)
                        ORDER BY CASE WHEN r.SourceRowId IS NULL THEN 1 ELSE 0 END, MatchRank, c.SourceRowId) ItemRow
                FROM #Candidates c LEFT JOIN #Representatives r ON r.SourceRowId = c.SourceRowId
            ), Categories AS (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY Alternative, SupplierNumber, CategoryCode
                    ORDER BY ItemRow, MatchRank, SourceRowId) CategoryRow
                FROM Items
            ), Suppliers AS (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY Alternative, SupplierNumber
                    ORDER BY ItemRow, MatchRank, CategoryRow, SourceRowId) SupplierRow
                FROM Categories
            ), Alternatives AS (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY Alternative
                    ORDER BY ItemRow, SupplierRow, MatchRank, SourceRowId) AlternativeRow
                FROM Suppliers
            )
            -- Keep every leader and direct item example, except when an alternative matched
            -- item text that merely repeats its category title.
            SELECT TOP (40) SourceRowId, OriginalRank, SupplierNumber,
                CASE WHEN SamplePriority = 1 AND (MatchRank > 0 OR (COALESCE(OriginalRank, 3) > 0 AND
                    CHARINDEX(NULLIF(TRIM(ItemDescription), N''), CategoryName) > 0)) THEN 1 ELSE 0 END Replaceable,
                ROW_NUMBER() OVER (ORDER BY SamplePriority, ItemRow, AlternativeRow, MatchRank, Alternative, SourceRowId) Position
            INTO #Sample FROM Alternatives ORDER BY Position;

            DECLARE @candidateCount int = (SELECT COUNT(*) FROM #Candidates);
            {ExploreIndirectItemsSql(partialWords)}

            SELECT c.SourceRowId, c.SupplierNumber, c.Supplier, c.ItemDescription, c.CategoryCode, c.CategoryName,
                c.Amount, @candidateCount CandidateLineCount
            FROM #Sample s JOIN #Candidates c ON c.SourceRowId = s.SourceRowId ORDER BY s.Position;
            """;
        var rows = await ExecuteQueryAsync<EvidenceRow>(sql, parameters, ct: ct);
        return new(rows.FirstOrDefault()?.CandidateLineCount ?? 0, rows.Select(r => new SupplyEvidenceLine(r.SourceRowId,
            r.SupplierNumber, r.Supplier, SupplyEvidenceSearch.ItemSnippet(r.ItemDescription),
            r.CategoryCode, r.CategoryName, r.Amount)).ToArray());
    }

    /// <summary>Looks for item evidence at suppliers missing a direct original-phrase example.</summary>
    private static string ExploreIndirectItemsSql(string[] partialWords) => partialWords.Length == 0 ? "" : $"""
        IF @candidateCount BETWEEN 41 AND 2000 AND EXISTS (SELECT 1 FROM #Sample WHERE Replaceable = 1)
        BEGIN
            -- An item can use different wording from the category that qualified its purchase line.
            -- Give at most two indirect lines a second look in the categories with the most direct evidence.
            WITH DirectCategories AS (
                SELECT TOP (2) CategoryCode FROM #Candidates WHERE OriginalRank = 0 AND CategoryCode IS NOT NULL
                GROUP BY CategoryCode ORDER BY COUNT(*) DESC, CategoryCode
            ), ItemWords AS (
                SELECT c.SourceRowId, c.SupplierNumber, c.Amount, w.WordId,
                    COUNT(*) OVER (PARTITION BY w.WordId) Frequency
                FROM #Candidates c JOIN DirectCategories d ON c.CategoryCode = d.CategoryCode
                CROSS APPLY (VALUES {string.Join(", ", partialWords)}) w(WordId, InItem)
                WHERE c.MatchRank > 0 AND w.InItem = 1
            ), Suppliers AS (
                SELECT w.*, ROW_NUMBER() OVER (PARTITION BY SupplierNumber ORDER BY Frequency, Amount DESC,
                    SourceRowId, WordId) SupplierPosition
                FROM ItemWords w WHERE NOT EXISTS (SELECT 1 FROM #Sample s WHERE s.SourceRowId = w.SourceRowId
                    OR (s.SupplierNumber = w.SupplierNumber AND s.OriginalRank = 0))
            ), Additional AS (
                SELECT TOP (2) SourceRowId, ROW_NUMBER() OVER (ORDER BY Frequency, SourceRowId) Slot
                FROM Suppliers WHERE SupplierPosition = 1 ORDER BY Slot
            ), Replaceable AS (
                SELECT Position, ROW_NUMBER() OVER (ORDER BY Position DESC) Slot
                FROM #Sample WHERE Replaceable = 1
            )
            UPDATE s SET SourceRowId = a.SourceRowId FROM #Sample s
            JOIN Replaceable r ON r.Position = s.Position JOIN Additional a ON a.Slot = r.Slot;
        END;
        """;

}
