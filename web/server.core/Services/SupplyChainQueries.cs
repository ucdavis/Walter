using System.Text.Json.Serialization;
using Dapper;
using Microsoft.Data.SqlClient;

namespace server.core.Services;

public sealed record SupplySupplier(string SupplierNumber, string Supplier);
public sealed record SupplyCategory(string? CategoryCode, string? CategoryName, int LineCount, decimal Amount);
public sealed record SupplySummary(string SupplierNumber, string Supplier, int LineCount, decimal Amount,
    IReadOnlyList<SupplyCategory> Categories);
public sealed record SupplyLine(int SourceRowId, string? PoDescription, string? ItemDescription,
    string? CategoryCode, string? CategoryName, decimal Amount);

public sealed record SupplyMatchedCategories(IReadOnlyList<SupplyCategory> Categories, int LineCount, decimal Amount);

public sealed record SupplyLineSearch(IReadOnlyList<SupplyLine> Lines, int LineCount, decimal Amount, int Page, int PageSize);

public sealed record SupplyItemSupplier(string SupplierNumber, string Supplier, int LineCount, decimal Amount,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ExampleItemDescription,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ExampleCategoryName);
public sealed record SupplyItemSuppliers(IReadOnlyList<SupplyItemSupplier> Suppliers, int SupplierCount,
    int LineCount, decimal Amount, int Page, int PageSize, IReadOnlyList<SupplyCategory> Categories, decimal? LeaderDifference);

public sealed partial class DatamartService
{
    /// <summary>Searches supplier identities. Matches exact IDs first, then normalized names and ordered characters.</summary>
    public Task<IReadOnlyList<SupplySupplier>> SearchSupplySuppliersAsync(string query, CancellationToken ct)
    {
        var normalized = string.Concat(query.Where(char.IsLetterOrDigit));
        var fuzzy = "%" + string.Join("%", normalized.ToCharArray()) + "%";
        return ExecuteQueryAsync<SupplySupplier>("""
            WITH Suppliers AS (
                SELECT SupplierNumber, MIN(Supplier) Supplier FROM dbo.SupplyChainPurchaseLine GROUP BY SupplierNumber
            ), Names AS (
                SELECT *, REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(Supplier, ' ', ''), '.', ''), '-', ''), ',', ''), '&', '') Normalized
                FROM Suppliers
            ), Ranked AS (
                SELECT SupplierNumber, Supplier,
                       CASE WHEN SupplierNumber = @query THEN 0 WHEN Normalized = @normalized THEN 1
                            WHEN Normalized LIKE @normalized + '%' THEN 2
                            WHEN CHARINDEX(@normalized, Normalized) > 0 THEN 3 ELSE 4 END AS MatchRank
                FROM Names
                WHERE SupplierNumber = @query OR (@normalized <> '' AND Normalized LIKE @fuzzy)
            ), Matches AS (
                SELECT *, MIN(MatchRank) OVER () AS BestRank FROM Ranked
            )
            SELECT TOP (20) SupplierNumber, Supplier FROM Matches
            WHERE MatchRank = 0 OR (BestRank > 0 AND (MatchRank < 4 OR BestRank = 4))
            ORDER BY MatchRank, LEN(Supplier), Supplier, SupplierNumber
            """, new { query, normalized, fuzzy }, ct: ct);
    }

    /// <summary>Computes supplier and category totals in SQL against the same set of purchase lines.</summary>
    public async Task<SupplySummary?> GetSupplySummaryAsync(string supplierNumber, CancellationToken ct)
    {
        var groups = await ExecuteQueryAsync<SupplyGroup>("""
            SELECT CAST(GROUPING(CategoryCode) AS bit) IsTotal, MIN(Supplier) Supplier, CategoryCode,
                   MIN(CategoryName) CategoryName, COUNT(*) LineCount, SUM(Amount) Amount
            FROM dbo.SupplyChainPurchaseLine WHERE SupplierNumber = @supplierNumber
            GROUP BY GROUPING SETS ((CategoryCode), ()) HAVING COUNT(*) > 0
            ORDER BY SUM(Amount) DESC, CategoryCode
            """, new { supplierNumber }, ct: ct);
        var total = groups.SingleOrDefault(row => row.IsTotal);
        return total is null ? null : new(supplierNumber, total.Supplier, total.LineCount, total.Amount,
            groups.Where(row => !row.IsTotal).Select(row =>
                new SupplyCategory(row.CategoryCode, row.CategoryName, row.LineCount, row.Amount)).ToList());
    }

    private sealed record SupplyGroup(bool IsTotal, string Supplier, string? CategoryCode, string? CategoryName,
        int LineCount, decimal Amount);

    public const int SupplyPageSize = 25;

    /// <summary>Uses source worksheet row order so duplicate purchase lines retain distinct positions on each page.</summary>
    public Task<IReadOnlyList<SupplyLine>> GetSupplyLinesAsync(string supplierNumber, string? categoryCode,
        bool uncategorized, int page, CancellationToken ct) =>
        ExecuteQueryAsync<SupplyLine>("""
            SELECT SourceRowId, PoDescription, ItemDescription, CategoryCode, CategoryName, Amount
            FROM dbo.SupplyChainPurchaseLine
            WHERE SupplierNumber = @supplierNumber AND
                ((@uncategorized = 1 AND CategoryCode IS NULL) OR
                 (@uncategorized = 0 AND (@categoryCode IS NULL OR CategoryCode = @categoryCode)))
            ORDER BY SourceRowId OFFSET @offset ROWS FETCH NEXT @size ROWS ONLY
            """, new { supplierNumber, categoryCode, uncategorized, offset = ((long)page - 1) * SupplyPageSize,
                size = SupplyPageSize }, ct: ct);

    /// <summary>Searches item and category keywords within the selected supplier and category. Totals include every matching line and credit.</summary>
    public async Task<SupplyLineSearch> SearchSupplyLinesAsync(string supplierNumber, string? categoryCode,
        bool uncategorized, SupplyProductSearch search, int page, CancellationToken ct)
    {
        var parameters = new DynamicParameters(new { supplierNumber, categoryCode, uncategorized,
            offset = ((long)page - 1) * SupplyPageSize, size = SupplyPageSize });
        var sql = PurchaseSearchSql(search, parameters, supplierOnly: true) + """
            SELECT COUNT(*) LineCount, COALESCE(SUM(Amount), 0) Amount FROM #Selected;
            SELECT SourceRowId, PoDescription, ItemDescription, CategoryCode, CategoryName, Amount FROM #Selected
            ORDER BY SourceRowId OFFSET @offset ROWS FETCH NEXT @size ROWS ONLY;
            """;
        return await _retry.ExecuteAsync(async token =>
        {
            await using var connection = new SqlConnection(_connectionString);
            await connection.OpenAsync(token);
            var command = new CommandDefinition(sql, parameters, commandTimeout: 60, cancellationToken: token);
            await using var grid = await connection.QueryMultipleAsync(command);
            var totals = await grid.ReadSingleAsync<SupplySearchTotal>();
            var lines = (await grid.ReadAsync<SupplyLine>()).AsList();
            return new SupplyLineSearch(lines, totals.LineCount, totals.Amount, page, SupplyPageSize);
        }, ct);
    }

    /// <summary>Totals the recorded categories across every purchase line in the active keyword search.</summary>
    public async Task<SupplyMatchedCategories> GetMatchedCategoriesAsync(SupplyProductSearch search, string? supplierNumber,
        string? categoryCode, bool uncategorized, CancellationToken ct)
    {
        var parameters = new DynamicParameters(new { supplierNumber, categoryCode, uncategorized });
        var sql = PurchaseSearchSql(search, parameters, supplierOnly: supplierNumber is not null) + $"""
            SELECT CAST(GROUPING(CategoryCode) AS bit) IsTotal, CategoryCode, MIN(CategoryName) CategoryName,
                   COUNT(*) LineCount, COALESCE(SUM(Amount), 0) Amount
            FROM #Selected WHERE {CategoryFilter}
            GROUP BY GROUPING SETS ((CategoryCode), ())
            ORDER BY IsTotal DESC, LineCount DESC, Amount DESC, CategoryCode;
            """;
        var groups = await ExecuteQueryAsync<MatchedCategoryGroup>(sql, parameters, ct: ct);
        var total = groups.SingleOrDefault(row => row.IsTotal);
        if (total is null) return new([], 0, 0m);
        var categories = groups.Where(row => !row.IsTotal)
            .Select(row => new SupplyCategory(row.CategoryCode, row.CategoryName, row.LineCount, row.Amount)).ToList();
        return new(categories, total.LineCount, total.Amount);
    }

    private sealed record MatchedCategoryGroup(bool IsTotal, string? CategoryCode, string? CategoryName,
        int LineCount, decimal Amount);

    private const int ItemSupplierPageSize = 10;

    /// <summary>Ranks all suppliers by the net amount of matching item lines, including credits.</summary>
    public async Task<SupplyItemSuppliers> FindItemSuppliersAsync(SupplyProductSearch search, string? categoryCode, bool uncategorized,
        int page, CancellationToken ct)
    {
        var parameters = new DynamicParameters(new { categoryCode, uncategorized, offset = ((long)page - 1) * ItemSupplierPageSize,
            size = ItemSupplierPageSize });
        var sql = PurchaseSearchSql(search, parameters, supplierOnly: false) + $"""
            WITH Examples AS (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY SupplierNumber ORDER BY MatchRank,
                    CASE WHEN NULLIF(TRIM(ItemDescription), N'') IS NULL THEN 1 ELSE 0 END, SourceRowId) ExampleRank
                FROM #Selected WHERE {CategoryFilter}
            )
            SELECT SupplierNumber, MIN(Supplier) Supplier, COUNT(*) LineCount, SUM(Amount) Amount,
                   MAX(CASE WHEN ExampleRank = 1 THEN CAST(NULLIF(TRIM(ItemDescription), N'') AS nvarchar(240)) END) ExampleItemDescription,
                   MAX(CASE WHEN ExampleRank = 1 AND MatchRank = 1 THEN CategoryName END) ExampleCategoryName
            INTO #Suppliers FROM Examples GROUP BY SupplierNumber;
            WITH Ranked AS (
                SELECT LineCount, CAST(Amount AS decimal(32,2)) Amount, ROW_NUMBER() OVER (ORDER BY Amount DESC, SupplierNumber) Position
                FROM #Suppliers
            )
            SELECT COUNT(*) SupplierCount, COALESCE(SUM(LineCount), 0) LineCount, COALESCE(SUM(Amount), 0) Amount,
                   MAX(CASE WHEN Position = 1 THEN Amount END) - MAX(CASE WHEN Position = 2 THEN Amount END) LeaderDifference
            FROM Ranked;
            SELECT CategoryCode, MIN(CategoryName) CategoryName, COUNT(*) LineCount, SUM(Amount) Amount
            FROM #Selected GROUP BY CategoryCode ORDER BY MIN(CategoryName), CategoryCode;
            SELECT SupplierNumber, Supplier, LineCount, Amount, ExampleItemDescription, ExampleCategoryName FROM #Suppliers
            ORDER BY Amount DESC, SupplierNumber OFFSET @offset ROWS FETCH NEXT @size ROWS ONLY;
            """;
        return await _retry.ExecuteAsync(async token =>
        {
            await using var connection = new SqlConnection(_connectionString);
            await connection.OpenAsync(token);
            var command = new CommandDefinition(sql, parameters, commandTimeout: 60, cancellationToken: token);
            await using var grid = await connection.QueryMultipleAsync(command);
            var totals = await grid.ReadSingleAsync<ItemSupplierTotals>();
            var categories = (await grid.ReadAsync<SupplyCategory>()).AsList();
            var suppliers = (await grid.ReadAsync<SupplyItemSupplier>()).AsList();
            return new SupplyItemSuppliers(suppliers, totals.SupplierCount, totals.LineCount, totals.Amount,
                page, ItemSupplierPageSize, categories, totals.LeaderDifference);
        }, ct);
    }

    private sealed record ItemSupplierTotals(int SupplierCount, int LineCount, decimal Amount, decimal? LeaderDifference);

    private const string CategoryFilter = """
        ((@uncategorized = 1 AND CategoryCode IS NULL) OR
         (@uncategorized = 0 AND (@categoryCode IS NULL OR CategoryCode = @categoryCode)))
        """;

    private static string HasWord(string column, string parameter) =>
        $"CONCAT(N' ', {column}, N' ') COLLATE Latin1_General_100_CI_AS LIKE {parameter} ESCAPE N'~'";

    private static string EscapeLike(string term) =>
        term.Replace("~", "~~").Replace("%", "~%").Replace("_", "~_").Replace("[", "~[");

    // Every inflection contains this prefix, so the cheaper substring filter can safely run first.
    private static string CommonVariantPrefix(string term)
    {
        var variants = SupplyProductSearch.Variants(term);
        var prefix = variants[0];
        while (!variants.All(word => word.StartsWith(prefix, StringComparison.Ordinal))) prefix = prefix[..^1];
        return prefix;
    }

    private static string PurchaseSearchSql(SupplyProductSearch search, DynamicParameters parameters, bool supplierOnly,
        bool candidateSuppliersOnly = false, string additionalFilter = "1=1")
    {
        var index = 0;
        List<string[]> WordGroups(IEnumerable<string> terms)
        {
            var groups = new List<string[]>();
            foreach (var term in terms)
            {
                var names = new List<string>();
                foreach (var word in SupplyProductSearch.Variants(term))
                {
                    var name = $"word{index++}";
                    parameters.Add(name, $"%[^a-z0-9]{EscapeLike(word)}[^a-z0-9]%");
                    names.Add("@" + name);
                }
                groups.Add(names.ToArray());
            }
            return groups;
        }

        static string Matches(List<string[]> groups, string column) => string.Join(" AND ", groups.Select(group =>
            "(" + string.Join(" OR ", group.Select(name => HasWord(column, name))) + ")"));

        var terms = SupplyProductSearch.Terms(search.BaseQuery);
        var baseGroups = WordGroups(terms);
        var extraGroups = WordGroups(search.ExtraWords);
        var extraFilter = extraGroups.Count == 0 ? "" : Matches(extraGroups, "ItemDescription") + " AND ";
        var prefixes = terms.Select(CommonVariantPrefix);
        parameters.Add("prefix", "%" + EscapeLike(prefixes.MaxBy(value => value.Length)!) + "%");
        var supplierFilter = supplierOnly ? $"SupplierNumber = @supplierNumber AND {CategoryFilter} AND " : "";
        if (candidateSuppliersOnly) supplierFilter += "SupplierNumber IN @supplierNumbers AND ";
        var poColumn = supplierOnly ? "PoDescription, " : "";

        return $"""
            SET NOCOUNT ON;
            SELECT SourceRowId, SupplierNumber, Supplier, ItemDescription, {poColumn}CategoryCode, CategoryName, Amount, MatchRank
            INTO #Selected FROM dbo.SupplyChainPurchaseLine
            CROSS APPLY (VALUES (CASE
                WHEN {Matches(baseGroups, "ItemDescription")} THEN 0
                WHEN {Matches(baseGroups, "CategoryName")} THEN 1
            END)) AS evidence(MatchRank)
            WHERE {supplierFilter} {extraFilter} {additionalFilter} AND
                (ItemDescription COLLATE Latin1_General_100_CI_AS LIKE @prefix ESCAPE N'~' OR
                 CategoryName COLLATE Latin1_General_100_CI_AS LIKE @prefix ESCAPE N'~')
                AND MatchRank IS NOT NULL
            OPTION (RECOMPILE);
            """;
    }

    private sealed record SupplySearchTotal(int LineCount, decimal Amount);
}
