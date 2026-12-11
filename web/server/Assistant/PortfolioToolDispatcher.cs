using System.Globalization;
using System.Security.Claims;
using System.Text.Json;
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
    ILogger<PortfolioToolDispatcher> logger,
    ProjectNicknameService? nicknames = null) : ICaesAiToolDispatcher
{
    private const string ActiveStatus = "ACTIVE";
    private const int CostHistoryMonths = 12;
    private const int RecentItemLimit = 25;
    private const int CommentLimit = 100;
    private const int ProjectionHistoryMonths = 3;
    private const string PersonnelLabel = "Personnel (salaries and benefits)";

    // Individual salary and benefit lines reveal a person's pay, so they count toward totals but are never listed.
    private static readonly HashSet<string> PersonnelCategories =
        new(["01 - Salaries and Wages", "02 - Fringe Benefits"], StringComparer.OrdinalIgnoreCase);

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
                PortfolioToolManifest.GetProjectDetail => await GetProjectDetailAsync(user, request.Arguments, cancellationToken),
                PortfolioToolManifest.GetProjectCosts => await GetProjectCostsAsync(user, request.Arguments, cancellationToken),
                PortfolioToolManifest.GetProjection => await GetProjectionAsync(user, request.Arguments, cancellationToken),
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
        var rolesByProject = await GetRolesByProjectAsync(user, cancellationToken);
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

    private async Task<ToolExecutionResponse> GetProjectDetailAsync(
        User user, JsonElement arguments, CancellationToken cancellationToken)
    {
        var rolesByProject = await GetRolesByProjectAsync(user, cancellationToken);
        if (FindOwnProject(arguments, rolesByProject) is not { } projectNumber)
        {
            return NotOwnProject();
        }

        var rows = (await datamart.GetFacultyPortfolioAsync([projectNumber], user.Kerberos, emulatingUser: null, cancellationToken))
            .Where(r => r.ProjectStatus == ActiveStatus)
            .ToList();
        if (rows.Count == 0)
        {
            return NotOwnProject();
        }

        if (nicknames is not null)
        {
            await nicknames.ApplyAsync(rows, cancellationToken);
        }

        var first = rows[0];
        var tasks = rows
            .GroupBy(r => r.TaskNum ?? "", StringComparer.OrdinalIgnoreCase)
            .Select(g => new ProjectTask(
                g.Key,
                g.First().TaskName,
                g.First().TaskNickname,
                g.First().TaskStatus,
                Totals(g),
                ByCategory(g)))
            .OrderBy(t => t.TaskNumber, StringComparer.Ordinal)
            .ToList();

        return ToolExecutionResponse.Success(new ProjectDetail(
            first.ProjectNumber,
            first.DisplayName,
            first.ProjectNickname,
            rolesByProject[projectNumber],
            first.ProjectType,
            first.Pi,
            first.Pm,
            first.ProjectOwningOrgCode,
            FormatDate(rows.Min(r => r.ProjectStartDate)),
            FormatDate(rows.Max(r => r.ProjectEndDate)),
            ToAward(rows),
            Totals(rows),
            ByCategory(rows),
            tasks));
    }

    private async Task<ToolExecutionResponse> GetProjectCostsAsync(
        User user, JsonElement arguments, CancellationToken cancellationToken)
    {
        var rolesByProject = await GetRolesByProjectAsync(user, cancellationToken);
        if (FindOwnProject(arguments, rolesByProject) is not { } projectNumber)
        {
            return NotOwnProject();
        }

        var today = DateTime.Today;
        var from = new DateTime(today.Year, today.Month, 1).AddMonths(1 - CostHistoryMonths);
        var rows = (await datamart.GetProjectCostsAsync(projectNumber, user.Kerberos, emulatingUser: null, cancellationToken))
            .Where(r => r.AccountingDate >= from)
            .ToList();

        if (nicknames is not null)
        {
            await nicknames.ApplyAsync(rows, cancellationToken);
        }

        var nonPersonnel = rows.Where(r => !PersonnelCategories.Contains(r.ExpenditureCategory)).ToList();
        return ToolExecutionResponse.Success(new ProjectCosts(
            projectNumber,
            rows.FirstOrDefault()?.ProjectNickname,
            FormatDate(from)!,
            FormatDate(today)!,
            rows.Count,
            rows.Sum(r => r.BurdenedCost),
            rows.GroupBy(r => r.AccountingDate.ToString("yyyy-MM"))
                .Select(g => new MonthAmount(g.Key, g.Sum(r => r.BurdenedCost)))
                .OrderBy(m => m.Month, StringComparer.Ordinal)
                .ToList(),
            rows.GroupBy(r => StripCode(r.ExpenditureCategory))
                .Select(g => new CategoryAmount(g.Key, g.Sum(r => r.BurdenedCost)))
                .OrderByDescending(c => c.Amount)
                .ToList(),
            nonPersonnel
                .OrderByDescending(r => r.ExpenditureItemDate)
                .ThenByDescending(r => r.TransactionNumber)
                .Take(RecentItemLimit)
                .Select(r => new CostItem(
                    FormatDate(r.ExpenditureItemDate)!,
                    r.TaskNumber,
                    StripCode(r.ExpenditureCategory),
                    StripCode(r.ExpenditureType),
                    CodeOf(r.ExpenditureType),
                    Truncate(r.Comment),
                    r.BurdenedCost))
                .ToList(),
            rows.Count - nonPersonnel.Count));
    }

    private async Task<ToolExecutionResponse> GetProjectionAsync(
        User user, JsonElement arguments, CancellationToken cancellationToken)
    {
        var rolesByProject = await GetRolesByProjectAsync(user, cancellationToken);
        if (FindOwnProject(arguments, rolesByProject) is not { } projectNumber)
        {
            return NotOwnProject();
        }

        var projection = await datamart.GetProjectProjectionAsync(
            projectNumber, ProjectionHistoryMonths, user.Kerberos, emulatingUser: null, cancellationToken);

        // Salaries and benefits are merged into one line with no monthly amount, so a project with
        // one or two people paid from it does not reveal their pay.
        string Group(string category, int isPersonnel) => isPersonnel == 1 ? PersonnelLabel : StripCode(category);

        var future = projection.Periods.Where(p => p.Kind != "actual").ToList();
        var months = future.Select(p => p.Month).Distinct().Order(StringComparer.Ordinal).ToList();

        var categories = projection.Categories
            .GroupBy(c => Group(c.ExpenditureCategory, c.IsPersonnel))
            .Select(g =>
            {
                var periods = future.Where(p => Group(p.ExpenditureCategory, p.IsPersonnel) == g.Key).ToList();
                var remainingByMonth = months.Select(m => (Month: m, Remaining: periods.Where(p => p.Month == m).Sum(p => p.Remaining))).ToList();
                var projected = periods.Where(p => p.Kind == "projected").ToList();
                var isPersonnel = g.Key == PersonnelLabel;
                return new ProjectionCategory(
                    g.Key,
                    isPersonnel,
                    g.Sum(c => c.Budget),
                    g.Sum(c => c.SpentToDate),
                    g.Sum(c => c.Committed),
                    g.Sum(c => c.RemainingNow),
                    isPersonnel || projected.Count == 0
                        ? null
                        : Math.Round(projected.Sum(p => p.ProjectedAmount) / projected.Select(p => p.Month).Distinct().Count(), 2),
                    remainingByMonth.LastOrDefault().Remaining,
                    remainingByMonth.FirstOrDefault(r => r.Remaining < 0).Month);
            })
            .OrderBy(c => c.Category, StringComparer.Ordinal)
            .ToList();

        var totalByMonth = months.Select(m => (Month: m, Remaining: future.Where(p => p.Month == m).Sum(p => p.Remaining))).ToList();
        return ToolExecutionResponse.Success(new ProjectProjection(
            projectNumber,
            months.LastOrDefault(),
            categories.Sum(c => c.RemainingNow),
            totalByMonth.LastOrDefault().Remaining,
            totalByMonth.FirstOrDefault(r => r.Remaining < 0).Month,
            categories,
            projection.Categories.Select(c => c.UnsplitPeople).DefaultIfEmpty(0).Max()));
    }

    /// <summary>The award terms shown in the project page's additional information; null for internal projects.</summary>
    private static AwardInfo? ToAward(IReadOnlyList<FacultyPortfolioRecord> rows)
    {
        var first = rows[0];
        if (string.IsNullOrWhiteSpace(first.AwardNumber))
        {
            return null;
        }

        return new AwardInfo(
            first.AwardNumber,
            first.AwardName,
            first.AwardStatus,
            first.AwardType,
            first.AwardPi,
            FormatDate(rows.Min(r => r.AwardStartDate)),
            FormatDate(rows.Max(r => r.AwardEndDate)),
            FormatDate(rows.Max(r => r.AwardCloseDate)),
            first.PostReportingPeriod,
            first.PrimarySponsorName,
            first.SponsorAwardNumber,
            FormatRate(first.ProjectBurdenCostRate),
            first.ProjectBurdenScheduleBase?.Split('-')[0].Trim() is { Length: > 0 } structure ? structure : null,
            first.BillingCycle,
            first.CostShareRequiredBySponsor,
            first.GrantAdministrator,
            first.ContractAdministrator,
            string.IsNullOrWhiteSpace(first.FlowThroughFundsPrimarySponsor)
                ? null
                : new FlowThroughFunds(
                    first.FlowThroughFundsPrimarySponsor,
                    first.FlowThroughFundsReferenceAwardName,
                    FormatDate(first.FlowThroughFundsStartDate),
                    FormatDate(first.FlowThroughFundsEndDate),
                    decimal.TryParse(first.FlowThroughFundsAmount, NumberStyles.Number, CultureInfo.InvariantCulture, out var amount)
                        ? amount
                        : null));
    }

    /// <summary>The burden rate arrives as a fraction string such as "0.575"; the page shows it as 57.5%.</summary>
    private static string? FormatRate(string? rate) =>
        decimal.TryParse(rate, NumberStyles.Number, CultureInfo.InvariantCulture, out var value)
            ? Math.Round(value * 100, 4).ToString("0.####", CultureInfo.InvariantCulture) + "%"
            : null;

    /// <summary>
    /// Project numbers where the user is PI or PM, with their roles. Tool arguments are matched against
    /// this set so the model cannot reach a project the user does not own.
    /// </summary>
    private async Task<Dictionary<string, string[]>> GetRolesByProjectAsync(User user, CancellationToken cancellationToken)
    {
        var piTask = portfolio.GetEmployeeProjectsAsync(user.EmployeeId, PpmRole.PrincipalInvestigator, cancellationToken);
        var pmTask = portfolio.GetEmployeeProjectsAsync(user.EmployeeId, PpmRole.ProjectManager, cancellationToken);
        await Task.WhenAll(piTask, pmTask);

        return (await piTask).Select(p => (p.ProjectNumber, Role: "PI"))
            .Concat((await pmTask).Select(p => (p.ProjectNumber, Role: "PM")))
            .GroupBy(p => p.ProjectNumber, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(
                g => g.Key,
                g => g.Select(p => p.Role).Distinct().Order().ToArray(),
                StringComparer.OrdinalIgnoreCase);
    }

    private static string? FindOwnProject(JsonElement arguments, Dictionary<string, string[]> rolesByProject)
    {
        var requested = arguments.ValueKind == JsonValueKind.Object
            && arguments.TryGetProperty("projectNumber", out var value)
            && value.ValueKind == JsonValueKind.String
                ? value.GetString()?.Trim()
                : null;

        return string.IsNullOrEmpty(requested)
            ? null
            : rolesByProject.Keys.FirstOrDefault(k => string.Equals(k, requested, StringComparison.OrdinalIgnoreCase));
    }

    private static ToolExecutionResponse NotOwnProject() =>
        ToolExecutionResponse.Failure(
            "project_not_available",
            "That project is not one of the signed-in user's active projects.");

    private static PortfolioTotals Totals(IEnumerable<FacultyPortfolioRecord> rows)
    {
        var list = rows.ToList();
        return new PortfolioTotals(
            list.Sum(r => r.Budget),
            list.Sum(r => r.Expenses),
            list.Sum(r => r.Commitments),
            list.Sum(r => r.Balance));
    }

    private static List<CategoryTotals> ByCategory(IEnumerable<FacultyPortfolioRecord> rows) =>
        rows.GroupBy(r => StripCode(r.ExpenditureCategoryName))
            .Select(g => new CategoryTotals(g.Key, Totals(g)))
            .OrderBy(c => c.Category, StringComparer.Ordinal)
            .ToList();

    /// <summary>Drops the "01 - " code prefix PPM puts on expenditure category and type names.</summary>
    private static string StripCode(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return "Uncategorized";
        var separator = value.IndexOf(" - ", StringComparison.Ordinal);
        return separator < 0 ? value.Trim() : value[(separator + 3)..].Trim();
    }

    private static string? CodeOf(string? value)
    {
        var separator = value?.IndexOf(" - ", StringComparison.Ordinal) ?? -1;
        return separator > 0 ? value![..separator].Trim() : null;
    }

    private static string? Truncate(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null
        : value.Length <= CommentLimit ? value.Trim()
        : value[..CommentLimit].Trim() + "...";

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
            Totals(rows));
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

    public sealed record CategoryTotals(string Category, PortfolioTotals Totals);

    public sealed record ProjectTask(
        string TaskNumber,
        string? Name,
        string? Nickname,
        string? Status,
        PortfolioTotals Totals,
        IReadOnlyList<CategoryTotals> Categories);

    public sealed record ProjectDetail(
        string ProjectNumber,
        string Name,
        string? Nickname,
        string[] Roles,
        string? ProjectType,
        string? PrincipalInvestigator,
        string? ProjectManager,
        string? FinancialDepartmentCode,
        string? ProjectStartDate,
        string? ProjectEndDate,
        AwardInfo? Award,
        PortfolioTotals Totals,
        IReadOnlyList<CategoryTotals> Categories,
        IReadOnlyList<ProjectTask> Tasks);

    public sealed record FlowThroughFunds(
        string PrimarySponsor,
        string? ReferenceAwardName,
        string? StartDate,
        string? EndDate,
        decimal? Amount);

    public sealed record AwardInfo(
        string Number,
        string? Name,
        string? Status,
        string? Type,
        string? AwardPi,
        string? StartDate,
        string? EndDate,
        string? CloseDate,
        string? PostReportingPeriod,
        string? Sponsor,
        string? SponsorAwardNumber,
        string? IndirectRate,
        string? BurdenStructure,
        string? BillingCycle,
        string? CostShareRequired,
        string? GrantAdministrator,
        string? ContractAdministrator,
        FlowThroughFunds? FlowThroughFunds);

    public sealed record MonthAmount(string Month, decimal Amount);

    public sealed record CategoryAmount(string Category, decimal Amount);

    public sealed record CostItem(
        string Date,
        string TaskNumber,
        string Category,
        string ExpenditureType,
        string? ExpenditureTypeCode,
        string? Description,
        decimal Amount);

    public sealed record ProjectCosts(
        string ProjectNumber,
        string? Nickname,
        string FromDate,
        string ToDate,
        int TransactionCount,
        decimal TotalAmount,
        IReadOnlyList<MonthAmount> ByMonth,
        IReadOnlyList<CategoryAmount> ByCategory,
        IReadOnlyList<CostItem> RecentItems,
        int PersonnelItemsNotListed);

    public sealed record ProjectionCategory(
        string Category,
        bool IsPersonnel,
        decimal Budget,
        decimal SpentToDate,
        decimal Committed,
        decimal RemainingNow,
        decimal? MonthlySpendingRate,
        decimal ProjectedRemaining,
        string? RunsOutIn);

    public sealed record ProjectProjection(
        string ProjectNumber,
        string? ProjectedThrough,
        decimal RemainingNow,
        decimal ProjectedRemaining,
        string? RunsOutIn,
        IReadOnlyList<ProjectionCategory> Categories,
        int PeopleLeftOutOfSalaryProjection);
}
