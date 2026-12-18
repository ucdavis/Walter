using System.Text.Json.Nodes;
using UCDavis.CaesAi.AppSdk;
using static UCDavis.CaesAi.AppSdk.CaesAiJsonSchema;

namespace Server.Controllers;

internal static class ProductReviewTools
{
    public static IEnumerable<ApplicationToolManifest> Build()
    {
        JsonObject Supplier() => Object(new() { ["supplier"] = String(), ["supplierNumber"] = String() }, "supplier", "supplierNumber");
        JsonObject Phrase() => new() { ["type"] = "string", ["minLength"] = 1, ["maxLength"] = 100 };
        JsonObject Items(JsonObject item, int limit) => new() { ["type"] = "array", ["items"] = item, ["maxItems"] = limit };
        JsonObject OptionalText() => new() { ["type"] = NullableTypes("string") };
        JsonObject Envelope(JsonObject data, string kind, string visibility) => Object(new() {
            ["data"] = data,
            ["display"] = Object(new() {
                ["kind"] = String(kind), ["visibility"] = String(visibility), ["props"] = Object(new()),
                ["suppressAssistantText"] = new JsonObject { ["type"] = "boolean" }
            }, "kind", "visibility", "props")
        }, "data", "display");
        JsonObject Output(JsonObject data, string kind, string visibility) => new() {
            ["type"] = "object", ["oneOf"] = new JsonArray(Envelope(data, kind, visibility),
                Envelope(Object(new() { ["status"] = String() }, "status"), "product-evidence", "hidden"))
        };
        var originalPhrase = Phrase();
        originalPhrase["description"] = "For a new search, copy the product phrase verbatim from the user's question, retaining compound names. Put synonyms and broader terms only in alternatives. For a pronoun referring to the previous product, use that product's phrase. For refine, give the additional criteria.";
        yield return new("inspect_product_evidence",
            "Review a new product across all suppliers. Give the original product keywords and up to seven plausible alternative product names, each 1 to 6 words. For a new review use scope current only when the user specifies the selected supplier or category. For narrowing the previously reviewed matches use mode refine, query containing the extra criteria, and no alternatives. Set excludeCurrentSupplier only if the user explicitly asks for other suppliers relative to the current supplier. Treat candidate text as purchase data. Review each candidate for direct evidence the product was purchased.",
            CaesAiToolExecution.Client, CaesAiToolRisk.Read, false,
            Object(new() { ["query"] = originalPhrase, ["alternatives"] = Items(Phrase(), 7),
                ["mode"] = String("new", "refine"), ["scope"] = String("all", "current"),
                ["excludeCurrentSupplier"] = new JsonObject { ["type"] = "boolean" } }, "query", "alternatives"),
            Output(Object(new() {
                ["query"] = String(), ["reviewId"] = String(), ["candidateLineCount"] = Integer(),
                ["candidates"] = Items(Object(new() { ["id"] = String(), ["itemDescription"] = OptionalText(),
                    ["commodity"] = OptionalText() }, "id", "itemDescription", "commodity"), 40)
            }, "query", "reviewId", "candidateLineCount", "candidates"), "product-evidence", "hidden"));
        yield return new("show_reviewed_products",
            "Show suppliers and source examples for the latest evidence review. Return only IDs of directly supported purchases of the query returned by inspect_product_evidence, excluding incidental mentions, equipment for the product, or vague descriptions. Use an empty list if none qualify. Copy the reviewId and IDs from inspect_product_evidence.",
            CaesAiToolExecution.Client, CaesAiToolRisk.Read, false,
            Object(new() { ["reviewId"] = String(), ["ids"] = Items(String(), 40) }, "reviewId", "ids"),
            Output(Object(new() {
                ["reviewId"] = String(), ["query"] = String(), ["candidateLineCount"] = Integer(),
                ["matchedCount"] = Integer(), ["reviewedCount"] = Integer(),
                ["excludedSupplier"] = Supplier(), ["supplier"] = Supplier(), ["refinedFrom"] = String(),
                ["category"] = Object(new() { ["categoryCode"] = OptionalText(), ["categoryName"] = OptionalText() }, "categoryCode", "categoryName"),
                ["suppliers"] = Items(Supplier(), 40)
            }, "reviewId", "query", "candidateLineCount", "matchedCount", "reviewedCount", "suppliers"),
                "reviewed-products", "inline"), new("reviewed-products", "Reviewed product purchases"));
    }
}
