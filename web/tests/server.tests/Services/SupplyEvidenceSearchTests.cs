using server.core.Services;

namespace server.tests.Services;

public sealed class SupplyEvidenceSearchTests
{
    [Fact]
    public void Splits_punctuation_and_deduplicates_alternatives()
    {
        var search = Assert.IsType<SupplyEvidenceSearch>(
            SupplyEvidenceSearch.Parse(["hose, reel", "HOSE-reel", "winding/drum"], "metal [coated]"));
        Assert.Equal(2, search.Alternatives.Count);
        Assert.Equal(["hose", "reel"], search.Alternatives[0]);
        Assert.Equal(["winding", "drum"], search.Alternatives[1]);
        Assert.Equal(["metal", "coated"], search.Refinement);
    }

    [Fact]
    public void Rejects_empty_terms_and_excessive_work()
    {
        Assert.Null(SupplyEvidenceSearch.Parse([], null));
        Assert.Null(SupplyEvidenceSearch.Parse(["___ % ~ ["], null));
        Assert.Null(SupplyEvidenceSearch.Parse(["a b c d e f g"], null));
        Assert.Null(SupplyEvidenceSearch.Parse(Enumerable.Repeat("term", 9).ToArray(), null));
        Assert.Null(SupplyEvidenceSearch.Parse(["paper"], new string('a', 101)));
    }

    [Theory]
    [InlineData("Filter cartridge, PO #SO123456", "Filter cartridge")]
    [InlineData("Filter cartridge - Contact Jane at 530-555-9999", "Filter cartridge")]
    [InlineData("Email procurement@example.org", null)]
    [InlineData("Repairs UCD12345678", "Repairs")]
    [InlineData("CREATE A PO IN AE TO REPLACE OPEN KFS PO# UCD1234567 Filter pump, contact: Jane", "Filter pump")]
    [InlineData("Contact lens solution", "Contact lens solution")]
    [InlineData("12 units\n  steel hose", "12 units steel hose")]
    public void Limits_item_text_at_purchasing_and_contact_details(string item, string? expected) =>
        Assert.Equal(expected, SupplyEvidenceSearch.ItemSnippet(item));
}
