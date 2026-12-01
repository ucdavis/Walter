using System.Text.Json.Nodes;
using UCDavis.CaesAi.AppSdk;

namespace Server.Assistant;

public static class PortfolioToolManifest
{
    public const string GetMyPortfolio = "get_my_portfolio";

    public static IReadOnlyList<ApplicationToolManifest> Build() =>
    [
        new(
            GetMyPortfolio,
            "Returns the signed-in user's active projects where they are principal investigator or project manager, " +
            "one row per project with dates, sponsor, and budget, expenses, commitments, and balance in US dollars, " +
            "plus totals across all of them. Takes no arguments and always covers only the signed-in user.",
            CaesAiToolExecution.Server,
            CaesAiToolRisk.Read,
            false,
            CaesAiJsonSchema.Object(new JsonObject()),
            PortfolioDataSchema(),
            new ToolPresentation("walter-portfolio", "Your projects")),
    ];

    private static JsonObject NullableString() => new() { ["type"] = CaesAiJsonSchema.NullableTypes("string") };

    private static JsonObject Number() => new() { ["type"] = "number" };

    private static JsonObject Totals() => CaesAiJsonSchema.Object(new JsonObject
    {
        ["budget"] = Number(),
        ["expenses"] = Number(),
        ["commitments"] = Number(),
        ["balance"] = Number(),
    }, "budget", "expenses", "commitments", "balance");

    private static JsonObject PortfolioDataSchema() => CaesAiJsonSchema.Object(new JsonObject
    {
        ["projectCount"] = CaesAiJsonSchema.Integer(),
        ["totals"] = Totals(),
        ["projects"] = new JsonObject
        {
            ["type"] = "array",
            ["items"] = CaesAiJsonSchema.Object(new JsonObject
            {
                ["projectNumber"] = CaesAiJsonSchema.String(),
                ["name"] = CaesAiJsonSchema.String(),
                ["roles"] = new JsonObject
                {
                    ["type"] = "array",
                    ["items"] = CaesAiJsonSchema.String("PI", "PM"),
                },
                ["projectType"] = NullableString(),
                ["sponsor"] = NullableString(),
                ["awardNumber"] = NullableString(),
                ["projectStartDate"] = NullableString(),
                ["projectEndDate"] = NullableString(),
                ["awardEndDate"] = NullableString(),
                ["totals"] = Totals(),
            }, "projectNumber", "name", "roles", "projectType", "sponsor", "awardNumber",
               "projectStartDate", "projectEndDate", "awardEndDate", "totals"),
        },
    }, "projectCount", "totals", "projects");
}
