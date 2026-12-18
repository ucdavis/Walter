using System.Text.Json;
using AggieEnterpriseApi;
using System.Text.Json.Nodes;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Server.Assistant;
using Server.Services;
using Server.Tests;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.Helpers;
using server.Services;
using server.tests.Fakes;
using UCDavis.CaesAi.AppSdk;

namespace server.tests.Assistant;

public sealed class PortfolioToolDispatcherTests
{
    private const string EmployeeId = "1000";
    private const string OtherEmployeeId = "2000";
    private const string OtherProjectArgument = """{"projectNumber":"P-OTHER"}""";

    private static readonly FakeFinancialProject[] Projects =
    [
        Project("P-PI", (PpmRole.PrincipalInvestigator, EmployeeId)),
        Project("P-BOTH", (PpmRole.PrincipalInvestigator, EmployeeId), (PpmRole.ProjectManager, EmployeeId)),
        Project("P-PM", (PpmRole.ProjectManager, EmployeeId), (PpmRole.PrincipalInvestigator, OtherEmployeeId)),
        Project("P-CLOSED", (PpmRole.PrincipalInvestigator, EmployeeId)),
        Project("P-OTHER", (PpmRole.PrincipalInvestigator, OtherEmployeeId)),
    ];

    private static readonly FacultyPortfolioRecord[] Records =
    [
        Record("P-PI", "ACTIVE", budget: 100, expenses: 40, commitments: 10, end: new DateTime(2027, 6, 30)),
        Record("P-PI", "ACTIVE", budget: 50, expenses: 5, commitments: 0, end: new DateTime(2027, 9, 30)),
        Record("P-BOTH", "ACTIVE", budget: 200, expenses: 150, commitments: 25, end: new DateTime(2026, 12, 31)),
        Record("P-PM", "ACTIVE", budget: 80, expenses: 90, commitments: 0, end: null),
        Record("P-CLOSED", "CLOSED", budget: 999, expenses: 0, commitments: 0, end: new DateTime(2025, 1, 1)),
        Record("P-OTHER", "ACTIVE", budget: 999, expenses: 0, commitments: 0, end: new DateTime(2027, 1, 1)),
    ];

    [Fact]
    public async Task Returns_only_the_users_active_projects_with_roles_and_totals()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var datamart = new FakeDatamartService(portfolio: Records);

        var response = await CreateDispatcher(ctx, datamart).ExecuteAsync(Request(), user.Id.ToString(), default);

        response.Ok.Should().BeTrue();
        var data = DataOf(response);
        data["projectCount"]!.GetValue<int>().Should().Be(3);

        var projects = data["projects"]!.AsArray();
        projects.Select(p => p!["projectNumber"]!.GetValue<string>())
            .Should().Equal("P-BOTH", "P-PI", "P-PM");
        projects.Select(p => string.Join(",", p!["roles"]!.AsArray().Select(r => r!.GetValue<string>())))
            .Should().Equal("PI,PM", "PI", "PM");

        var piProject = projects[1]!;
        piProject["projectEndDate"]!.GetValue<string>().Should().Be("2027-09-30");
        piProject["totals"]!["budget"]!.GetValue<decimal>().Should().Be(150);
        piProject["totals"]!["balance"]!.GetValue<decimal>().Should().Be(95);

        data["totals"]!["budget"]!.GetValue<decimal>().Should().Be(430);
        data["totals"]!["balance"]!.GetValue<decimal>().Should().Be(110);
    }

    [Fact]
    public async Task Ignores_arguments_that_name_another_user()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var datamart = new FakeDatamartService(portfolio: Records);
        var arguments = JsonDocument.Parse($$"""{"employeeId":"{{OtherEmployeeId}}"}""").RootElement;

        var response = await CreateDispatcher(ctx, datamart).ExecuteAsync(Request(arguments), user.Id.ToString(), default);

        DataOf(response)["projects"]!.AsArray()
            .Select(p => p!["projectNumber"]!.GetValue<string>())
            .Should().NotContain("P-OTHER");
    }

    [Fact]
    public async Task Admin_passes_through_the_admin_bypass()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.Admin);

        var response = await CreateDispatcher(ctx, new FakeDatamartService(portfolio: Records))
            .ExecuteAsync(Request(), user.Id.ToString(), default);

        response.Ok.Should().BeTrue();
    }

    [Theory]
    [InlineData(Role.Names.FinancialViewer)]
    [InlineData(Role.Names.System)]
    [InlineData(null)]
    public async Task Rejects_users_without_the_assistant_role_before_reading_data(string? role)
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, role);
        var datamart = new FakeDatamartService();

        var response = await CreateDispatcher(ctx, datamart).ExecuteAsync(Request(), user.Id.ToString(), default);

        response.Ok.Should().BeFalse();
        response.Error!.Code.Should().Be("unauthorized");
        datamart.ReportCalls.Should().Be(0);
    }

    [Theory]
    [InlineData("not-a-guid")]
    [InlineData("00000000-0000-0000-0000-000000000001")]
    public async Task Rejects_unknown_user_references(string userReference)
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var datamart = new FakeDatamartService();

        var response = await CreateDispatcher(ctx, datamart).ExecuteAsync(Request(), userReference, default);

        response.Error!.Code.Should().Be("unauthorized");
        datamart.ReportCalls.Should().Be(0);
    }

    [Fact]
    public async Task Project_detail_breaks_an_own_project_down_by_task_and_category()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var datamart = new FakeDatamartService(portfolio:
        [
            Record("P-PI", "ACTIVE", budget: 100, expenses: 40, commitments: 10, end: null, task: "1", category: "05 - Supplies"),
            Record("P-PI", "ACTIVE", budget: 20, expenses: 5, commitments: 0, end: null, task: "1", category: "07 - Travel"),
            Record("P-PI", "ACTIVE", budget: 50, expenses: 5, commitments: 0, end: null, task: "2", category: "01 - Salaries and Wages"),
            Record("P-PI", "CLOSED", budget: 999, expenses: 0, commitments: 0, end: null, task: "3"),
        ]);

        var response = await CreateDispatcher(ctx, datamart)
            .ExecuteAsync(Request(ProjectArgument("p-pi"), PortfolioToolManifest.GetProjectDetail), user.Id.ToString(), default);

        response.Ok.Should().BeTrue();
        var data = DataOf(response);
        data["projectNumber"]!.GetValue<string>().Should().Be("P-PI");
        data["roles"]!.AsArray().Select(r => r!.GetValue<string>()).Should().Equal("PI");
        data["financialDepartmentCode"]!.GetValue<string>().Should().Be("ORG001");
        data["award"].Should().BeNull();
        data["totals"]!["balance"]!.GetValue<decimal>().Should().Be(110);
        data["categories"]!.AsArray().Select(c => c!["category"]!.GetValue<string>())
            .Should().Equal("Salaries and Wages", "Supplies", "Travel");

        var tasks = data["tasks"]!.AsArray();
        tasks.Select(t => t!["taskNumber"]!.GetValue<string>()).Should().Equal("1", "2");
        tasks[0]!["totals"]!["budget"]!.GetValue<decimal>().Should().Be(120);
        tasks[0]!["categories"]!.AsArray().Select(c => c!["category"]!.GetValue<string>())
            .Should().Equal("Supplies", "Travel");
    }

    [Fact]
    public async Task Project_detail_includes_award_terms_for_sponsored_projects()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var row = Record("P-PI", "ACTIVE", budget: 100, expenses: 0, commitments: 0, end: new DateTime(2027, 6, 30));
        row.AwardNumber = "AWD-1";
        row.PrimarySponsorName = "National Science Foundation";
        row.ProjectBurdenCostRate = "0.575";
        row.ProjectBurdenScheduleBase = "MTDC - Modified Total Direct Costs";
        row.CostShareRequiredBySponsor = "No";
        row.AwardEndDate = new DateTime(2027, 6, 30);
        var datamart = new FakeDatamartService(portfolio: [row]);

        var response = await CreateDispatcher(ctx, datamart)
            .ExecuteAsync(Request(ProjectArgument("P-PI"), PortfolioToolManifest.GetProjectDetail), user.Id.ToString(), default);

        var award = DataOf(response)["award"]!;
        award["number"]!.GetValue<string>().Should().Be("AWD-1");
        award["sponsor"]!.GetValue<string>().Should().Be("National Science Foundation");
        award["indirectRate"]!.GetValue<string>().Should().Be("57.5%");
        award["burdenStructure"]!.GetValue<string>().Should().Be("MTDC");
        award["costShareRequired"]!.GetValue<string>().Should().Be("No");
        award["endDate"]!.GetValue<string>().Should().Be("2027-06-30");
        award["flowThroughFunds"].Should().BeNull();
    }

    [Theory]
    [InlineData(OtherProjectArgument)]
    [InlineData("{}")]
    public async Task Project_detail_rejects_projects_the_user_is_not_on_before_reading_data(string arguments)
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var datamart = new FakeDatamartService(portfolio: Records);

        var response = await CreateDispatcher(ctx, datamart).ExecuteAsync(
            Request(JsonDocument.Parse(arguments).RootElement, PortfolioToolManifest.GetProjectDetail), user.Id.ToString(), default);

        response.Error!.Code.Should().Be("project_not_available");
        datamart.ReportCalls.Should().Be(0);
    }

    [Fact]
    public async Task Project_costs_summarize_the_last_year_without_listing_personnel_charges()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var thisMonth = new DateTime(DateTime.Today.Year, DateTime.Today.Month, 1);
        var datamart = new FakeDatamartService(costs:
        [
            Cost("P-PI", 1, thisMonth, "05 - Supplies", 300, "Microscope slides"),
            Cost("P-PI", 2, thisMonth.AddMonths(-1), "01 - Salaries and Wages", 5000),
            Cost("P-PI", 3, thisMonth.AddMonths(-1), "02 - Fringe Benefits", 1500),
            Cost("P-PI", 4, thisMonth.AddMonths(-2), "07 - Travel", 800),
            Cost("P-PI", 5, thisMonth.AddMonths(-13), "05 - Supplies", 9999),
            Cost("P-OTHER", 6, thisMonth, "05 - Supplies", 7777),
        ]);

        var response = await CreateDispatcher(ctx, datamart)
            .ExecuteAsync(Request(ProjectArgument("P-PI"), PortfolioToolManifest.GetProjectCosts), user.Id.ToString(), default);

        response.Ok.Should().BeTrue();
        var data = DataOf(response);
        data["transactionCount"]!.GetValue<int>().Should().Be(4);
        data["totalAmount"]!.GetValue<decimal>().Should().Be(7600);
        data["byMonth"]!.AsArray().Select(m => m!["amount"]!.GetValue<decimal>()).Should().Equal(800, 6500, 300);
        data["byCategory"]!.AsArray().Select(c => c!["category"]!.GetValue<string>())
            .Should().Equal("Salaries and Wages", "Fringe Benefits", "Travel", "Supplies");
        data["recentItems"]!.AsArray().Select(i => i!["category"]!.GetValue<string>())
            .Should().Equal("Supplies", "Travel");
        data["recentItems"]![0]!["description"]!.GetValue<string>().Should().Be("Microscope slides");
        data["recentItems"]![0]!["expenditureType"]!.GetValue<string>().Should().Be("Item");
        data["recentItems"]![0]!["expenditureTypeCode"]!.GetValue<string>().Should().Be("DEMO");
        data["personnelItemsNotListed"]!.GetValue<int>().Should().Be(2);
    }

    [Fact]
    public async Task Project_costs_reject_projects_the_user_is_not_on_before_reading_data()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var datamart = new FakeDatamartService(costs: []);

        var response = await CreateDispatcher(ctx, datamart).ExecuteAsync(
            Request(JsonDocument.Parse(OtherProjectArgument).RootElement, PortfolioToolManifest.GetProjectCosts),
            user.Id.ToString(), default);

        response.Error!.Code.Should().Be("project_not_available");
        datamart.ReportCalls.Should().Be(0);
    }

    [Fact]
    public async Task Projection_summarizes_runway_and_merges_personnel_without_monthly_amounts()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var datamart = new FakeDatamartService(projection: new ProjectProjectionResult
        {
            Categories =
            [
                Category("05 - Supplies", 0, remaining: 1000, unsplit: 2),
                Category("01 - Salaries and Wages", 1, remaining: 3000, unsplit: 2),
                Category("02 - Fringe Benefits", 1, remaining: 900, unsplit: 2),
            ],
            Periods =
            [
                Period("2026-09", "actual", "05 - Supplies", 0, projected: 0, remaining: 1200),
                Period("2026-10", "blended", "05 - Supplies", 0, projected: 200, remaining: 800),
                Period("2026-11", "projected", "05 - Supplies", 0, projected: 300, remaining: 500),
                Period("2026-12", "projected", "05 - Supplies", 0, projected: 300, remaining: 200),
                Period("2026-10", "blended", "01 - Salaries and Wages", 1, projected: 1000, remaining: 2000),
                Period("2026-11", "projected", "01 - Salaries and Wages", 1, projected: 1000, remaining: 1000),
                Period("2026-12", "projected", "01 - Salaries and Wages", 1, projected: 1500, remaining: -500),
                Period("2026-10", "blended", "02 - Fringe Benefits", 1, projected: 300, remaining: 600),
                Period("2026-11", "projected", "02 - Fringe Benefits", 1, projected: 300, remaining: 300),
                Period("2026-12", "projected", "02 - Fringe Benefits", 1, projected: 450, remaining: -150),
            ],
        });

        var response = await CreateDispatcher(ctx, datamart)
            .ExecuteAsync(Request(ProjectArgument("P-PI"), PortfolioToolManifest.GetProjection), user.Id.ToString(), default);

        response.Ok.Should().BeTrue();
        datamart.LastHistoryMonths.Should().Be(3);
        var data = DataOf(response);
        data["projectedThrough"]!.GetValue<string>().Should().Be("2026-12");
        data["remainingNow"]!.GetValue<decimal>().Should().Be(4900);
        data["projectedRemaining"]!.GetValue<decimal>().Should().Be(-450);
        data["runsOutIn"]!.GetValue<string>().Should().Be("2026-12");
        data["peopleLeftOutOfSalaryProjection"]!.GetValue<int>().Should().Be(2);

        var categories = data["categories"]!.AsArray();
        categories.Select(c => c!["category"]!.GetValue<string>())
            .Should().Equal("Personnel (salaries and benefits)", "Supplies");

        var personnel = categories[0]!;
        personnel["remainingNow"]!.GetValue<decimal>().Should().Be(3900);
        personnel["monthlySpendingRate"].Should().BeNull();
        personnel["projectedRemaining"]!.GetValue<decimal>().Should().Be(-650);
        personnel["runsOutIn"]!.GetValue<string>().Should().Be("2026-12");

        var supplies = categories[1]!;
        supplies["monthlySpendingRate"]!.GetValue<decimal>().Should().Be(300);
        supplies["projectedRemaining"]!.GetValue<decimal>().Should().Be(200);
        supplies["runsOutIn"].Should().BeNull();

        data.ToJsonString().Should().NotContain("Salaries and Wages").And.NotContain("Fringe");
    }

    [Fact]
    public async Task Projection_rejects_projects_the_user_is_not_on_before_reading_data()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);
        var datamart = new FakeDatamartService(projection: new ProjectProjectionResult());

        var response = await CreateDispatcher(ctx, datamart).ExecuteAsync(
            Request(JsonDocument.Parse(OtherProjectArgument).RootElement, PortfolioToolManifest.GetProjection),
            user.Id.ToString(), default);

        response.Error!.Code.Should().Be("project_not_available");
        datamart.ReportCalls.Should().Be(0);
    }

    [Fact]
    public async Task Rejects_unknown_tools()
    {
        await using var ctx = TestDbContextFactory.CreateInMemory();
        var user = await SeedUserAsync(ctx, Role.Names.AssistantUser);

        var response = await CreateDispatcher(ctx, new FakeDatamartService(portfolio: Records))
            .ExecuteAsync(Request(toolName: "delete_everything"), user.Id.ToString(), default);

        response.Error!.Code.Should().Be("unknown_tool");
    }

    private static PortfolioToolDispatcher CreateDispatcher(AppDbContext ctx, FakeDatamartService datamart)
    {
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddAuthorizationPolicies();
        var authorization = services.BuildServiceProvider().GetRequiredService<IAuthorizationService>();

        return new PortfolioToolDispatcher(
            new UserService(NullLogger<UserService>.Instance, ctx),
            authorization,
            new PpmPortfolioService(
                new ThrowingFinancialApiService(),
                new FakePpmPortfolioReader(Projects),
                Options.Create(new FeatureFlagOptions { UseGraphQLAPI = false })),
            datamart,
            NullLogger<PortfolioToolDispatcher>.Instance);
    }

    private sealed class ThrowingFinancialApiService : IFinancialApiService
    {
        public IAggieEnterpriseClient GetClient() =>
            throw new InvalidOperationException("The assistant reads PPM membership from the snapshot reader.");
    }

    private static async Task<User> SeedUserAsync(AppDbContext ctx, string? roleName)
    {
        var user = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "tester",
            IamId = "IAM-1000",
            EmployeeId = EmployeeId,
        };
        ctx.Users.Add(user);

        if (roleName is not null)
        {
            var role = new Role { Name = roleName };
            ctx.Roles.Add(role);
            ctx.Permissions.Add(new Permission { User = user, Role = role });
        }

        await ctx.SaveChangesAsync();
        return user;
    }

    private static ToolExecutionRequest Request(JsonElement? arguments = null, string toolName = PortfolioToolManifest.GetMyPortfolio) =>
        new(
            CaesAiProtocol.CurrentVersion,
            Guid.NewGuid(),
            "call-1",
            toolName,
            "manifest-hash",
            arguments ?? JsonDocument.Parse("{}").RootElement,
            "context-token");

    private static JsonElement ProjectArgument(string projectNumber) =>
        JsonDocument.Parse(JsonSerializer.Serialize(new { projectNumber })).RootElement;

    private static JsonNode DataOf(ToolExecutionResponse response) =>
        JsonNode.Parse(JsonSerializer.Serialize(response.Output!.Data, JsonSerializerOptions.Web))!;

    private static FakeFinancialProject Project(string number, params (string Role, string EmployeeId)[] members) =>
        new(number, members.Select(m => new FakeFinancialProjectTeamMember(m.Role, m.EmployeeId, m.EmployeeId, null)).ToArray(), []);

    private static ProjectProjectionCategory Category(string category, int isPersonnel, decimal remaining, int unsplit) =>
        new()
        {
            ExpenditureCategory = category,
            IsPersonnel = isPersonnel,
            Budget = remaining,
            RemainingNow = remaining,
            UnsplitPeople = unsplit,
        };

    private static ProjectProjectionPeriod Period(
        string month, string kind, string category, int isPersonnel, decimal projected, decimal remaining) =>
        new()
        {
            Month = month,
            Kind = kind,
            ExpenditureCategory = category,
            IsPersonnel = isPersonnel,
            ProjectedAmount = projected,
            Remaining = remaining,
        };

    private static ProjectCostRecord Cost(
        string number, long transaction, DateTime date, string category, decimal amount, string? comment = null) =>
        new()
        {
            TransactionNumber = transaction,
            ProjectNumber = number,
            TaskNumber = "1",
            ExpenditureCategory = category,
            ExpenditureType = "DEMO - Item",
            ExpenditureItemDate = date,
            AccountingDate = date,
            Comment = comment,
            BurdenedCost = amount,
        };

    private static FacultyPortfolioRecord Record(
        string number, string status, decimal budget, decimal expenses, decimal commitments, DateTime? end,
        string task = "1", string category = "05 - Supplies") =>
        new()
        {
            ProjectNumber = number,
            TaskNum = task,
            TaskName = $"Task {task}",
            ExpenditureCategoryName = category,
            ProjectOwningOrgCode = "ORG001",
            ProjectName = $"{number} Study",
            ProjectStatus = status,
            ProjectEndDate = end,
            PpmBudget = budget,
            PpmExpenses = expenses,
            PpmCommitments = commitments,
            PpmBudBal = budget - expenses - commitments,
        };
}
