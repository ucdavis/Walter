using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using server.core.Data;
using server.core.Domain;
using server.core.Services;
using server.Helpers;
using server.Services;
using Server.Services;

namespace Server.Controllers;

// Shared nickname layer for projects and their tasks. The client overlays these on the
// official names; report endpoints never read this table.
[Route("api/project/nicknames")]
public sealed class ProjectNicknamesController : ApiControllerBase
{
    private readonly AppDbContext _ctx;
    private readonly IUserService _userService;
    private readonly PpmPortfolioService _portfolioService;

    public ProjectNicknamesController(
        AppDbContext ctx,
        IUserService userService,
        PpmPortfolioService portfolioService)
    {
        _ctx = ctx;
        _userService = userService;
        _portfolioService = portfolioService;
    }

    // Everyone can read this list, so it leaves out who edited each nickname.
    public sealed record NicknameResponse(string ProjectNumber, string TaskNumber, string Nickname);

    public sealed record NicknameEditInfoResponse(DateTime? UpdatedAt, string? UpdatedBy);

    /// <param name="TaskNumber">Blank to nickname the project itself.</param>
    public sealed record UpsertNicknameRequest(string? ProjectNumber, string? TaskNumber, string? Nickname);

    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<NicknameResponse>>> GetAsync(CancellationToken cancellationToken)
    {
        var nicknames = await _ctx.ProjectNicknames
            .AsNoTracking()
            .Select(n => new NicknameResponse(n.ProjectNumber, n.TaskNumber, n.Nickname))
            .ToListAsync(cancellationToken);
        return Ok(nicknames);
    }

    /// <summary>Project numbers the caller may nickname, so the client knows where to offer editing.</summary>
    [HttpGet("editable")]
    public async Task<ActionResult<IReadOnlyCollection<string>>> GetEditableAsync(CancellationToken cancellationToken)
        => Ok(await GetEditableProjectNumbersAsync(cancellationToken));

    /// <summary>Last name-change details, available only to the project's PI or PM.</summary>
    [HttpGet("{projectNumber}/edit-info")]
    public async Task<ActionResult<NicknameEditInfoResponse>> GetEditInfoAsync(
        string projectNumber, [FromQuery] string? taskNumber, CancellationToken cancellationToken)
    {
        projectNumber = projectNumber.Trim().ToUpperInvariant();
        taskNumber = (taskNumber ?? "").Trim().ToUpperInvariant();

        // Keep editor identity out of the shared list and restricted to the project's editors.
        if (!(await GetEditableProjectNumbersAsync(cancellationToken)).Contains(projectNumber))
        {
            return Forbid();
        }

        var row = await _ctx.ProjectNicknames.AsNoTracking().FirstOrDefaultAsync(
            n => n.ProjectNumber == projectNumber && n.TaskNumber == taskNumber, cancellationToken);
        if (row is null || row.UpdatedAt == default)
        {
            return Ok(new NicknameEditInfoResponse(null, null));
        }

        string? editorName = null;
        if (!string.IsNullOrWhiteSpace(row.UpdatedBy))
        {
            editorName = await _ctx.Users.AsNoTracking()
                .Where(u => u.Kerberos == row.UpdatedBy || u.Email == row.UpdatedBy)
                .OrderByDescending(u => u.Kerberos == row.UpdatedBy)
                .Select(u => u.DisplayName)
                .FirstOrDefaultAsync(cancellationToken);
        }

        return Ok(new NicknameEditInfoResponse(
            DateTime.SpecifyKind(row.UpdatedAt, DateTimeKind.Utc),
            string.IsNullOrWhiteSpace(editorName) ? row.UpdatedBy : editorName));
    }

    // Upsert by project + task: a non-empty nickname sets it, an empty one reverts to the
    // official name. Last write wins.
    [HttpPut]
    public async Task<IActionResult> UpsertAsync(
        [FromBody] UpsertNicknameRequest request, CancellationToken cancellationToken)
    {
        if (request is null)
        {
            return BadRequest("Body is required.");
        }

        var projectNumber = (request.ProjectNumber ?? "").Trim().ToUpperInvariant();
        var taskNumber = (request.TaskNumber ?? "").Trim().ToUpperInvariant();
        var nickname = (request.Nickname ?? "").Trim();

        if (projectNumber.Length == 0)
        {
            return BadRequest("Project number is required.");
        }

        if (projectNumber.Length > ProjectNickname.NumberMaxLength || taskNumber.Length > ProjectNickname.NumberMaxLength)
        {
            return BadRequest("Project or task number is too long.");
        }

        if (nickname.Length > ProjectNickname.NicknameMaxLength)
        {
            return BadRequest($"Nickname exceeds {ProjectNickname.NicknameMaxLength} characters.");
        }

        if (!(await GetEditableProjectNumbersAsync(cancellationToken)).Contains(projectNumber))
        {
            return Forbid();
        }

        var row = await _ctx.ProjectNicknames.FirstOrDefaultAsync(
            n => n.ProjectNumber == projectNumber && n.TaskNumber == taskNumber, cancellationToken);

        if (nickname.Length == 0)
        {
            if (row is not null)
            {
                _ctx.ProjectNicknames.Remove(row);
                await _ctx.SaveChangesAsync(cancellationToken);
            }
            return NoContent();
        }

        if (row is null)
        {
            row = new ProjectNickname { ProjectNumber = projectNumber, TaskNumber = taskNumber };
            _ctx.ProjectNicknames.Add(row);
        }

        row.Nickname = nickname;
        row.UpdatedBy = User.GetUserIdentifier();
        row.UpdatedAt = DateTime.UtcNow;
        await _ctx.SaveChangesAsync(cancellationToken);

        return Ok(new NicknameResponse(row.ProjectNumber, row.TaskNumber, row.Nickname));
    }

    /// <summary>
    /// Projects where the caller is a PI or PM. Only they may edit nicknames; financial
    /// roles alone do not grant it.
    /// </summary>
    private async Task<HashSet<string>> GetEditableProjectNumbersAsync(CancellationToken cancellationToken)
    {
        var editable = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        Guid userId;
        try
        {
            userId = User.GetUserId();
        }
        catch (InvalidOperationException)
        {
            return editable;
        }

        var employeeId = (await _userService.GetByIdAsync(userId, cancellationToken))?.EmployeeId;
        if (string.IsNullOrWhiteSpace(employeeId))
        {
            return editable;
        }

        var piTask = _portfolioService.GetEmployeeProjectsAsync(employeeId, PpmRole.PrincipalInvestigator, cancellationToken);
        var pmTask = _portfolioService.GetEmployeeProjectsAsync(employeeId, PpmRole.ProjectManager, cancellationToken);
        await Task.WhenAll(piTask, pmTask);

        editable.UnionWith((await piTask).Concat(await pmTask).Select(p => p.ProjectNumber.Trim()));
        return editable;
    }
}
