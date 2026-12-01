using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Server.Controllers;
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

        var result = await controller.EmployeesAsync("a", CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IEnumerable<StaffingEmployeeOption>>().Which.Should().BeEmpty();
        datamart.LastEmployeeSearch.Should().BeNull();
    }

    [Fact]
    public async Task Employees_trims_and_searches()
    {
        var people = new List<StaffingEmployeeOption> { new() { EmployeeId = "10000001", Name = "Smith,Pat" } };
        var datamart = new FakeDatamartService(staffingEmployees: people);
        var controller = MakeController(datamart);

        var result = await controller.EmployeesAsync("  smi ", CancellationToken.None);

        result.Should().BeOfType<OkObjectResult>().Which.Value.Should().BeEquivalentTo(people);
        datamart.LastEmployeeSearch.Should().Be("smi");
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

    private static StaffingListController MakeController(FakeDatamartService datamart) =>
        new(datamart)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(
                        [new Claim(ClaimTypes.Role, Role.Names.DepartmentViewer)], authenticationType: "Test")),
                },
            },
        };
}
