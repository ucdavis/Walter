using System.Text.Json.Nodes;
using UCDavis.CaesAi.AppSdk;
using static UCDavis.CaesAi.AppSdk.CaesAiJsonSchema;

namespace Server.Controllers;

internal static class SupplySupplierTool
{
    public static ApplicationToolManifest Build()
    {
        JsonObject Number() => new() { ["type"] = "number" };
        JsonObject NullableString() => new() { ["type"] = NullableTypes("string") };
        JsonObject ArrayOf(JsonObject item, int max) => new() { ["type"] = "array", ["items"] = item, ["maxItems"] = max };
        var category = Object(new() {
            ["categoryName"] = NullableString(), ["categoryCode"] = NullableString(),
            ["lineCount"] = Integer(), ["amount"] = Number()
        }, "categoryName", "categoryCode", "lineCount", "amount");
        var example = Object(new() {
            ["sourceRowId"] = Integer(), ["categoryCode"] = NullableString(), ["categoryName"] = NullableString(), ["amount"] = Number(),
            ["field"] = String("item", "PO"), ["fragment"] = new JsonObject { ["type"] = "string", ["maxLength"] = 160 }
        }, "sourceRowId", "categoryCode", "categoryName", "amount", "field", "fragment");
        var identity = Object(new() { ["supplier"] = String(), ["supplierNumber"] = String() }, "supplier", "supplierNumber");
        var data = Object(new() {
            ["supplier"] = String(), ["supplierNumber"] = String(), ["orderBy"] = String("lineCount", "amount"),
            ["categoryCount"] = Integer(), ["lineCount"] = Integer(), ["amount"] = Number(),
            ["categories"] = ArrayOf(category, 30), ["examples"] = ArrayOf(example, 12)
        }, "supplier", "supplierNumber", "orderBy", "categoryCount", "lineCount", "amount", "categories", "examples");
        var display = Object(new() { ["kind"] = String("supplier-analysis", "supplier-commodities", "supplier-matches"), ["visibility"] = String("inline"),
            ["props"] = Object(new()), ["suppressAssistantText"] = new JsonObject { ["type"] = "boolean" }
        }, "kind", "visibility", "props");
        return new("analyze_supplier",
            "Answer a whole-supplier question directly by name or number, or pass an empty supplier for the current selection. For open-ended questions about what we buy from a named supplier, pass its name and includeExamples true. For categories of matching purchases use show_matched_categories. Rank the whole supplier’s recorded categories by purchase-line count or net amount. Request examples for item keywords, descriptions, commodity alignment and summaries. Set recordedCommodities true for commodity alignment and UNSPSC questions. Walter displays the recorded codes beside the actual evidence.",
            CaesAiToolExecution.Client, CaesAiToolRisk.Read, false, Object(new() {
                ["supplier"] = new JsonObject { ["type"] = "string", ["maxLength"] = 100 },
                ["orderBy"] = String("lineCount", "amount"),
                ["limit"] = new JsonObject { ["type"] = "integer", ["minimum"] = 1, ["maximum"] = 30 },
                ["includeExamples"] = new JsonObject { ["type"] = "boolean" },
                ["recordedCommodities"] = new JsonObject { ["type"] = "boolean",
                    ["description"] = "True for commodity mapping, alignment, UNSPSC, or verifying codes. False for ordinary category rankings, keywords and supplier summaries." }
            }, "supplier", "orderBy", "limit", "includeExamples", "recordedCommodities"),
            new JsonObject { ["type"] = "object", ["oneOf"] = new JsonArray(
                Object(new() { ["data"] = data, ["display"] = display }, "data", "display"),
                Object(new() { ["data"] = ArrayOf(identity, 20), ["display"] = display.DeepClone() }, "data", "display"),
                Object(new() { ["status"] = String() }, "status")) },
            new("supplier-analysis", "Supplier category totals and purchase evidence"));
    }
}
