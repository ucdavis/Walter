using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.core.Services;
using server.Helpers;

namespace Server.Controllers;

[Authorize(Policy = AuthorizationHelper.Policies.CanViewDepartmentBalances)]
public sealed class StaffingListController : ApiControllerBase
{
    private const int MinSearchLength = 3;
    private const int SearchLimit = 20;
    private const string ReportId = "staffing_list";

    private readonly IDatamartService _datamartService;
    private readonly AppDbContext _db;

    public StaffingListController(IDatamartService datamartService, AppDbContext db)
    {
        _datamartService = datamartService;
        _db = db;
    }

    /// <summary>The signed-in user's saved what-if, or 204 when they have none.</summary>
    [HttpGet("what-if")]
    public async Task<IActionResult> GetWhatIfAsync(CancellationToken cancellationToken)
    {
        var userId = User.GetUserId();
        var saved = await _db.UserReports.AsNoTracking()
            .SingleOrDefaultAsync(r => r.UserId == userId && r.ReportId == ReportId, cancellationToken);
        return saved is null ? NoContent() : Content(saved.Json, "application/json");
    }

    [HttpPut("what-if")]
    public async Task<IActionResult> PutWhatIfAsync([FromBody] JsonElement state, CancellationToken cancellationToken)
    {
        if (state.ValueKind != JsonValueKind.Object)
        {
            return BadRequest("What-if must be a JSON object.");
        }

        var userId = User.GetUserId();
        var saved = await _db.UserReports
            .SingleOrDefaultAsync(r => r.UserId == userId && r.ReportId == ReportId, cancellationToken);
        if (saved is null)
        {
            saved = new UserReport { UserId = userId, ReportId = ReportId };
            _db.UserReports.Add(saved);
        }
        saved.Json = state.GetRawText();
        saved.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(cancellationToken);
        return NoContent();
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

        var people = await _datamartService.SearchPeopleAsync(term, SearchLimit, cancellationToken);
        return Ok(people.Select(p => new StaffingEmployeeOption { EmployeeId = p.EmployeeId, Name = p.Name }).ToList());
    }

    [HttpGet("departments")]
    public async Task<IActionResult> DepartmentsAsync(CancellationToken cancellationToken) =>
        Ok(await _datamartService.GetFinancialDepartmentsAsync(cancellationToken));

    private static string[] Clean(string[]? values) =>
        values?.Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => v.Trim()).Distinct().ToArray() ?? [];
}
