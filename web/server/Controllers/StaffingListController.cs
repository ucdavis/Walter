using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using server.core.Models;
using server.core.Services;
using server.Helpers;

namespace Server.Controllers;

[Authorize(Policy = AuthorizationHelper.Policies.CanViewDepartmentBalances)]
public sealed class StaffingListController : ApiControllerBase
{
    private const int MinSearchLength = 2;

    private readonly IDatamartService _datamartService;

    public StaffingListController(IDatamartService datamartService)
    {
        _datamartService = datamartService;
    }

    [HttpPost("query")]
    public async Task<IActionResult> QueryAsync([FromBody] StaffingListQuery? query, CancellationToken cancellationToken)
    {
        var departments = Clean(query?.FinancialDepartments);
        var employees = Clean(query?.EmployeeIds);
        if ((departments.Length > 0) == (employees.Length > 0))
        {
            return BadRequest("Pick financial departments or employees, not both.");
        }

        var rows = await _datamartService.GetStaffingListAsync(
            new StaffingListQuery { FinancialDepartments = departments, EmployeeIds = employees },
            User.GetUserIdentifier(), User.GetEmulatingUser(), cancellationToken);
        return Ok(rows);
    }

    [HttpGet("employees")]
    public async Task<IActionResult> EmployeesAsync([FromQuery] string? q, CancellationToken cancellationToken)
    {
        var term = q?.Trim() ?? "";
        if (term.Length < MinSearchLength)
        {
            return Ok(Array.Empty<StaffingEmployeeOption>());
        }

        return Ok(await _datamartService.SearchStaffingEmployeesAsync(term, cancellationToken));
    }

    [HttpGet("departments")]
    public async Task<IActionResult> DepartmentsAsync(CancellationToken cancellationToken) =>
        Ok(await _datamartService.GetFinancialDepartmentsAsync(cancellationToken));

    private static string[] Clean(string[]? values) =>
        values?.Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => v.Trim()).Distinct().ToArray() ?? [];
}
