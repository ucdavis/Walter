using server.core.Services;

namespace server.tests.Services;

public sealed class SupplyProductSearchTests
{
    [Fact]
    public void Uses_all_keywords_as_the_base_for_a_new_search()
    {
        var search = Assert.IsType<SupplyProductSearch>(SupplyProductSearch.Parse("  cotton seeds  "));
        Assert.Equal("cotton seeds", search.Keywords);
        Assert.Equal(search.Keywords, search.BaseQuery);
        Assert.Empty(search.ExtraWords);
    }

    [Theory]
    [InlineData("", null)]
    [InlineData("potatoes", "  ")]
    [InlineData("seed\0s", null)]
    [InlineData("cotton seeds", "cotton\0")]
    [InlineData("seeds Fibermax", "cotton seeds")]
    public void Rejects_invalid_keywords_or_unrelated_base(string query, string? baseQuery) =>
        Assert.Null(SupplyProductSearch.Parse(query, baseQuery));

    [Theory]
    [InlineData("potatoes", "potato")]
    [InlineData("potato", "potatoes")]
    [InlineData("batteries", "battery")]
    [InlineData("battery", "batteries")]
    [InlineData("boxes", "box")]
    [InlineData("brush", "brushes")]
    [InlineData("gloves", "glove")]
    [InlineData("ziploc", "zip-locked")]
    public void Generates_whole_word_alternatives(string query, string expected) =>
        Assert.Contains(expected, SupplyProductSearch.Variants(query));

    [Theory]
    [InlineData("Ziploc bags sterile", "zip-lock bags", "sterile")]
    [InlineData("horse feed Fibermax", "horse feed", "fibermax")]
    public void Separates_added_item_words_from_the_original_query(string query, string baseQuery, string addedWord)
    {
        var search = Assert.IsType<SupplyProductSearch>(SupplyProductSearch.Parse(query, baseQuery));
        Assert.Equal([addedWord], search.ExtraWords);
        Assert.Equal(baseQuery, search.BaseQuery);
    }
}
