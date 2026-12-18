using System.Text.Json.Nodes;
using UCDavis.CaesAi.AppSdk;

namespace Server.Assistant;

public static class PortfolioToolManifest
{
    public const string GetMyPortfolio = "get_my_portfolio";
    public const string GetProjectDetail = "get_project_detail";
    public const string GetProjectCosts = "get_project_costs";
    public const string GetProjection = "get_projection";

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
        new(
            GetProjectDetail,
            "Returns one of the signed-in user's active projects in detail: PI and PM names, financial department code, " +
            "dates, award terms for sponsored projects (sponsor, award dates, indirect rate, burden structure, billing " +
            "cycle, cost share, grant and contract administrators, flow-through funds), " +
            "and budget, expenses, commitments, and balance in US dollars for the whole project, for each expenditure " +
            "category, and for each task with its own category breakdown. Use get_my_portfolio first to find project numbers. " +
            "Fails for projects the user is not PI or PM on.",
            CaesAiToolExecution.Server,
            CaesAiToolRisk.Read,
            false,
            ProjectNumberInput(),
            ProjectDetailDataSchema(),
            new ToolPresentation("walter-project", "Project details")),
        new(
            GetProjectCosts,
            "Returns spending on one of the signed-in user's projects over the last 12 months, by accounting date: " +
            "the total, totals by month and by expenditure category, and the 25 most recent individual charges with " +
            "date, task, category, type, description, and amount in US dollars (including indirect costs). Salary and " +
            "benefit charges count toward the totals but are never listed individually. Fails for projects the user is " +
            "not PI or PM on.",
            CaesAiToolExecution.Server,
            CaesAiToolRisk.Read,
            false,
            ProjectNumberInput(),
            ProjectCostsDataSchema(),
            new ToolPresentation("walter-costs", "Recent spending")),
        new(
            GetProjection,
            "Projects one of the signed-in user's projects forward about 12 months from its current balance. For the " +
            "project and for each expenditure category it returns the remaining balance now, the projected remaining " +
            "balance at the end of the projection, and the month (YYYY-MM) the balance is projected to go below zero, " +
            "or null if it does not. Non-personnel categories include an average monthly spending rate based on the last " +
            "3 months; personnel is one combined line projected from current appointments, with no monthly amount. " +
            "Fails for projects the user is not PI or PM on.",
            CaesAiToolExecution.Server,
            CaesAiToolRisk.Read,
            false,
            ProjectNumberInput(),
            ProjectionDataSchema(),
            new ToolPresentation("walter-projection", "Spending projection")),
    ];

    private static JsonObject NullableNumber() => new() { ["type"] = CaesAiJsonSchema.NullableTypes("number") };

    private static JsonObject ProjectionDataSchema() => CaesAiJsonSchema.Object(new JsonObject
    {
        ["projectNumber"] = CaesAiJsonSchema.String(),
        ["projectedThrough"] = NullableString(),
        ["remainingNow"] = Number(),
        ["projectedRemaining"] = Number(),
        ["runsOutIn"] = NullableString(),
        ["categories"] = Array(CaesAiJsonSchema.Object(new JsonObject
        {
            ["category"] = CaesAiJsonSchema.String(),
            ["isPersonnel"] = new JsonObject { ["type"] = "boolean" },
            ["budget"] = Number(),
            ["spentToDate"] = Number(),
            ["committed"] = Number(),
            ["remainingNow"] = Number(),
            ["monthlySpendingRate"] = NullableNumber(),
            ["projectedRemaining"] = Number(),
            ["runsOutIn"] = NullableString(),
        }, "category", "isPersonnel", "budget", "spentToDate", "committed", "remainingNow",
           "monthlySpendingRate", "projectedRemaining", "runsOutIn")),
        ["peopleLeftOutOfSalaryProjection"] = CaesAiJsonSchema.Integer(),
    }, "projectNumber", "projectedThrough", "remainingNow", "projectedRemaining", "runsOutIn",
       "categories", "peopleLeftOutOfSalaryProjection");

    private static JsonObject ProjectCostsDataSchema() => CaesAiJsonSchema.Object(new JsonObject
    {
        ["projectNumber"] = CaesAiJsonSchema.String(),
        ["nickname"] = NullableString(),
        ["fromDate"] = CaesAiJsonSchema.String(),
        ["toDate"] = CaesAiJsonSchema.String(),
        ["transactionCount"] = CaesAiJsonSchema.Integer(),
        ["totalAmount"] = Number(),
        ["byMonth"] = Array(CaesAiJsonSchema.Object(new JsonObject
        {
            ["month"] = CaesAiJsonSchema.String(),
            ["amount"] = Number(),
        }, "month", "amount")),
        ["byCategory"] = Array(CaesAiJsonSchema.Object(new JsonObject
        {
            ["category"] = CaesAiJsonSchema.String(),
            ["amount"] = Number(),
        }, "category", "amount")),
        ["recentItems"] = Array(CaesAiJsonSchema.Object(new JsonObject
        {
            ["date"] = CaesAiJsonSchema.String(),
            ["taskNumber"] = CaesAiJsonSchema.String(),
            ["category"] = CaesAiJsonSchema.String(),
            ["expenditureType"] = CaesAiJsonSchema.String(),
            ["expenditureTypeCode"] = NullableString(),
            ["description"] = NullableString(),
            ["amount"] = Number(),
        }, "date", "taskNumber", "category", "expenditureType", "expenditureTypeCode", "description", "amount")),
        ["personnelItemsNotListed"] = CaesAiJsonSchema.Integer(),
    }, "projectNumber", "nickname", "fromDate", "toDate", "transactionCount", "totalAmount",
       "byMonth", "byCategory", "recentItems", "personnelItemsNotListed");

    private static JsonObject ProjectNumberInput() => CaesAiJsonSchema.Object(new JsonObject
    {
        ["projectNumber"] = CaesAiJsonSchema.String(),
    }, "projectNumber");

    private static JsonObject Array(JsonObject items) => new() { ["type"] = "array", ["items"] = items };

    private static JsonObject CategoryTotals() => Array(CaesAiJsonSchema.Object(new JsonObject
    {
        ["category"] = CaesAiJsonSchema.String(),
        ["totals"] = Totals(),
    }, "category", "totals"));

    private static JsonObject ProjectDetailDataSchema() => CaesAiJsonSchema.Object(new JsonObject
    {
        ["projectNumber"] = CaesAiJsonSchema.String(),
        ["name"] = CaesAiJsonSchema.String(),
        ["nickname"] = NullableString(),
        ["roles"] = Array(CaesAiJsonSchema.String("PI", "PM")),
        ["projectType"] = NullableString(),
        ["principalInvestigator"] = NullableString(),
        ["projectManager"] = NullableString(),
        ["financialDepartmentCode"] = NullableString(),
        ["projectStartDate"] = NullableString(),
        ["projectEndDate"] = NullableString(),
        ["award"] = Nullable(AwardSchema()),
        ["totals"] = Totals(),
        ["categories"] = CategoryTotals(),
        ["tasks"] = Array(CaesAiJsonSchema.Object(new JsonObject
        {
            ["taskNumber"] = CaesAiJsonSchema.String(),
            ["name"] = NullableString(),
            ["nickname"] = NullableString(),
            ["status"] = NullableString(),
            ["totals"] = Totals(),
            ["categories"] = CategoryTotals(),
        }, "taskNumber", "name", "nickname", "status", "totals", "categories")),
    }, "projectNumber", "name", "nickname", "roles", "projectType", "principalInvestigator", "projectManager",
       "financialDepartmentCode", "projectStartDate", "projectEndDate", "award", "totals", "categories", "tasks");

    /// <summary>Allows null alongside an object schema, for sections that do not apply to every project.</summary>
    private static JsonObject Nullable(JsonObject schema)
    {
        schema["type"] = CaesAiJsonSchema.NullableTypes("object");
        return schema;
    }

    private static JsonObject AwardSchema() => CaesAiJsonSchema.Object(new JsonObject
    {
        ["number"] = CaesAiJsonSchema.String(),
        ["name"] = NullableString(),
        ["status"] = NullableString(),
        ["type"] = NullableString(),
        ["awardPi"] = NullableString(),
        ["startDate"] = NullableString(),
        ["endDate"] = NullableString(),
        ["closeDate"] = NullableString(),
        ["postReportingPeriod"] = NullableString(),
        ["sponsor"] = NullableString(),
        ["sponsorAwardNumber"] = NullableString(),
        ["indirectRate"] = NullableString(),
        ["burdenStructure"] = NullableString(),
        ["billingCycle"] = NullableString(),
        ["costShareRequired"] = NullableString(),
        ["grantAdministrator"] = NullableString(),
        ["contractAdministrator"] = NullableString(),
        ["flowThroughFunds"] = Nullable(CaesAiJsonSchema.Object(new JsonObject
        {
            ["primarySponsor"] = CaesAiJsonSchema.String(),
            ["referenceAwardName"] = NullableString(),
            ["startDate"] = NullableString(),
            ["endDate"] = NullableString(),
            ["amount"] = NullableNumber(),
        }, "primarySponsor", "referenceAwardName", "startDate", "endDate", "amount")),
    }, "number", "name", "status", "type", "awardPi", "startDate", "endDate", "closeDate", "postReportingPeriod",
       "sponsor", "sponsorAwardNumber", "indirectRate", "burdenStructure", "billingCycle", "costShareRequired",
       "grantAdministrator", "contractAdministrator", "flowThroughFunds");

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
        ["projects"] = Array(CaesAiJsonSchema.Object(new JsonObject
        {
            ["projectNumber"] = CaesAiJsonSchema.String(),
            ["name"] = CaesAiJsonSchema.String(),
            ["roles"] = Array(CaesAiJsonSchema.String("PI", "PM")),
            ["projectType"] = NullableString(),
            ["sponsor"] = NullableString(),
            ["awardNumber"] = NullableString(),
            ["projectStartDate"] = NullableString(),
            ["projectEndDate"] = NullableString(),
            ["awardEndDate"] = NullableString(),
            ["totals"] = Totals(),
        }, "projectNumber", "name", "roles", "projectType", "sponsor", "awardNumber",
           "projectStartDate", "projectEndDate", "awardEndDate", "totals")),
    }, "projectCount", "totals", "projects");
}
