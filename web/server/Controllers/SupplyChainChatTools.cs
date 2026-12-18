using System.Text.Json.Nodes;
using UCDavis.CaesAi.AppSdk;
using static UCDavis.CaesAi.AppSdk.CaesAiJsonSchema;

namespace Server.Controllers;

internal static class SupplyChainChatTools
{
    public static IReadOnlyList<ApplicationToolManifest> Build()
    {
        JsonObject Supplier() => Object(new() { ["supplierNumber"] = String(), ["supplier"] = String() }, "supplierNumber", "supplier");
        var matches = new JsonObject { ["type"] = "array", ["items"] = Supplier(), ["maxItems"] = 20 };
        JsonObject Display(string kind) => Object(new() {
            ["kind"] = String(kind), ["visibility"] = String("inline"), ["props"] = Object(new()),
            ["suppressAssistantText"] = new JsonObject { ["type"] = "boolean" }
        }, "kind", "visibility", "props");
        JsonObject Category() => Object(new() {
            ["categoryCode"] = new JsonObject { ["type"] = NullableTypes("string") },
            ["categoryName"] = new JsonObject { ["type"] = NullableTypes("string") }
        }, "categoryCode", "categoryName");
        var scope = Object(new() {
            ["supplierNumber"] = String(), ["supplier"] = String(), ["query"] = String(), ["baseQuery"] = String(),
            ["lineCount"] = Integer(), ["amount"] = new JsonObject { ["type"] = "number" },
            ["category"] = Category()
        }, "supplierNumber", "supplier", "query", "lineCount", "amount");
        var rankedSupplier = Object(new() {
            ["supplierNumber"] = String(), ["supplier"] = String(), ["lineCount"] = Integer(),
            ["amount"] = new JsonObject { ["type"] = "number" }
        }, "supplierNumber", "supplier", "lineCount", "amount");
        var comparison = Object(new() {
            ["category"] = Category(),
            ["query"] = String(), ["baseQuery"] = String(), ["page"] = Integer(), ["pageSize"] = Integer(), ["lineCount"] = Integer(),
            ["supplierCount"] = Integer(), ["amount"] = new JsonObject { ["type"] = "number" },
            ["leaderDifference"] = new JsonObject { ["type"] = NullableTypes("number") },
            ["suppliers"] = new JsonObject { ["type"] = "array", ["items"] = rankedSupplier, ["maxItems"] = 10 }
        }, "query", "page", "pageSize", "lineCount", "supplierCount", "amount", "leaderDifference", "suppliers");
        var matchedCategory = Category();
        matchedCategory["properties"]!["lineCount"] = Integer();
        matchedCategory["properties"]!["amount"] = new JsonObject { ["type"] = "number" };
        matchedCategory["required"]!.AsArray().Add("lineCount");
        matchedCategory["required"]!.AsArray().Add("amount");
        var matchedCategories = Object(new() {
            ["query"] = String(), ["baseQuery"] = String(), ["category"] = Category(),
            ["supplier"] = Supplier(), ["excludedSupplier"] = Supplier(), ["reviewId"] = String(),
            ["lineCount"] = Integer(), ["amount"] = new JsonObject { ["type"] = "number" },
            ["resultId"] = String(), ["recommendation"] = String(),
            ["categories"] = new JsonObject { ["type"] = "array", ["items"] = matchedCategory }
        }, "query", "lineCount", "amount", "categories");
        return [
            .. ProductReviewTools.Build(),
            SupplySupplierTool.Build(),
            PurchaseCalculationTool.Build(),
            new("show_matched_categories", "Look up recorded category names and codes for a product. Pass query with the exact product words for a new classification across all suppliers. Omit query for a follow-up about the current matches or their codes, preserving all filters and reviewed rows. For a product at a requested supplier, first search_purchase_lines, then omit query here. Set recommend true to identify the most commonly recorded category and its code within existing matches.",
                CaesAiToolExecution.Client, CaesAiToolRisk.Read, false, Object(new() {
                    ["query"] = new JsonObject { ["type"] = "string", ["minLength"] = 1, ["maxLength"] = 100 },
                    ["recommend"] = new JsonObject { ["type"] = "boolean" }
                }),
                new JsonObject { ["type"] = "object", ["oneOf"] = new JsonArray(
                    Object(new() { ["data"] = matchedCategories, ["display"] = Display("matched-categories") }, "data", "display"),
                    Object(new() { ["status"] = String() }, "status")) },
                new("matched-categories", "Categories of matching purchases")),
            new("find_suppliers", "Search the workbook by supplier name or number. Show matches for the user to select.",
                CaesAiToolExecution.Client, CaesAiToolRisk.Read, false,
                Object(new() { ["query"] = new JsonObject { ["type"] = "string", ["minLength"] = 1, ["maxLength"] = 100 } }, "query"),
                new JsonObject { ["type"] = "object", ["oneOf"] = new JsonArray(
                    Object(new() { ["data"] = matches, ["display"] = Display("supplier-matches") }, "data", "display"),
                    Object(new() { ["status"] = String() }, "status")) },
                new("supplier-matches", "Supplier matches")),
            new("find_item_suppliers", "Compare suppliers by net amount on matching purchases. Use new for a fresh product, broaden to repeat the current product and category across suppliers, refine to add item keywords, and repeat for totals.",
                CaesAiToolExecution.Client, CaesAiToolRisk.Read, false,
                Object(new() {
                    ["mode"] = String("new", "broaden", "refine", "repeat"),
                    ["query"] = new JsonObject {
                        ["type"] = "string", ["maxLength"] = 100,
                        ["description"] = "Supply the requested product keywords for new, extra keywords for refine, the exact current product keywords for broaden, or an empty string for repeat."
                    }
                }, "mode", "query"),
                new JsonObject { ["type"] = "object", ["oneOf"] = new JsonArray(
                    Object(new() { ["data"] = comparison, ["display"] = Display("item-supplier-matches") }, "data", "display"),
                    Object(new() { ["status"] = String() }, "status")) },
                new("item-supplier-matches", "Suppliers with matching purchase lines")),
            new("show_supplier_overview", "Open the current supplier’s full purchases and spending by category as an interactive card. Use for discovery questions such as what else we buy from this supplier, including after an item search.",
                CaesAiToolExecution.Client, CaesAiToolRisk.Read, false, Object(new()),
                new JsonObject { ["type"] = "object", ["oneOf"] = new JsonArray(
                    Object(new() { ["data"] = Supplier(), ["display"] = Display("supplier-overview") }, "data", "display"),
                    Object(new() { ["status"] = String() }, "status")) },
                new("supplier-overview", "Supplier overview")),
            new("read_current_selection", "Read SQL totals and counts for a specific numeric question about the current supplier or category.",
                CaesAiToolExecution.Client, CaesAiToolRisk.Read, false,
                Object(new()), new JsonObject { ["type"] = "object" }),
            new("search_purchase_lines", "Search a supplier's purchases by product keywords. Use new to replace keywords, refine to add them, or repeat the same text search. For a recorded category code, threshold, or exclusion use calculate_purchases.",
                CaesAiToolExecution.Client, CaesAiToolRisk.Read, false,
                Object(new() {
                    ["mode"] = String("new", "refine", "repeat"),
                    ["query"] = new JsonObject {
                        ["type"] = "string", ["maxLength"] = 100,
                        ["description"] = "For new, supply product keywords only. For refine, supply only the additional keywords. For repeat, supply an empty string."
                    },
                    ["supplier"] = new JsonObject {
                        ["type"] = "string", ["maxLength"] = 100,
                        ["description"] = "The supplier name or number requested by the user. Omit for the current supplier."
                    }
                }, "mode", "query"),
                Object(new() { ["status"] = String(), ["data"] = scope, ["display"] = Display("purchase-line-matches") }),
                new("purchase-line-matches", "Matching purchase lines"))
        ];
    }
}
