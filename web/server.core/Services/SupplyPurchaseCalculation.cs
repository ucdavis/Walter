using System.Text.Json.Serialization;
using Dapper;
using Microsoft.Data.SqlClient;

namespace server.core.Services;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SupplyCalculationRequest(string GroupBy, string OrderBy, int Limit,
    string? Query = null, string? BaseQuery = null, string? SupplierNumber = null,
    string? CategoryCode = null, bool Uncategorized = false, int[]? SourceRowIds = null,
    decimal? MinAmount = null, decimal? MaxAmount = null, bool MinInclusive = true, bool MaxInclusive = true,
    string[]? IncludeTerms = null, string[]? ExcludeTerms = null, string[]? ExcludedSupplierNumbers = null)
{
    internal bool IsValid(SupplyProductSearch? search)
    {
        static bool ValidText(string value) => !string.IsNullOrWhiteSpace(value) && value.Length <= 100 && !value.Contains('\0');
        static bool ValidTerms(string[]? terms) => terms is null || terms.Length <= 12 && terms.All(term => term is not null && ValidText(term));
        return GroupBy is "summary" or "category" or "line" or "supplier" && OrderBy is "amount" or "lineCount" &&
            (GroupBy != "line" || OrderBy == "amount") && Limit is >= 1 and <= 10 &&
            (Query is null && BaseQuery is null || search is not null) &&
            (SupplierNumber is null || ValidText(SupplierNumber)) &&
            (CategoryCode is null || ValidText(CategoryCode) && !Uncategorized) &&
            (SourceRowIds is null || SourceRowIds.Length <= 40 && SourceRowIds.All(id => id > 0) &&
                SourceRowIds.Distinct().Count() == SourceRowIds.Length) &&
            (search is not null || SupplierNumber is not null || CategoryCode is not null || Uncategorized || SourceRowIds is not null) &&
            !(MinAmount > MaxAmount) &&
            ValidTerms(IncludeTerms) && ValidTerms(ExcludeTerms) && ValidTerms(ExcludedSupplierNumbers);
    }
}

public sealed record SupplyCalculationLine(int SourceRowId, string SupplierNumber, string Supplier,
    string? CategoryCode, string? CategoryName, string? ItemDescription, decimal Amount);
public sealed record SupplyCalculationSupplier(string SupplierNumber, string Supplier, int LineCount, decimal Amount);
public sealed record SupplyCalculationResult(int LineCount, decimal Amount, decimal? AverageAmount,
    IReadOnlyList<SupplyCategory> Groups, IReadOnlyList<SupplyCalculationLine> Lines,
    IReadOnlyList<SupplyCalculationSupplier> Suppliers);

public sealed partial class DatamartService
{
    private sealed record CalculationTotals(int LineCount, decimal Amount, decimal? AverageAmount);

    /// <summary>Computes totals over all scoped lines, including credits, before limiting ranked output.</summary>
    public async Task<SupplyCalculationResult?> CalculatePurchasesAsync(SupplyCalculationRequest request, CancellationToken ct)
    {
        var search = SupplyProductSearch.Parse(request.Query, request.BaseQuery);
        if (!request.IsValid(search)) return null;
        if (request.SourceRowIds is { Length: 0 }) return new(0, 0, null, [], [], []);

        var parameters = new DynamicParameters(new { supplierNumber = request.SupplierNumber, categoryCode = request.CategoryCode,
            uncategorized = request.Uncategorized, limit = request.Limit, minAmount = request.MinAmount, maxAmount = request.MaxAmount });
        var filters = new List<string> { CategoryFilter };
        if (request.SupplierNumber is not null) filters.Add("SupplierNumber = @supplierNumber");
        if (request.ExcludedSupplierNumbers is { Length: > 0 })
        {
            parameters.Add("excludedSupplierNumbers", request.ExcludedSupplierNumbers);
            filters.Add("SupplierNumber NOT IN @excludedSupplierNumbers");
        }
        if (request.SourceRowIds is not null)
        {
            parameters.Add("ids", request.SourceRowIds);
            filters.Add("SourceRowId IN @ids");
        }
        if (request.MinAmount.HasValue) filters.Add(request.MinInclusive ? "Amount >= @minAmount" : "Amount > @minAmount");
        if (request.MaxAmount.HasValue) filters.Add(request.MaxInclusive ? "Amount <= @maxAmount" : "Amount < @maxAmount");

        int index = 0;
        // Each included phrase must match. A match on any excluded phrase removes the line.
        string ItemMatches(string phrase)
        {
            // Keep the phrase ordered and inflect the last word, e.g. "freezer bag" or "freezer bags".
            var words = phrase.Trim().ToLowerInvariant().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
            var prefix = words.Length == 1 ? "" : string.Join(" ", words[..^1]) + " ";
            var patterns = new List<string>();
            foreach (var variant in SupplyProductSearch.Variants(words[^1]))
            {
                var name = $"itemWord{index++}";
                parameters.Add(name, $"%[^a-z0-9]{EscapeLike(prefix + variant)}[^a-z0-9]%");
                patterns.Add(HasWord("ItemDescription", "@" + name));
            }
            return "(" + string.Join(" OR ", patterns) + ")";
        }
        filters.AddRange((request.IncludeTerms ?? []).Select(ItemMatches));
        filters.AddRange((request.ExcludeTerms ?? []).Select(term => "NOT " + ItemMatches(term)));
        var predicate = string.Join(" AND ", filters);
        var sql = search is not null
            ? PurchaseSearchSql(search, parameters, supplierOnly: false, additionalFilter: predicate)
            : $"""
                SELECT SourceRowId, SupplierNumber, Supplier, CategoryCode, CategoryName, ItemDescription, Amount
                INTO #Selected FROM dbo.SupplyChainPurchaseLine WHERE {predicate};
                """;
        sql += """
            SELECT COUNT(*) LineCount, COALESCE(SUM(Amount), 0) Amount, AVG(Amount) AverageAmount FROM #Selected;
            """;
        string order = request.OrderBy == "amount" ? "Amount DESC, LineCount DESC" : "LineCount DESC, Amount DESC";
        if (request.GroupBy == "supplier")
            sql += $"""
                SELECT TOP (@limit) SupplierNumber, MIN(Supplier) Supplier, COUNT(*) LineCount, SUM(Amount) Amount
                FROM #Selected GROUP BY SupplierNumber ORDER BY {order}, SupplierNumber;
                """;
        if (request.GroupBy == "category")
        {
            sql += $"""
                SELECT TOP (@limit) CategoryCode, MIN(CategoryName) CategoryName, COUNT(*) LineCount, SUM(Amount) Amount
                FROM #Selected GROUP BY CategoryCode ORDER BY {order}, CategoryCode;
                """;
        }
        if (request.GroupBy == "line")
            sql += """
                SELECT TOP (@limit) SourceRowId, SupplierNumber, Supplier, CategoryCode, CategoryName,
                    CAST(ItemDescription AS nvarchar(240)) ItemDescription, Amount
                FROM #Selected ORDER BY Amount DESC, SourceRowId;
                """;

        return await _retry.ExecuteAsync(async token =>
        {
            await using var connection = new SqlConnection(_connectionString);
            await connection.OpenAsync(token);
            await using var grid = await connection.QueryMultipleAsync(new CommandDefinition(sql, parameters,
                commandTimeout: 60, cancellationToken: token));
            var totals = await grid.ReadSingleAsync<CalculationTotals>();
            List<SupplyCategory> groups = request.GroupBy == "category" ? (await grid.ReadAsync<SupplyCategory>()).AsList() : [];
            List<SupplyCalculationLine> lines = request.GroupBy == "line" ? (await grid.ReadAsync<SupplyCalculationLine>())
                .Select(line => line with { ItemDescription = SupplyEvidenceSearch.ItemSnippet(line.ItemDescription) }).ToList() : [];
            List<SupplyCalculationSupplier> suppliers = request.GroupBy == "supplier" ? (await grid.ReadAsync<SupplyCalculationSupplier>()).AsList() : [];
            return new SupplyCalculationResult(totals.LineCount, totals.Amount, totals.AverageAmount, groups, lines, suppliers);
        }, ct);
    }
}
