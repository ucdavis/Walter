using FluentAssertions;
using server.core.Services;

namespace server.tests.Services;

public sealed class SqlLikeTests
{
    [Theory]
    [InlineData("smith", "smith")]
    [InlineData("50%", @"50\%")]
    [InlineData("a_b", @"a\_b")]
    [InlineData("[x]", @"\[x]")]
    [InlineData(@"a\b", @"a\\b")]
    public void Escape_escapes_like_wildcards(string input, string expected) =>
        SqlLike.Escape(input).Should().Be(expected);
}
