using Microsoft.Extensions.Options;
using server.core.Services;

namespace server.tests.Services;

public sealed class SupplyPurchaseCalculationTests
{
    private static readonly SupplyCalculationRequest Summary = new("summary", "amount", 5);
    private static readonly DatamartService Db = new(Options.Create(new DatamartOptions { ConnectionString = "unused" }));

    [Fact]
    public async Task Rejects_invalid_scope_or_ranking_before_opening_sql()
    {
        foreach (var request in new[] {
            Summary,
            Summary with { SupplierNumber = "" },
            Summary with { GroupBy = "supplier", ExcludedSupplierNumbers = ["100"] },
            Summary with { CategoryCode = "A", ExcludedSupplierNumbers = [""] },
            Summary with { CategoryCode = "A", ExcludedSupplierNumbers = [null!] },
            Summary with { CategoryCode = "A", ExcludedSupplierNumbers = Enumerable.Repeat("100", 13).ToArray() },
            Summary with { MinAmount = 10, ExcludeTerms = ["red"] },
            Summary with { BaseQuery = "bags", SourceRowIds = [] },
            Summary with { Query = "bags", BaseQuery = "brackets" },
            Summary with { Uncategorized = true, CategoryCode = "A" },
            Summary with { SourceRowIds = [0] },
            Summary with { SourceRowIds = [1, 1] },
            Summary with { SourceRowIds = Enumerable.Range(1, 41).ToArray() },
            Summary with { Uncategorized = true, MinAmount = 2, MaxAmount = -2 },
            Summary with { CategoryCode = "A", IncludeTerms = [""] },
            Summary with { CategoryCode = "A", ExcludeTerms = [null!] },
            Summary with { CategoryCode = "A", GroupBy = "line", OrderBy = "lineCount" },
            Summary with { CategoryCode = "A", Limit = 11 },
        })
            Assert.Null(await Db.CalculatePurchasesAsync(request, default));
    }

    [Fact]
    public async Task Empty_accepted_set_stays_empty_with_product_and_supplier_filters()
    {
        var result = Assert.IsType<SupplyCalculationResult>(await Db.CalculatePurchasesAsync(
            Summary with { SourceRowIds = [], Query = "bags", SupplierNumber = "100", GroupBy = "supplier",
                ExcludedSupplierNumbers = ["200"] }, default));
        Assert.Equal(0, result.LineCount);
        Assert.Equal(0m, result.Amount);
        Assert.Null(result.AverageAmount);
        Assert.Empty(result.Suppliers);
        Assert.Empty(result.Groups);
        Assert.Empty(result.Lines);
    }
}
