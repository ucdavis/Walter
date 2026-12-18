using server.core.Services;

namespace server.tests.Services;

public sealed class SupplySupplierAnalysisTests
{
    private static readonly SupplySupplier[] Suppliers = [
        new("12", "Example Manufacturing Inc"), new("13", "Example Web Services Inc"),
        new("14", "Enterprise Water Supply LLC"), new("15", "Webbing Inc")
    ];

    [Theory]
    [InlineData("12", "12")]
    [InlineData("example manufacturing, inc.", "12")]
    [InlineData("Manufacturing", "12")]
    [InlineData("Web", "13")]
    public void Accepts_exact_id_name_or_unambiguous_whole_words(string query, string expected) =>
        Assert.Equal(expected, DatamartService.ResolveSupplierName(query, Suppliers).Match?.SupplierNumber);

    [Theory]
    [InlineData("Example", 2)]
    [InlineData("EWS", 2)]
    [InlineData("Manufact", 0)]
    [InlineData("***", 0)]
    public void Does_not_select_ambiguous_or_weak_names(string query, int count)
    {
        var result = DatamartService.ResolveSupplierName(query, Suppliers);
        Assert.Null(result.Match);
        Assert.Equal(count, result.Choices.Count);
    }

    [Theory]
    [InlineData("Invoice #123456 Sample Recipient", null)]
    [InlineData("Invoice #123456 Another Recipient", null)]
    [InlineData("Invoice #123456 Sample Recipient Water heater", "Water heater")]
    [InlineData("Invoice #123456 Dept/Tools", null)]
    [InlineData("Invoice #123456 Dept/Heating supplies", "Heating supplies")]
    [InlineData("Office supplies, contact Purchasing at 530-555-9999", "Office supplies")]
    public void Keeps_product_fragments_and_drops_invoice_headers(string text, string? expected) =>
        Assert.Equal(expected, DatamartService.SupplierFragment(text, ["Sample Recipient"]));
}
