using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using Server.Controllers;
using Server.Tests;
using server.Helpers;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.core.Services;
using server.tests.Fakes;
using server.Services;

namespace server.tests.Controllers;

public sealed class SearchControllerTests
{
    [Fact]
    public void Feature_flags_default_to_legacy_GraphQL_search()
    {
        new FeatureFlagOptions().UseGraphQLAPI.Should().BeTrue();
    }

    [Theory]
    [InlineData(false, Role.Names.Admin)]
    [InlineData(true, Role.Names.Admin)]
    [InlineData(false, Role.Names.FinancialViewer)]
    [InlineData(true, Role.Names.FinancialViewer)]
    public async Task SearchProjects_preserves_normalization_merge_order_keywords_and_limit(bool imported, string role)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        using var cts = new CancellationTokenSource();
        var exact = new ProjectSearchRecord("ABC", "Bravo");
        ProjectSearchRecord[] byName = [new("abc", "Duplicate"), new("", "Ignore"), new("Z", "Zulu"), new("A", "alpha"), new("C", "Charlie")];
        ProjectSearchRecord[] byNumber = [new("D", "delta"), new("E", "Echo"), new("F", "Foxtrot")];
        var financial = new FakeFinancialApiService { ExactProject = exact, SearchByName = byName, SearchByNumber = byNumber };
        var datamart = new FakeDatamartService { Projects = new[] { exact }.Concat(byName).Concat(byNumber).ToArray() };
        var controller = CreateController(ctx, CreateAuthorizationService(), [role], datamart, financial, useGraphQLAPI: !imported);

        var result = await controller.SearchProjects("  ab c  ", cts.Token);

        var projects = result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeOfType<SearchController.SearchProject[]>().Which;
        projects.Select(p => p.ProjectNumber).Should().Equal("A", "ABC", "C", "D", "E");
        projects[1].Keywords.Should().Equal("Bravo", "ABC");
        projects.Should().OnlyContain(p => p.ProjectPiIamId == null);
        if (imported)
        {
            financial.SearchQueries.Should().BeEmpty();
            datamart.ProjectQueries.Should().Equal(("ab%c", "AB C", cts.Token));
        }
        else
        {
            datamart.ProjectQueries.Should().BeEmpty();
            financial.SearchQueries.Should().Equal(("ab%c", null, "AB C", cts.Token), (null, "ab%c", "AB C", cts.Token));
        }
    }

    [Theory]
    [InlineData(false, null, Role.Names.FinancialViewer)]
    [InlineData(true, null, Role.Names.FinancialViewer)]
    [InlineData(false, "  ", Role.Names.FinancialViewer)]
    [InlineData(true, "  ", Role.Names.FinancialViewer)]
    [InlineData(false, " ab ", Role.Names.FinancialViewer)]
    [InlineData(true, " ab ", Role.Names.FinancialViewer)]
    [InlineData(false, "ABC", "Restricted")]
    [InlineData(true, "ABC", "Restricted")]
    public async Task SearchProjects_skips_both_sources_for_short_or_restricted_requests(bool imported, string? query, string role)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var financial = new FakeFinancialApiService();
        var datamart = new FakeDatamartService();
        var controller = CreateController(ctx, CreateAuthorizationService(), [role], datamart, financial, useGraphQLAPI: !imported);

        var result = await controller.SearchProjects(query, CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeAssignableTo<IEnumerable<SearchController.SearchProject>>().Which.Should().BeEmpty();
        financial.SearchQueries.Should().BeEmpty();
        datamart.ProjectQueries.Should().BeEmpty();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SearchProjects_returns_empty_when_source_has_no_matches(bool imported)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var controller = CreateController(ctx, CreateAuthorizationService(), [Role.Names.FinancialViewer], useGraphQLAPI: !imported);
        var result = await controller.SearchProjects("NO MATCH", CancellationToken.None);
        result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeOfType<SearchController.SearchProject[]>().Which.Should().BeEmpty();
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SearchProjects_honors_cancellation_before_reading_either_source(bool imported)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        var financial = new FakeFinancialApiService();
        var datamart = new FakeDatamartService();
        var controller = CreateController(ctx, CreateAuthorizationService(), [Role.Names.Admin], datamart, financial, useGraphQLAPI: !imported);
        var act = () => controller.SearchProjects("ABC", cts.Token);
        await act.Should().ThrowAsync<OperationCanceledException>();
        financial.SearchQueries.Should().BeEmpty();
        datamart.ProjectQueries.Should().BeEmpty();
    }

    [Fact]
    public async Task SearchProjects_propagates_database_failure_without_falling_back_to_GraphQL()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var financial = new FakeFinancialApiService();
        var datamart = new FakeDatamartService { ProjectSearchError = new TimeoutException("source unavailable") };
        var controller = CreateController(ctx, CreateAuthorizationService(), [Role.Names.Admin], datamart, financial, useGraphQLAPI: false);
        var act = () => controller.SearchProjects("ABC", CancellationToken.None);
        await act.Should().ThrowAsync<TimeoutException>();
        financial.SearchQueries.Should().BeEmpty();
    }

    [Fact]
    public async Task GetCatalog_excludes_accruals_report_when_not_authorized()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            roles: []);

        var result = await controller.GetCatalog(CancellationToken.None);

        var catalog = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.SearchCatalog>().Which;

        catalog.Reports.Select(r => r.Id).Should().NotContain("accruals");
    }

    [Fact]
    public async Task GetCatalog_includes_accruals_report_when_user_has_accrual_viewer_role()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            roles: [Role.Names.AccrualViewer]);

        var result = await controller.GetCatalog(CancellationToken.None);

        var catalog = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.SearchCatalog>().Which;

        catalog.Reports.Select(r => r.Id).Should().Contain("accruals");
    }

    [Fact]
    public async Task GetCatalog_includes_accruals_report_when_user_is_admin()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            roles: [Role.Names.Admin]);

        var result = await controller.GetCatalog(CancellationToken.None);

        var catalog = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.SearchCatalog>().Which;

        catalog.Reports.Select(r => r.Id).Should().Contain("accruals");
    }

    [Fact]
    public async Task GetCatalog_excludes_all_reports_entry_when_user_has_no_reports()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            roles: []);

        var result = await controller.GetCatalog(CancellationToken.None);

        var catalog = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.SearchCatalog>().Which;

        catalog.Reports.Select(r => r.Id).Should().NotContain("reports");
    }

    [Fact]
    public async Task GetCatalog_includes_all_reports_entry_when_user_can_view_accruals()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            roles: [Role.Names.AccrualViewer]);

        var result = await controller.GetCatalog(CancellationToken.None);

        var catalog = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.SearchCatalog>().Which;

        catalog.Reports.Select(r => r.Id).Should().Contain("reports");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task SearchPeople_returns_empty_for_non_financial_users(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "1000000001",
                        EmployeeId = "E0000001",
                        Name = "Elisabeth Forrestel",
                        Email = "elisabeth.forrestel@ucdavis.edu",
                    },
                ]),
            roles: []);

        var result = await controller.SearchPeople("elis", CancellationToken.None);
        var payload = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IReadOnlyList<SearchController.SearchDirectoryPerson>>().Which;

        payload.Should().BeEmpty();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task SearchPeople_returns_datamart_people_for_financial_users(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "1000000001",
                        EmployeeId = "E0000001",
                        Name = "Elisabeth Forrestel",
                        Email = "elisabeth.forrestel@ucdavis.edu",
                    },
                    new SearchablePersonRecord
                    {
                        IamId = "1000000002",
                        EmployeeId = "E0000002",
                        Name = "Edward Spang",
                        Email = "esspang@ucdavis.edu",
                    },
                ]),
            roles: [Role.Names.FinancialViewer]);

        var result = await controller.SearchPeople("spang", CancellationToken.None);
        var payload = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IReadOnlyList<SearchController.SearchDirectoryPerson>>().Which;

        payload.Should().ContainSingle();
        payload.Select(p => p.IamId).Should().Contain("1000000002");
        payload.Select(p => p.Id).Should().Contain("1000000002");
        payload.Select(p => p.Name).Should().Contain("Edward Spang");
        payload.SelectMany(p => p.Keywords).Should().Contain("esspang@ucdavis.edu");
        payload.SelectMany(p => p.Keywords).Should().NotContain("E0000002");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task SearchPeople_reports_is_project_manager_when_person_manages_projects(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "1000000003",
                        EmployeeId = "PM000003",
                        Name = "Patty Manager",
                        Email = "patty@ucdavis.edu",
                    },
                ]),
            roles: [Role.Names.FinancialViewer],
            projectManagerEmployeeIds: ["PM000003"]);

        var result = await controller.SearchPeople("patty", CancellationToken.None);
        var payload = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IReadOnlyList<SearchController.SearchDirectoryPerson>>().Which;

        payload.Should().ContainSingle().Which.IsProjectManager.Should().BeTrue();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task SearchPeople_limits_results_to_top_five_for_financial_users(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople: Enumerable.Range(1, 7)
                    .Select(i => new SearchablePersonRecord
                    {
                        IamId = $"100000000{i}",
                        EmployeeId = $"E000000{i}",
                        Name = $"Person {i}",
                        Email = $"person{i}@ucdavis.edu",
                    })
                    .ToArray()),
            roles: [Role.Names.FinancialViewer]);

        var result = await controller.SearchPeople("person", CancellationToken.None);
        var payload = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IReadOnlyList<SearchController.SearchDirectoryPerson>>().Which;

        payload.Should().HaveCount(5);
        payload.Select(p => p.IamId).Should().ContainInOrder(
            "1000000001",
            "1000000002",
            "1000000003",
            "1000000004",
            "1000000005");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ResolveProjectPi_returns_pi_iam_id_when_pi_employee_id_resolves(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PI",
                        EmployeeId = "EPI",
                        Name = "Pat PI",
                        Email = "pi@ucdavis.edu",
                    },
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PM",
                        EmployeeId = "EPM",
                        Name = "Morgan PM",
                        Email = "pm@ucdavis.edu",
                    },
                ]),
            financialApiService: new FakeFinancialApiService(
                [],
                new Dictionary<string, IReadOnlyList<FakeFinancialProjectTeamMember>>
                {
                    ["ABC123"] =
                    [
                        new FakeFinancialProjectTeamMember(
                            PpmRole.PrincipalInvestigator,
                            "Pat PI",
                            "EPI",
                            "pi@ucdavis.edu"),
                        new FakeFinancialProjectTeamMember(
                            PpmRole.ProjectManager,
                            "Morgan PM",
                            "EPM",
                            "pm@ucdavis.edu"),
                    ],
                }),
            roles: [Role.Names.FinancialViewer]);

        var result = await controller.ResolveProjectPi("abc123", CancellationToken.None);

        var payload = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.ResolveProjectPiResponse>().Which;
        payload.IamId.Should().Be("IAM-PI");
        payload.ProjectNumber.Should().Be("ABC123");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ResolveProjectPi_falls_back_to_pm_when_project_is_orphaned(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PM",
                        EmployeeId = "EPM",
                        Name = "Morgan PM",
                        Email = "pm@ucdavis.edu",
                    },
                ]),
            financialApiService: new FakeFinancialApiService(
                [],
                new Dictionary<string, IReadOnlyList<FakeFinancialProjectTeamMember>>
                {
                    ["ABC123"] =
                    [
                        new FakeFinancialProjectTeamMember(
                            PpmRole.ProjectManager,
                            "Morgan PM",
                            "EPM",
                            "pm@ucdavis.edu"),
                    ],
                }),
            roles: [Role.Names.FinancialViewer]);

        var result = await controller.ResolveProjectPi("ABC123", CancellationToken.None);

        var payload = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.ResolveProjectPiResponse>().Which;
        payload.IamId.Should().Be("IAM-PM");
        payload.ProjectNumber.Should().Be("ABC123");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ResolveProjectPi_does_not_fallback_to_pm_when_pi_exists_but_cannot_resolve(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var authorizationService = CreateAuthorizationService();

        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PM",
                        EmployeeId = "EPM",
                        Name = "Morgan PM",
                        Email = "pm@ucdavis.edu",
                    },
                ]),
            financialApiService: new FakeFinancialApiService(
                [],
                new Dictionary<string, IReadOnlyList<FakeFinancialProjectTeamMember>>
                {
                    ["ABC123"] =
                    [
                        new FakeFinancialProjectTeamMember(
                            PpmRole.PrincipalInvestigator,
                            "Pat PI",
                            "EPI-MISSING",
                            "missing-pi@ucdavis.edu"),
                        new FakeFinancialProjectTeamMember(
                            PpmRole.ProjectManager,
                            "Morgan PM",
                            "EPM",
                            "pm@ucdavis.edu"),
                    ],
                }),
            roles: [Role.Names.FinancialViewer]);

        var result = await controller.ResolveProjectPi("ABC123", CancellationToken.None);

        result.Should().BeOfType<NotFoundResult>();
    }

    [Theory]
    [InlineData(PpmRole.PrincipalInvestigator, "EPI", true)]
    [InlineData(PpmRole.PrincipalInvestigator, "EPI", false)]
    [InlineData(PpmRole.ProjectManager, "EPM", true)]
    [InlineData(PpmRole.ProjectManager, "EPM", false)]
    public async Task ResolveProjectPi_allows_assigned_pi_or_pm_without_financial_access(
        string callerProjectRole,
        string callerEmployeeId, bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var userId = Guid.NewGuid();
        ctx.Users.Add(new User
        {
            Id = userId,
            Kerberos = "projectuser",
            IamId = "IAM-CALLER",
            EmployeeId = callerEmployeeId,
        });
        await ctx.SaveChangesAsync();

        var authorizationService = CreateAuthorizationService();
        IReadOnlyList<string> roles = callerProjectRole == PpmRole.ProjectManager
            ? [Role.Names.ProjectManager]
            : [];
        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PI",
                        EmployeeId = "EPI",
                        Name = "Pat PI",
                        Email = "pi@ucdavis.edu",
                    },
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PM",
                        EmployeeId = "EPM",
                        Name = "Morgan PM",
                        Email = "pm@ucdavis.edu",
                    },
                ]),
            financialApiService: new FakeFinancialApiService(
                [],
                new Dictionary<string, IReadOnlyList<FakeFinancialProjectTeamMember>>
                {
                    ["ABC123"] =
                    [
                        new FakeFinancialProjectTeamMember(
                            PpmRole.PrincipalInvestigator,
                            "Pat PI",
                            "EPI",
                            "pi@ucdavis.edu"),
                        new FakeFinancialProjectTeamMember(
                            PpmRole.ProjectManager,
                            "Morgan PM",
                            "EPM",
                            "pm@ucdavis.edu"),
                    ],
                }),
            roles: roles,
            userId: userId);

        var result = await controller.ResolveProjectPi("abc123", CancellationToken.None);

        var payload = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.ResolveProjectPiResponse>().Which;
        payload.IamId.Should().Be("IAM-PI");
        payload.ProjectNumber.Should().Be("ABC123");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task ResolveProjectPi_forbids_project_manager_not_assigned_to_requested_project(bool useGraphQLAPI)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var userId = Guid.NewGuid();
        ctx.Users.Add(new User
        {
            Id = userId,
            Kerberos = "otherpm",
            IamId = "IAM-OTHER-PM",
            EmployeeId = "EOTHER",
        });
        await ctx.SaveChangesAsync();

        var authorizationService = CreateAuthorizationService();
        var controller = CreateController(
            ctx,
            authorizationService,
            useGraphQLAPI: useGraphQLAPI,
            datamartService: new FakeDatamartService(
                searchPeople:
                [
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PI",
                        EmployeeId = "EPI",
                        Name = "Pat PI",
                        Email = "pi@ucdavis.edu",
                    },
                    new SearchablePersonRecord
                    {
                        IamId = "IAM-PM",
                        EmployeeId = "EPM",
                        Name = "Morgan PM",
                        Email = "pm@ucdavis.edu",
                    },
                ]),
            financialApiService: new FakeFinancialApiService(
                [],
                new Dictionary<string, IReadOnlyList<FakeFinancialProjectTeamMember>>
                {
                    ["ABC123"] =
                    [
                        new FakeFinancialProjectTeamMember(
                            PpmRole.PrincipalInvestigator,
                            "Pat PI",
                            "EPI",
                            "pi@ucdavis.edu"),
                        new FakeFinancialProjectTeamMember(
                            PpmRole.ProjectManager,
                            "Morgan PM",
                            "EPM",
                            "pm@ucdavis.edu"),
                    ],
                }),
            roles: [Role.Names.ProjectManager],
            userId: userId);

        var result = await controller.ResolveProjectPi("ABC123", CancellationToken.None);

        result.Should().BeOfType<ForbidResult>();
    }

    private static IAuthorizationService CreateAuthorizationService()
    {
        var services = new ServiceCollection();
        services.AddLogging(b => b.AddDebug().SetMinimumLevel(LogLevel.Trace));
        services.AddAuthorizationPolicies();
        var provider = services.BuildServiceProvider();
        return provider.GetRequiredService<IAuthorizationService>();
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Team_projects_preserve_award_inclusion_deduplication_and_pi_navigation(bool useGraphQLAPI)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var userId = Guid.NewGuid();
        ctx.Users.Add(new User { Id = userId, Kerberos = "fixture", IamId = "IAM-SELF", EmployeeId = "SELF" });
        await ctx.SaveChangesAsync();
        FakeFinancialProject[] projects =
        [
            new("P1", [new(PpmRole.PrincipalInvestigator, "Zed", "Z", null),
                new(PpmRole.PrincipalInvestigator, "Alice", "A", null),
                new(PpmRole.ProjectManager, "Self", "SELF", null)],
                [new(PpmRole.PrincipalInvestigator, "Self", "SELF", null)]),
            new("P2", [new(PpmRole.PrincipalInvestigator, "Unmapped", "MISSING", null)],
                [new(PpmRole.PrincipalInvestigator, "Self", "SELF", null)])
        ];
        var controller = CreateController(ctx, CreateAuthorizationService(), [],
            new FakeDatamartService([new SearchablePersonRecord { IamId = "IAM-A", EmployeeId = "A", Name = "Alice" },
                new SearchablePersonRecord { IamId = "IAM-Z", EmployeeId = "Z", Name = "Zed" }]),
            new FakeFinancialApiService([], null, projects), userId: userId, useGraphQLAPI: useGraphQLAPI);
        var result = (await controller.GetProjectsWhereCurrentUserIsTeamMember(default)).Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<SearchController.SearchTeamMemberProjectsResponse>().Which;
        result.MyProjects.Select(p => p.ProjectNumber).Should().Equal("P1", "P2");
        result.MyManagedProjects.Should().ContainSingle().Which.ProjectNumber.Should().Be("P1");
        result.Projects.Should().HaveCount(2);
        result.Projects[0].ProjectPiIamId.Should().Be("IAM-A");
        result.Projects[1].ProjectPiIamId.Should().BeNull();
        result.PrincipalInvestigators.Select(p => p.IamId).Should().Equal("IAM-A", "IAM-Z");
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Resolve_access_uses_selected_membership_source(bool useGraphQLAPI)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var id = Guid.NewGuid();
        ctx.Users.Add(new User { Id = id, Kerberos = "fixture", IamId = "IAM-SELF", EmployeeId = "SELF" });
        await ctx.SaveChangesAsync();
        var reader = new FakePpmPortfolioReader([new("P1", [new(PpmRole.PrincipalInvestigator, "Self", "SELF", null)], [])]);
        var controller = CreateController(ctx, CreateAuthorizationService(), [],
            new FakeDatamartService([new SearchablePersonRecord { IamId = "IAM-SELF", EmployeeId = "SELF", Name = "Self" }]),
            useGraphQLAPI ? new FakeFinancialApiService() : new ThrowingFinancialApiService(),
            userId: id, useGraphQLAPI: useGraphQLAPI, portfolioReader: reader);
        var result = await controller.ResolveProjectPi("P1", default);
        if (useGraphQLAPI) result.Should().BeOfType<ForbidResult>();
        else result.Should().BeOfType<OkObjectResult>();
    }

    private sealed class ThrowingFinancialApiService : IFinancialApiService
    {
        public AggieEnterpriseApi.IAggieEnterpriseClient GetClient()
            => throw new InvalidOperationException("GraphQL must not be called in imported mode.");
    }

    private static SearchController CreateController(
        AppDbContext ctx,
        IAuthorizationService authorizationService,
        IReadOnlyList<string> roles,
        IDatamartService? datamartService = null,
        IFinancialApiService? financialApiService = null,
        IEnumerable<string>? projectManagerEmployeeIds = null,
        Guid? userId = null,
        bool useGraphQLAPI = true,
        IPpmPortfolioReader? portfolioReader = null)
    {
        var httpContext = new DefaultHttpContext
        {
            User = CreateUser(roles, userId),
        };

        financialApiService ??= new FakeFinancialApiService(projectManagerEmployeeIds ?? []);
        portfolioReader ??= (financialApiService as FakeFinancialApiService)?.CreatePortfolioReader() ?? new FakePpmPortfolioReader();

        return new SearchController(
            ctx,
            financialApiService ?? new FakeFinancialApiService(projectManagerEmployeeIds ?? Array.Empty<string>()),
            authorizationService,
            datamartService ?? new FakeDatamartService(),
            Options.Create(new FeatureFlagOptions { UseGraphQLAPI = useGraphQLAPI }),
            new PpmPortfolioService(financialApiService ?? new FakeFinancialApiService(projectManagerEmployeeIds ?? []),
                portfolioReader ?? new FakePpmPortfolioReader(), Options.Create(new FeatureFlagOptions { UseGraphQLAPI = useGraphQLAPI })))
        {
            ControllerContext = new ControllerContext { HttpContext = httpContext },
        };
    }

    private static ClaimsPrincipal CreateUser(IReadOnlyList<string> roles, Guid? userId = null)
    {
        var claims = roles.Select(r => new Claim(ClaimTypes.Role, r)).ToList();
        if (userId.HasValue)
        {
            claims.Add(new Claim(Microsoft.Identity.Web.ClaimConstants.ObjectId, userId.Value.ToString()));
        }

        var identity = new ClaimsIdentity(claims, authenticationType: "Test");
        return new ClaimsPrincipal(identity);
    }

    private sealed class FakeDatamartService : IDatamartService
    {
        private readonly IReadOnlyList<SearchablePersonRecord> _searchPeople;

        public FakeDatamartService(IReadOnlyList<SearchablePersonRecord>? searchPeople = null)
        {
            _searchPeople = searchPeople ?? [];
        }

        public IReadOnlyList<ProjectSearchRecord> Projects { get; init; } = [];
        public List<(string Fuzzy, string Exact, CancellationToken Token)> ProjectQueries { get; } = [];
        public Exception? ProjectSearchError { get; init; }

        public Task<IReadOnlyList<ProjectSearchRecord>> SearchProjectsAsync(
            string fuzzyQuery, string exactProjectNumber, CancellationToken ct = default)
        {
            ProjectQueries.Add((fuzzyQuery, exactProjectNumber, ct));
            if (ProjectSearchError is not null) throw ProjectSearchError;
            return Task.FromResult(Projects);
        }

        public Task<IReadOnlyList<SearchablePersonRecord>> SearchPeopleAsync(
            string query,
            int limit,
            CancellationToken ct = default)
        {
            IEnumerable<SearchablePersonRecord> people = _searchPeople;
            if (!string.IsNullOrWhiteSpace(query))
            {
                var normalizedQuery = query.Trim();
                people = people.Where(p =>
                    p.Name.Contains(normalizedQuery, StringComparison.OrdinalIgnoreCase) ||
                    (p.Email?.Contains(normalizedQuery, StringComparison.OrdinalIgnoreCase) ?? false) ||
                    p.IamId.Contains(normalizedQuery, StringComparison.OrdinalIgnoreCase));
            }

            return Task.FromResult<IReadOnlyList<SearchablePersonRecord>>(people.Take(limit).ToArray());
        }

        public Task<SearchablePersonRecord?> GetSearchablePersonByIamIdAsync(
            string iamId,
            CancellationToken ct = default)
        {
            return Task.FromResult(_searchPeople.FirstOrDefault(p =>
                string.Equals(p.IamId, iamId, StringComparison.OrdinalIgnoreCase)));
        }

        public Task<SearchablePersonRecord?> GetSearchablePersonByEmployeeIdAsync(
            string employeeId,
            CancellationToken ct = default)
        {
            return Task.FromResult(_searchPeople.FirstOrDefault(p =>
                string.Equals(p.EmployeeId, employeeId, StringComparison.OrdinalIgnoreCase)));
        }

        public Task<IReadOnlyList<SearchablePersonRecord>> GetSearchablePeopleByEmployeeIdsAsync(
            IEnumerable<string> employeeIds,
            CancellationToken ct = default)
        {
            var employeeIdSet = employeeIds.ToHashSet(StringComparer.OrdinalIgnoreCase);
            return Task.FromResult<IReadOnlyList<SearchablePersonRecord>>(
                _searchPeople.Where(p => employeeIdSet.Contains(p.EmployeeId)).ToArray());
        }

        public Task<SearchablePersonRecord?> GetSearchablePersonByEmailAsync(
            string email,
            CancellationToken ct = default)
        {
            return Task.FromResult(_searchPeople.FirstOrDefault(p =>
                string.Equals(p.Email, email, StringComparison.OrdinalIgnoreCase)));
        }

        public Task<IReadOnlyList<EmployeeAccrualBalanceRecord>> GetEmployeeAccrualBalancesAsync(
            DateTime startDate,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
        {
            throw new NotImplementedException();
        }

        public Task<IReadOnlyList<FacultyPortfolioRecord>> GetFacultyPortfolioAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
        {
            throw new NotImplementedException();
        }

        public Task<IReadOnlyList<PositionBudgetRecord>> GetPositionBudgetsAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
        {
            throw new NotImplementedException();
        }

        public Task<IReadOnlyList<GLPPMReconciliationRecord>> GetGLPPMReconciliationAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
        {
            throw new NotImplementedException();
        }

        public Task<IReadOnlyList<GLTransactionRecord>> GetGLTransactionListingsAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
        {
            throw new NotImplementedException();
        }

        public Task<ProjectProjectionResult> GetProjectProjectionAsync(
            string projectNumber,
            int historyMonths,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
        {
            throw new NotImplementedException();
        }

        public Task<IReadOnlyList<ProjectCostRecord>> GetProjectCostsAsync(
            string projectNumber,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
        {
            throw new NotImplementedException();
        }

        public Task<IReadOnlyList<DepartmentBalanceRow>> GetGlBalanceSummaryAsync(
            DepartmentBalancesQuery query,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<DepartmentBalanceOption>> GetGlBalanceFilterOptionsAsync(
            DepartmentBalancesOptionsQuery query,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<PositionBudgetRecord>> GetStaffingListAsync(StaffingListQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<StaffingEmployeeOption>> SearchStaffingEmployeesAsync(string query, CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<DepartmentBalanceOption>> GetFinancialDepartmentsAsync(CancellationToken ct = default)
            => throw new NotImplementedException();
    }
}
