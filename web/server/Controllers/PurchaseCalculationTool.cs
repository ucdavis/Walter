using System.Text.Json.Nodes;
using UCDavis.CaesAi.AppSdk;
using static UCDavis.CaesAi.AppSdk.CaesAiJsonSchema;

namespace Server.Controllers;

internal static class PurchaseCalculationTool
{
    public static ApplicationToolManifest Build()
    {
        JsonObject Number() => new() { ["type"] = "number" };
        JsonObject Bool() => new() { ["type"] = "boolean" };
        JsonObject Nullable(string type) => new() { ["type"] = NullableTypes(type) };
        JsonObject List(JsonObject item, int limit) => new() { ["type"] = "array", ["items"] = item, ["maxItems"] = limit };
        JsonObject Terms() => List(new JsonObject { ["type"] = "string", ["minLength"] = 1, ["maxLength"] = 100 }, 12);
        JsonObject Calculation() => String("total", "average", "percent");
        JsonObject GroupBy() => String("summary", "category", "supplier", "line");
        JsonObject OrderBy() => String("amount", "lineCount");
        JsonObject Limit() => new() { ["type"] = "integer", ["minimum"] = 1, ["maximum"] = 10 };
        var input = Object(new() {
            ["resultId"] = String(), ["calculation"] = Calculation(), ["denominatorResultId"] = String(),
            ["groupBy"] = GroupBy(), ["orderBy"] = OrderBy(), ["limit"] = Limit(),
            ["greaterThan"] = Number(), ["atLeast"] = Number(), ["lessThan"] = Number(), ["atMost"] = Number(),
            ["includeTerms"] = Terms(), ["excludeTerms"] = Terms(), ["categoryCode"] = String(), ["uncategorized"] = Bool(),
            ["supplierMode"] = String("keep", "only", "exclude", "all"), ["supplierNumber"] = String(),
            ["answerStyle"] = String("card", "text")
        }, "resultId");
        // Some model providers represent each unused optional argument as JSON null.
        foreach (var (key, schema) in input["properties"]!.AsObject())
        {
            if (key == "resultId") continue;
            var field = schema!.AsObject();
            field["type"] = NullableTypes((string)field["type"]!);
            field["enum"]?.AsArray().Add((JsonNode?)null);
        }
        var group = Object(new() {
            ["categoryCode"] = Nullable("string"), ["categoryName"] = Nullable("string"), ["lineCount"] = Integer(), ["amount"] = Number()
        }, "categoryCode", "categoryName", "lineCount", "amount");
        var supplier = Object(new() {
            ["supplierNumber"] = String(), ["supplier"] = String(), ["lineCount"] = Integer(), ["amount"] = Number()
        }, "supplierNumber", "supplier", "lineCount", "amount");
        // The model needs the criteria for the answer. Exact saved row IDs stay in Walter.
        var filters = Object(new() {
            ["supplierNumber"] = String(), ["excludedSupplierNumbers"] = Terms(), ["query"] = String(), ["baseQuery"] = String(),
            ["categoryCode"] = String(), ["uncategorized"] = Bool(), ["includeTerms"] = Terms(), ["excludeTerms"] = Terms(),
            ["minAmount"] = Number(), ["minInclusive"] = Bool(), ["maxAmount"] = Number(), ["maxInclusive"] = Bool(),
            ["savedLineCount"] = Integer()
        });
        var line = Object(new() {
            ["sourceRowId"] = Integer(), ["supplier"] = String(), ["supplierNumber"] = String(), ["amount"] = Number(),
            ["categoryCode"] = Nullable("string"), ["categoryName"] = Nullable("string"),
            ["itemDescription"] = new JsonObject { ["type"] = NullableTypes("string"), ["maxLength"] = 120 }
        }, "sourceRowId", "supplier", "supplierNumber", "amount", "categoryCode", "categoryName", "itemDescription");
        var data = Object(new() {
            ["resultId"] = String(), ["displayedResultId"] = String(), ["label"] = String(), ["calculation"] = Calculation(), ["groupBy"] = GroupBy(), ["orderBy"] = OrderBy(),
            ["limit"] = Limit(), ["amount"] = Number(), ["lineCount"] = Integer(), ["averageAmount"] = Nullable("number"),
            ["appliedFilters"] = filters, ["groups"] = List(group, 10), ["suppliers"] = List(supplier, 10), ["lines"] = List(line, 10),
            ["denominator"] = Object(new() { ["resultId"] = String(), ["label"] = String(), ["amount"] = Number(), ["percent"] = Nullable("number") }, "resultId", "label", "amount", "percent")
        }, "resultId", "label", "calculation", "groupBy", "orderBy", "limit", "amount", "lineCount", "averageAmount", "appliedFilters", "groups", "suppliers", "lines");
        var display = Object(new() {
            ["kind"] = String("purchase-calculation"), ["visibility"] = String("inline"), ["props"] = Object(new()), ["suppressAssistantText"] = Bool()
        }, "kind", "visibility", "props");
        return new("calculate_purchases",
            "Calculate totals, averages, shares or rankings on a saved resultId (current for a new search). Keep existing filters unless asked to change them. Omit supplierMode or use keep for the same supplier. Use only or exclude with an exact supplierNumber from a lookup or ranking. Use all to search every supplier. groupBy supplier returns the full net total and ranked suppliers. Amount bounds apply per line: greaterThan/lessThan are strict, atLeast/atMost inclusive. Include/exclude terms match item descriptions. For a recorded category at a supplier, use the whole supplier resultId and categoryCode. Use a product resultId for the intersection with keyword matches. Set uncategorized true only when requested. For percent use an ancestor denominatorResultId. For a compound answer, choose answerStyle text and answer briefly using the figures. Use card for a simple calculation or listing.",
            CaesAiToolExecution.Client, CaesAiToolRisk.Read, false, input,
            new JsonObject { ["type"] = "object", ["oneOf"] = new JsonArray(
                Object(new() { ["data"] = data, ["display"] = display }, "data", "display"),
                Object(new() { ["status"] = String() }, "status")) },
            new("purchase-calculation", "Purchase calculation"));
    }
}
