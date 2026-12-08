using System.Security.Claims;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Server.Controllers;
using Server.Tests;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.tests.Fakes;

namespace server.tests.Controllers;

public sealed class StaffingListControllerTests
{
    private static readonly IReadOnlyList<PositionBudgetRecord> Rows =
    [
        new() { EmployeeId = "10000001", PositionNumber = "40000001", FundCode = "13U00", InSelection = true },
    ];

    [Fact]
    public async Task Query_returns_bad_request_when_no_selector()
    {
        var controller = MakeController(new FakeDatamartService());

        var result = await controller.QueryAsync(new StaffingListQuery(), CancellationToken.None);

        result.Should().BeOfType<BadRequestObjectResult>();
    }

    [Fact]
    public async Task Query_returns_bad_request_when_both_selectors()
    {
        var controller = MakeController(new FakeDatamartService());

        var result = await controller.QueryAsync(
            new StaffingListQuery { FinancialDepartments = ["ADNO001"], EmployeeIds = ["10000001"] },
            CancellationToken.None);

        result.Should().BeOfType<BadRequestObjectResult>();
    }

    [Fact]
    public async Task Query_ignores_blank_codes()
    {
        var controller = MakeController(new FakeDatamartService());

        var result = await controller.QueryAsync(
            new StaffingListQuery { FinancialDepartments = ["  "] }, CancellationToken.None);

        result.Should().BeOfType<BadRequestObjectResult>();
    }

    [Fact]
    public async Task Query_returns_rows_for_departments()
    {
        var datamart = new FakeDatamartService(staffingRows: Rows);
        var controller = MakeController(datamart);

        var result = await controller.QueryAsync(
            new StaffingListQuery { FinancialDepartments = [" ADNO001 "] }, CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeEquivalentTo(Rows);
        datamart.LastStaffingQuery!.FinancialDepartments.Should().Equal("ADNO001");
        datamart.LastStaffingQuery.EmployeeIds.Should().BeNullOrEmpty();
    }

    [Fact]
    public async Task Query_returns_rows_for_employees()
    {
        var datamart = new FakeDatamartService(staffingRows: Rows);
        var controller = MakeController(datamart);

        var result = await controller.QueryAsync(
            new StaffingListQuery { EmployeeIds = ["10000001"] }, CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>();
        datamart.LastStaffingQuery!.EmployeeIds.Should().Equal("10000001");
        datamart.LastStaffingQuery.FinancialDepartments.Should().BeNullOrEmpty();
    }

    [Fact]
    public async Task Employees_returns_empty_without_calling_datamart_for_short_query()
    {
        var datamart = new FakeDatamartService();
        var controller = MakeController(datamart);

        var result = await controller.EmployeesAsync(" ab ", CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IEnumerable<StaffingEmployeeOption>>().Which.Should().BeEmpty();
        datamart.LastPeopleQuery.Should().BeNull();
    }

    [Fact]
    public async Task Employees_searches_people_through_the_shared_search()
    {
        var people = new List<SearchablePersonRecord>
        {
            new() { IamId = "1000000001", EmployeeId = "10000001", Name = "Pat Smith", Email = "pat@example.com" },
        };
        var datamart = new FakeDatamartService(searchPeople: people);
        var controller = MakeController(datamart);

        var result = await controller.EmployeesAsync("  smi ", CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeEquivalentTo(
            new[] { new StaffingEmployeeOption { EmployeeId = "10000001", Name = "Pat Smith" } });
        datamart.LastPeopleQuery.Should().Be("smi");
        datamart.LastPeopleLimit.Should().Be(20);
    }

    [Fact]
    public async Task Departments_returns_options()
    {
        var departments = new List<DepartmentBalanceOption>
        {
            new() { Code = "AAES00C", Name = "CA&ES", Level = "Parent" },
            new() { Code = "ADNO001", Name = "Dean's Office", Level = "Leaf" },
        };
        var controller = MakeController(new FakeDatamartService(departments: departments));

        var result = await controller.DepartmentsAsync(CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeEquivalentTo(departments);
    }

    [Fact]
    public async Task WhatIf_returns_no_content_when_nothing_is_saved()
    {
        using AppDbContext db = TestDbContextFactory.CreateInMemory();

        var result = await MakeController(new FakeDatamartService(), db).GetWhatIfAsync(CancellationToken.None);

        result.Should().BeOfType<NoContentResult>();
    }

    [Fact]
    public async Task WhatIf_saves_and_replaces_the_users_draft()
    {
        using AppDbContext db = TestDbContextFactory.CreateInMemory();
        var controller = MakeController(new FakeDatamartService(), db);

        await controller.PutWhatIfAsync(Json("""{"added":[],"percents":{"a":10}}"""), CancellationToken.None);
        var put = await controller.PutWhatIfAsync(Json("""{"added":[],"percents":{"a":20}}"""), CancellationToken.None);
        var get = await controller.GetWhatIfAsync(CancellationToken.None);

        put.Should().BeOfType<NoContentResult>();
        var content = get.Should().BeOfType<ContentResult>().Which;
        content.ContentType.Should().Be("application/json");
        content.Content.Should().Be("""{"added":[],"percents":{"a":20}}""");
        db.UserReports.Should().ContainSingle(r => r.UserId == UserId && r.ReportId == "staffing_list");
    }

    [Fact]
    public async Task WhatIf_is_private_to_each_user()
    {
        using AppDbContext db = TestDbContextFactory.CreateInMemory();
        await MakeController(new FakeDatamartService(), db)
            .PutWhatIfAsync(Json("""{"added":[],"percents":{}}"""), CancellationToken.None);

        var result = await MakeController(new FakeDatamartService(), db, Guid.NewGuid())
            .GetWhatIfAsync(CancellationToken.None);

        result.Should().BeOfType<NoContentResult>();
    }

    [Fact]
    public async Task WhatIf_rejects_a_non_object()
    {
        using AppDbContext db = TestDbContextFactory.CreateInMemory();

        var result = await MakeController(new FakeDatamartService(), db)
            .PutWhatIfAsync(Json("[]"), CancellationToken.None);

        result.Should().BeOfType<BadRequestObjectResult>();
        db.UserReports.Should().BeEmpty();
    }

    private static readonly Guid UserId = Guid.Parse("11111111-1111-1111-1111-111111111111");

    private static JsonElement Json(string text) => JsonDocument.Parse(text).RootElement;

    private static StaffingListController MakeController(
        FakeDatamartService datamart, AppDbContext? db = null, Guid? userId = null) =>
        new(datamart, db ?? TestDbContextFactory.CreateInMemory())
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        [
                            new Claim(ClaimTypes.Role, Role.Names.DepartmentViewer),
                            new Claim(Microsoft.Identity.Web.ClaimConstants.ObjectId, (userId ?? UserId).ToString()),
                        ],
                        authenticationType: "Test")),
                },
            },
        };
}
