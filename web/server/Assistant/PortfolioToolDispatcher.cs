using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using server.core.Domain;
using server.core.Models;
using server.core.Services;
using server.Helpers;
using server.Services;
using Server.Services;
using UCDavis.CaesAi.AppSdk;

namespace Server.Assistant;

/// <summary>Runs Walter assistant tools for the user CAES AI recovered from the signed session context.</summary>
public sealed class PortfolioToolDispatcher(
    IUserService users,
    IAuthorizationService authorization,
    PpmPortfolioService portfolio,
    IDatamartService datamart,
    ILogger<PortfolioToolDispatcher> logger) : ICaesAiToolDispatcher
{
    private const string ActiveStatus = "ACTIVE";

    public async Task<ToolExecutionResponse> ExecuteAsync(
        ToolExecutionRequest request,
        string userReference,
        CancellationToken cancellationToken)
    {
        var user = Guid.TryParse(userReference, out var userId)
            ? await users.GetByIdAsync(userId, cancellationToken)
            : null;

        if (user is null || !await CanUseAssistantAsync(user))
        {
            return ToolExecutionResponse.Failure("unauthorized", "User is not authorized.");
        }

        try
        {
            return request.ToolName switch
            {
                PortfolioToolManifest.GetMyPortfolio => await GetMyPortfolioAsync(user, cancellationToken),
                _ => ToolExecutionResponse.Failure("unknown_tool", "The requested tool is not available."),
            };
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception exception)
        {
            logger.LogError(exception, "Assistant tool {ToolName} failed for call {ToolCallId}", request.ToolName, request.ToolCallId);
            return ToolExecutionResponse.Failure("tool_failed", "The request could not be completed.", retryable: true);
        }
    }

    /// <summary>
    /// Evaluates CanUseAssistant against the user's current database roles, so a revoked role stops the
    /// next tool call and Admin still passes through AdminBypassHandler.
    /// </summary>
    private async Task<bool> CanUseAssistantAsync(User user)
    {
        var roles = await users.GetRolesForUser(user.Id);
        var principal = new ClaimsPrincipal(new ClaimsIdentity(
            roles.Select(role => new Claim(ClaimTypes.Role, role)),
            authenticationType: "CaesAiCallback"));

        var result = await authorization.AuthorizeAsync(principal, resource: null, AuthorizationHelper.Policies.CanUseAssistant);
        return result.Succeeded;
    }

    private async Task<ToolExecutionResponse> GetMyPortfolioAsync(User user, CancellationToken cancellationToken)
    {
        var piTask = portfolio.GetEmployeeProjectsAsync(user.EmployeeId, PpmRole.PrincipalInvestigator, cancellationToken);
        var pmTask = portfolio.GetEmployeeProjectsAsync(user.EmployeeId, PpmRole.ProjectManager, cancellationToken);
        await Task.WhenAll(piTask, pmTask);

        var rolesByProject = (await piTask).Select(p => (p.ProjectNumber, Role: "PI"))
            .Concat((await pmTask).Select(p => (p.ProjectNumber, Role: "PM")))
            .GroupBy(p => p.ProjectNumber, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(
                g => g.Key,
                g => g.Select(p => p.Role).Distinct().Order().ToArray(),
                StringComparer.OrdinalIgnoreCase);

        var records = rolesByProject.Count == 0
            ? []
            : await datamart.GetFacultyPortfolioAsync(rolesByProject.Keys, user.Kerberos, emulatingUser: null, cancellationToken);

        var projects = records
            .Where(r => r.ProjectStatus == ActiveStatus && rolesByProject.ContainsKey(r.ProjectNumber))
            .GroupBy(r => r.ProjectNumber, StringComparer.OrdinalIgnoreCase)
            .Select(g => ToProject(g.ToList(), rolesByProject[g.Key]))
            .OrderBy(p => p.ProjectEndDate ?? "9999-12-31", StringComparer.Ordinal)
            .ThenBy(p => p.ProjectNumber, StringComparer.Ordinal)
            .ToList();

        return ToolExecutionResponse.Success(new
        {
            projectCount = projects.Count,
            totals = SumTotals(projects.Select(p => p.Totals)),
            projects,
        });
    }

    private static PortfolioProject ToProject(IReadOnlyList<FacultyPortfolioRecord> rows, string[] roles)
    {
        var first = rows[0];
        return new PortfolioProject(
            first.ProjectNumber,
            first.DisplayName,
            roles,
            first.ProjectType,
            first.PrimarySponsorName,
            first.AwardNumber,
            FormatDate(rows.Min(r => r.ProjectStartDate)),
            FormatDate(rows.Max(r => r.ProjectEndDate)),
            FormatDate(rows.Max(r => r.AwardEndDate)),
            new PortfolioTotals(
                rows.Sum(r => r.Budget),
                rows.Sum(r => r.Expenses),
                rows.Sum(r => r.Commitments),
                rows.Sum(r => r.Balance)));
    }

    private static PortfolioTotals SumTotals(IEnumerable<PortfolioTotals> totals)
    {
        var list = totals.ToList();
        return new PortfolioTotals(
            list.Sum(t => t.Budget),
            list.Sum(t => t.Expenses),
            list.Sum(t => t.Commitments),
            list.Sum(t => t.Balance));
    }

    private static string? FormatDate(DateTime? value) => value?.ToString("yyyy-MM-dd");

    public sealed record PortfolioTotals(decimal Budget, decimal Expenses, decimal Commitments, decimal Balance);

    public sealed record PortfolioProject(
        string ProjectNumber,
        string Name,
        string[] Roles,
        string? ProjectType,
        string? Sponsor,
        string? AwardNumber,
        string? ProjectStartDate,
        string? ProjectEndDate,
        string? AwardEndDate,
        PortfolioTotals Totals);
}
