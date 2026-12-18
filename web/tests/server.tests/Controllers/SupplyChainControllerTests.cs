using System.Net;
using System.Security.Claims;
using System.Text.Json;
using Json.Schema;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;
using server.core.Domain;
using Server.Controllers;
using UCDavis.CaesAi.AppSdk;

namespace server.tests.Controllers;

public class SupplyChainControllerTests
{
    private static readonly Guid UserId = Guid.NewGuid();

    [Theory]
    [InlineData(Role.Names.Admin)]
    [InlineData(Role.Names.Manager)]
    [InlineData(Role.Names.ProjectManager)]
    [InlineData(Role.Names.DepartmentViewer)]
    public async Task Cannot_start_a_chat_without_explicit_financial_viewer_membership(string role)
    {
        var sessions = new RecordingSessions();
        var controller = Controller(role, sessions);

        Assert.IsType<ForbidResult>(await controller.CreateSession(default));
        Assert.IsType<ForbidResult>(await controller.ProductSupplier(null!, default, "fixture", "gloves"));
        Assert.IsType<ForbidResult>(await controller.Suppliers("fixture", null!, default));
        Assert.IsType<ForbidResult>(await controller.Summary("fixture", null!, default));
        Assert.IsType<ForbidResult>(await controller.Lines(null!, default, "fixture", null));
        Assert.IsType<ForbidResult>(await controller.SearchLines(null!, default, "fixture", "bags", null));
        Assert.IsType<ForbidResult>(await controller.ItemSuppliers(null!, default, "gravel"));
        Assert.IsType<ForbidResult>(await controller.MatchedCategories(null!, default, "gloves"));
        Assert.IsType<ForbidResult>(await controller.ProductEvidence(null!, default, ["food"]));
        Assert.IsType<ForbidResult>(await controller.Calculate(new("summary", "amount", 1), null!, default));
        Assert.Null(sessions.Definition);
    }

    [Fact]
    public async Task Product_review_rejects_an_oversized_excluded_supplier_id()
    {
        var controller = Controller(Role.Names.FinancialViewer, new RecordingSessions());
        Assert.IsType<BadRequestResult>(await controller.ProductEvidence(null!, default, ["IT services"],
            excludeSupplierNumber: new string('x', 101)));
    }

    [Fact]
    public async Task Purchase_search_accepts_new_refine_and_repeat_with_an_empty_repeat_query()
    {
        var sessions = new RecordingSessions();
        var controller = Controller(Role.Names.FinancialViewer, sessions);
        await controller.CreateSession(default);

        var schema = Assert.Single(sessions.Definition!.Tools, tool => tool.Name == "search_purchase_lines").InputSchema;
        var properties = schema["properties"]!;
        Assert.Equal(["mode", "query"], schema["required"]!.AsArray().Select(node => node!.GetValue<string>()));
        Assert.Equal(["new", "refine", "repeat"], properties["mode"]!["enum"]!.AsArray().Select(node => node!.GetValue<string>()));
        Assert.Equal("string", properties["query"]!["type"]!.GetValue<string>());
        Assert.Equal(0, properties["query"]!["minLength"]?.GetValue<int>() ?? 0);
        Assert.Equal(100, properties["supplier"]!["maxLength"]!.GetValue<int>());
        Assert.Equal(100, properties["query"]!["maxLength"]!.GetValue<int>());
    }

    [Theory]
    [InlineData("new", "gravel")]
    [InlineData("broaden", "")]
    [InlineData("refine", "freezer")]
    [InlineData("repeat", "")]
    public async Task Comparison_tool_accepts_requests_with_inherited_search_terms(string mode, string query)
    {
        var sessions = new RecordingSessions();
        await Controller(Role.Names.FinancialViewer, sessions).CreateSession(default);
        var tool = Assert.Single(sessions.Definition!.Tools, tool => tool.Name == "find_item_suppliers");
        var input = JsonSchema.FromText(tool.InputSchema.ToJsonString());
        Assert.True(input.Evaluate(JsonSerializer.SerializeToElement(new { mode, query })).IsValid);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    [InlineData(10)]
    public async Task Comparison_tool_allows_ranked_aggregates_and_rejects_descriptions(int supplierCount)
    {
        var sessions = new RecordingSessions();
        await Controller(Role.Names.FinancialViewer, sessions).CreateSession(default);
        var tool = Assert.Single(sessions.Definition!.Tools, tool => tool.Name == "find_item_suppliers");
        var schema = JsonSchema.FromText(tool.DataSchema.ToJsonString());
        var suppliers = Enumerable.Range(1, supplierCount).Select(id =>
            new { supplierNumber = id.ToString(), supplier = $"Supplier {id}", lineCount = 1, amount = -1.25m });
        var result = JsonSerializer.SerializeToNode(new
        {
            data = new { query = "gravel", page = 1, pageSize = 10, supplierCount, lineCount = supplierCount,
                amount = -1.25m * supplierCount, leaderDifference = supplierCount > 1 ? 0m : (decimal?)null, suppliers },
            display = new { kind = "item-supplier-matches", visibility = "inline", props = new { }, suppressAssistantText = true }
        })!;
        Assert.True(schema.Evaluate(JsonSerializer.SerializeToElement(result)).IsValid);
        result["data"]!["category"] = JsonSerializer.SerializeToNode(new { categoryCode = "SOIL", categoryName = "Soil" });
        Assert.True(schema.Evaluate(JsonSerializer.SerializeToElement(result)).IsValid);
        Assert.True(schema.Evaluate(JsonSerializer.SerializeToElement(new { status = "Choose a product to broaden." })).IsValid);
        result["data"]!["itemDescription"] = "Browser only";
        Assert.False(schema.Evaluate(JsonSerializer.SerializeToElement(result)).IsValid);
    }

    [Theory]
    [InlineData("brackets steel", "fasteners")]
    [InlineData("bags freezer", "bags\0")]
    public async Task Invalid_product_refinements_never_reach_the_datamart(string query, string baseQuery)
    {
        var controller = Controller(Role.Names.FinancialViewer, new RecordingSessions());
        Assert.IsType<BadRequestResult>(await controller.MatchedCategories(null!, default, query, baseQuery: baseQuery));
        Assert.IsType<BadRequestResult>(await controller.ItemSuppliers(null!, default, query, baseQuery: baseQuery));
        Assert.IsType<BadRequestResult>(await controller.SearchLines(null!, default, "100", query, null, baseQuery: baseQuery));
    }

    [Theory]
    [InlineData("find_item_suppliers")]
    [InlineData("search_purchase_lines")]
    public async Task Both_product_tools_accept_scoped_totals_and_exclude_browser_examples(string toolName)
    {
        var sessions = new RecordingSessions();
        await Controller(Role.Names.FinancialViewer, sessions).CreateSession(default);
        var tool = Assert.Single(sessions.Definition!.Tools, tool => tool.Name == toolName);
        var input = JsonSchema.FromText(tool.InputSchema.ToJsonString());
        Assert.True(input.Evaluate(JsonSerializer.SerializeToElement(new { mode = "refine", query = "steel" })).IsValid);
        Assert.False(input.Evaluate(JsonSerializer.SerializeToElement(new { mode = "repeat", query = "", matchScope = "po" })).IsValid);

        var data = JsonSerializer.SerializeToNode(new { query = "brackets steel", baseQuery = "brackets", lineCount = 3, amount = 45 })!;
        var comparison = toolName == "find_item_suppliers";
        if (comparison)
        {
            data["page"] = 1;
            data["pageSize"] = 10;
            data["supplierCount"] = 1;
            data["leaderDifference"] = null;
            data["suppliers"] = JsonSerializer.SerializeToNode(new[] { new { supplierNumber = "1", supplier = "Fixture", lineCount = 3, amount = 45 } });
        }
        else
        {
            data["supplierNumber"] = "1";
            data["supplier"] = "Fixture";
        }
        var result = JsonSerializer.SerializeToNode(new { data, display = new { kind = comparison ? "item-supplier-matches" : "purchase-line-matches",
            visibility = "inline", props = new { }, suppressAssistantText = true } })!;
        var output = JsonSchema.FromText(tool.DataSchema.ToJsonString());
        Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(result)).IsValid);
        var evidence = (comparison ? result["data"]!["suppliers"]![0]! : result["data"]!).AsObject();
        foreach (var name in new[] { "exampleItemDescription", "examplePoDescription", "exampleCategoryName" })
        {
            evidence[name] = "Browser only";
            Assert.False(output.Evaluate(JsonSerializer.SerializeToElement(result)).IsValid);
            evidence.Remove(name);
        }
    }

    [Fact]
    public async Task Calculation_manifest_accepts_result_filters_and_only_compact_source_rows()
    {
        var sessions = new RecordingSessions();
        await Controller(Role.Names.FinancialViewer, sessions).CreateSession(default);
        var tool = Assert.Single(sessions.Definition!.Tools, tool => tool.Name == "calculate_purchases");
        // CAES AI rejects the entire chat session if a tool description exceeds its protocol limit.
        Assert.All(sessions.Definition.Tools, manifest => Assert.InRange(manifest.Description.Length, 1, 1024));
        var input = JsonSchema.FromText(tool.InputSchema.ToJsonString());
        Assert.True(input.Evaluate(JsonSerializer.SerializeToElement(new {
            resultId = "current", calculation = "total", greaterThan = 5000, groupBy = "line",
            orderBy = "amount", limit = 1, excludeTerms = new[] { "fee" }, categoryCode = (string?)null, atMost = (decimal?)null
        })).IsValid);
        Assert.False(input.Evaluate(JsonSerializer.SerializeToElement(new { resultId = "current", limit = 11 })).IsValid);
        Assert.False(input.Evaluate(JsonSerializer.SerializeToElement(new { resultId = "current", poDate = "2025-12-01" })).IsValid);
        Assert.True(input.Evaluate(JsonSerializer.SerializeToElement(new {
            resultId = "current", groupBy = "supplier", supplierMode = "exclude", supplierNumber = "007", answerStyle = "text"
        })).IsValid);
        Assert.False(input.Evaluate(JsonSerializer.SerializeToElement(new { resultId = "current", supplierMode = "guess" })).IsValid);
        var output = JsonSchema.FromText(tool.DataSchema.ToJsonString());
        var card = JsonSerializer.SerializeToNode(new {
            data = new {
                resultId = "result-2", label = "Gift cards", calculation = "percent", groupBy = "line", orderBy = "amount", limit = 1,
                amount = 25, lineCount = 1, averageAmount = 25, groups = Array.Empty<object>(), suppliers = Array.Empty<object>(),
                appliedFilters = new { supplierNumber = "007", minAmount = 5, minInclusive = false },
                denominator = new { resultId = "result-1", label = "Amazon", amount = 1000, percent = 2.5 },
                lines = new[] { new { sourceRowId = 35, supplierNumber = "007", supplier = "Amazon", categoryCode = (string?)null,
                    categoryName = (string?)null, amount = 25, itemDescription = "Gift card" } }
            },
            display = new { kind = "purchase-calculation", visibility = "inline", props = new {}, suppressAssistantText = true }
        })!;
        Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(card)).IsValid);
        var ranking = card.DeepClone();
        ranking["data"]!["groupBy"] = "supplier";
        ranking["data"]!["suppliers"] = JsonSerializer.SerializeToNode(new[] {
            new { supplierNumber = "007", supplier = "Amazon", lineCount = 1, amount = 25 }
        });
        Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(ranking)).IsValid);
        ranking["data"]!["appliedFilters"]!["sourceRowIds"] = JsonSerializer.SerializeToNode(new[] { 35 });
        Assert.False(output.Evaluate(JsonSerializer.SerializeToElement(ranking)).IsValid);
        card["data"]!["lines"]![0]!["poDescription"] = "Browser only";
        Assert.False(output.Evaluate(JsonSerializer.SerializeToElement(card)).IsValid);
    }

    [Fact]
    public async Task Matched_categories_accepts_a_new_product_or_the_committed_scope_and_keeps_source_rows_local()
    {
        var sessions = new RecordingSessions();
        await Controller(Role.Names.FinancialViewer, sessions).CreateSession(default);
        var tool = Assert.Single(sessions.Definition!.Tools, tool => tool.Name == "show_matched_categories");
        var input = JsonSchema.FromText(tool.InputSchema.ToJsonString());
        Assert.True(input.Evaluate(JsonSerializer.SerializeToElement(new { })).IsValid);
        Assert.True(input.Evaluate(JsonSerializer.SerializeToElement(new { query = "AAA batteries" })).IsValid);
        Assert.False(input.Evaluate(JsonSerializer.SerializeToElement(new { supplierNumber = "007" })).IsValid);

        var output = JsonSchema.FromText(tool.DataSchema.ToJsonString());
        var card = JsonSerializer.SerializeToNode(new {
            data = new {
                query = "batteries AAA", baseQuery = "batteries", supplier = new { supplier = "Amazon", supplierNumber = "007" },
                amount = -2, lineCount = 1,
                categories = new[] { new { categoryCode = (string?)null, categoryName = (string?)null, amount = -2, lineCount = 1 } }
            },
            display = new { kind = "matched-categories", visibility = "inline", props = new { }, suppressAssistantText = true }
        })!;
        Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(card)).IsValid);
        card["data"]!["categories"]![0]!["itemDescription"] = "Browser only";
        Assert.False(output.Evaluate(JsonSerializer.SerializeToElement(card)).IsValid);
        Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(new { status = "No active product search." })).IsValid);
    }

    [Fact]
    public async Task Overview_card_uses_the_current_supplier_and_only_returns_its_identity()
    {
        var sessions = new RecordingSessions();
        await Controller(Role.Names.FinancialViewer, sessions).CreateSession(default);
        var tool = Assert.Single(sessions.Definition!.Tools, tool => tool.Name == "show_supplier_overview");
        var input = JsonSchema.FromText(tool.InputSchema.ToJsonString());
        Assert.True(input.Evaluate(JsonSerializer.SerializeToElement(new { })).IsValid);
        Assert.False(input.Evaluate(JsonSerializer.SerializeToElement(new { supplierNumber = "007" })).IsValid);

        var output = JsonSchema.FromText(tool.DataSchema.ToJsonString());
        var card = JsonSerializer.SerializeToNode(new
        {
            data = new { supplierNumber = "007", supplier = "Fixture" },
            display = new { kind = "supplier-overview", visibility = "inline", props = new { }, suppressAssistantText = true }
        })!;
        Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(card)).IsValid);
        Assert.True(output.Evaluate(JsonSerializer.SerializeToElement(new { status = "Choose a supplier." })).IsValid);
        card["data"]!["itemDescription"] = "Browser only";
        Assert.False(output.Evaluate(JsonSerializer.SerializeToElement(card)).IsValid);
    }

    [Fact]
    public async Task Financial_viewer_gets_a_session_for_their_own_identity_with_scoped_client_tools()
    {
        var sessions = new RecordingSessions();
        var controller = Controller(Role.Names.FinancialViewer, sessions);

        var result = Assert.IsType<OkObjectResult>(await controller.CreateSession(default));

        Assert.IsType<BrowserAssistantSessionResponse>(result.Value);
        Assert.Equal(UserId.ToString(), sessions.Definition!.UserReference);
        Assert.Equal(["analyze_supplier", "calculate_purchases", "find_item_suppliers", "find_suppliers", "inspect_product_evidence",
            "read_current_selection", "search_purchase_lines", "show_matched_categories", "show_reviewed_products", "show_supplier_overview"],
            sessions.Definition.Tools.Select(tool => tool.Name).Order(StringComparer.Ordinal));
        Assert.All(sessions.Definition.Tools, tool => Assert.Equal(CaesAiToolExecution.Client, tool.Execution));
        Assert.Null(sessions.Definition.McpServers);
    }

    [Theory]
    [InlineData("upstream_http", "reasoning_effort_not_allowed")]
    [InlineData("upstream_http", "private-fixture")]
    [InlineData("timeout", null)]
    [InlineData("network", null)]
    [InlineData("invalid_protocol", null)]
    public async Task Session_failures_return_safe_diagnostics_and_log_the_same_trace(string kind, string? code)
    {
        const string sensitive = "private-fixture";
        Exception failure = kind switch
        {
            "upstream_http" => new CaesAiApiException(HttpStatusCode.BadRequest, new(1, new(code!, sensitive, false))),
            "timeout" => new TaskCanceledException(sensitive),
            "network" => new HttpRequestException(sensitive),
            _ => new JsonException(sensitive)
        };
        var logger = new SessionLogger();
        var sessions = new RecordingSessions(failure);
        var controller = Controller(Role.Names.FinancialViewer, sessions, logger);
        var services = new ServiceCollection().AddLogging();
        services.AddControllers();
        using var provider = services.BuildServiceProvider();
        controller.HttpContext.RequestServices = provider;
        var response = Assert.IsType<ObjectResult>(await controller.CreateSession(default));
        var problem = Assert.IsType<ProblemDetails>(response.Value);

        Assert.Equal(1, sessions.Attempts);
        Assert.Equal(503, response.StatusCode);
        Assert.Equal("Supply chain chat is temporarily unavailable.", problem.Title);
        Assert.Equal(kind, problem.Extensions["failureKind"]);
        var trace = Assert.IsType<string>(problem.Extensions["traceId"]);
        Assert.False(string.IsNullOrWhiteSpace(trace));
        if (kind == "upstream_http") Assert.Equal(400, problem.Extensions["upstreamStatus"]);
        else Assert.False(problem.Extensions.ContainsKey("upstreamStatus"));
        Assert.DoesNotContain(sensitive, JsonSerializer.Serialize(problem));
        Assert.DoesNotContain(sensitive, logger.Warning);
        Assert.Contains(trace, logger.Warning);
        Assert.Contains(kind, logger.Warning);
        if (code == "reasoning_effort_not_allowed") Assert.Contains(code, logger.Warning);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Session_retries_one_explicit_503_and_logs_its_trace(bool protocolError)
    {
        HttpRequestException failure = protocolError
            ? new CaesAiApiException(HttpStatusCode.ServiceUnavailable, new(1, new("session_limit_reached", "private-fixture", true)))
            : new HttpRequestException("private-fixture", null, HttpStatusCode.ServiceUnavailable);
        var sessions = new RecordingSessions(failure);
        var logger = new SessionLogger();
        var controller = Controller(Role.Names.FinancialViewer, sessions, logger);
        Assert.IsType<OkObjectResult>(await controller.CreateSession(default));
        Assert.Equal(2, sessions.Attempts);
        Assert.Contains("503", logger.Warning);
        Assert.Contains(System.Diagnostics.Activity.Current?.Id ?? controller.HttpContext.TraceIdentifier, logger.Warning);
        Assert.DoesNotContain("private-fixture", logger.Warning);
    }

    [Theory]
    [InlineData(true, 2)]
    [InlineData(false, 1)]
    public async Task Persistent_503_honors_retryability_and_reports_final_status(bool retryable, int expectedAttempts)
    {
        var failure = new CaesAiApiException(HttpStatusCode.ServiceUnavailable, new(1, new("internal_error", "private-fixture", retryable)));
        var sessions = new RecordingSessions(failure, failure);
        var controller = Controller(Role.Names.FinancialViewer, sessions);
        var response = Assert.IsType<ObjectResult>(await controller.CreateSession(default));
        var problem = Assert.IsType<ProblemDetails>(response.Value);
        Assert.Equal(503, response.StatusCode);
        Assert.Equal("upstream_http", problem.Extensions["failureKind"]);
        Assert.Equal(503, problem.Extensions["upstreamStatus"]);
        Assert.Equal(expectedAttempts, sessions.Attempts);
    }

    [Fact]
    public async Task Cancellation_after_the_first_503_stops_the_second_attempt()
    {
        using var cancellation = new CancellationTokenSource();
        var sessions = new RecordingSessions(new HttpRequestException("unavailable", null, HttpStatusCode.ServiceUnavailable));
        var controller = Controller(Role.Names.FinancialViewer, sessions, new SessionLogger(cancellation.Cancel));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => controller.CreateSession(cancellation.Token));
        Assert.Equal(1, sessions.Attempts);
    }

    [Fact]
    public async Task Caller_cancellation_propagates()
    {
        var controller = Controller(Role.Names.FinancialViewer, new RecordingSessions(new TaskCanceledException()));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => controller.CreateSession(new CancellationToken(true)));
    }

    [Theory]
    [InlineData(null, "bag", null, false, 1)]
    [InlineData("100", "  ", null, false, 1)]
    [InlineData("100", "bag", "10", true, 1)]
    [InlineData("100", "bag", null, false, 0)]
    public async Task Invalid_search_requests_never_reach_the_datamart(string? supplier, string query,
        string? category, bool uncategorized, int page)
    {
        var controller = Controller(Role.Names.FinancialViewer, new RecordingSessions());
        Assert.IsType<BadRequestResult>(await controller.SearchLines(null!, default, supplier, query, category, uncategorized, page));
        Assert.IsType<BadRequestResult>(await controller.SearchLines(null!, default, "100", new string('x', 101), null));
    }

    [Theory]
    [InlineData(" ", 1, null, false)]
    [InlineData("gravel", 0, null, false)]
    [InlineData("gravel", 1, "SOIL", true)]
    [InlineData("gravel\0", 1, null, false)]
    public async Task Invalid_comparisons_never_reach_the_datamart(string query, int page, string? category, bool uncategorized)
    {
        var controller = Controller(Role.Names.FinancialViewer, new RecordingSessions());
        Assert.IsType<BadRequestResult>(await controller.ItemSuppliers(null!, default, query, page, category, uncategorized));
        Assert.IsType<BadRequestResult>(await controller.ItemSuppliers(null!, default, new string('x', 101)));
    }

    [Fact]
    public async Task Matched_categories_reject_invalid_supplier_category_and_query_filters()
    {
        var controller = Controller(Role.Names.FinancialViewer, new RecordingSessions());
        Assert.IsType<BadRequestResult>(await controller.MatchedCategories(null!, default, "  "));
        Assert.IsType<BadRequestResult>(await controller.MatchedCategories(null!, default, "bags", new string('x', 101)));
        Assert.IsType<BadRequestResult>(await controller.MatchedCategories(null!, default, "bags", categoryCode: "42", uncategorized: true));
    }

    [Theory]
    [InlineData("supplierNumber")]
    [InlineData("categoryCode")]
    public async Task Matched_categories_reject_explicitly_empty_filters_that_MVC_bound_to_null(string filter)
    {
        var controller = Controller(Role.Names.FinancialViewer, new RecordingSessions());
        controller.Request.QueryString = new QueryString($"?{filter}=");
        Assert.IsType<BadRequestResult>(await controller.MatchedCategories(null!, default, "bags"));
    }

    private static SupplyChainController Controller(string role, ICaesAiSessionService sessions, ILogger<SupplyChainController>? logger = null) =>
        new(logger ?? NullLogger<SupplyChainController>.Instance, sessions)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        [new Claim("oid", UserId.ToString()), new Claim(ClaimTypes.Role, role)], "Test"))
                }
            }
        };

    private sealed class SessionLogger(Action? onWarning = null) : ILogger<SupplyChainController>
    {
        public string Warning { get; private set; } = "";
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            Assert.Equal(LogLevel.Warning, logLevel);
            Assert.Null(exception);
            Warning = formatter(state, exception);
            onWarning?.Invoke();
        }
    }

    private sealed class RecordingSessions(params Exception[] failures) : ICaesAiSessionService
    {
        public int Attempts { get; private set; }
        public CaesAiSessionDefinition? Definition { get; private set; }

        public Task<BrowserAssistantSessionResponse> CreateSessionAsync(
            CaesAiSessionDefinition definition, CancellationToken cancellationToken)
        {
            Definition = definition;
            Attempts++;
            if (Attempts <= failures.Length) return Task.FromException<BrowserAssistantSessionResponse>(failures[Attempts - 1]);
            return Task.FromResult(new BrowserAssistantSessionResponse(
                1, Guid.NewGuid(), "test-token", DateTimeOffset.UtcNow.AddMinutes(5),
                "https://example.invalid/chat", new("test", "none", "none", ["none"]), "", []));
        }
    }
}
