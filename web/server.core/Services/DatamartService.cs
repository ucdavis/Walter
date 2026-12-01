using System.Data;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Options;
using Polly;
using Polly.Retry;
using server.core.Models;

namespace server.core.Services;

public sealed class DatamartOptions
{
    public const string SectionName = "Datamart";

    /// <summary>Live UCPath data warehouse via Oracle linked server (dbo.usp_GetPositionBudgets).</summary>
    public const string UCPathDWHSource = "UCPathDWH";

    /// <summary>Local ETL-populated dbo.PositionBudgets table (dbo.usp_GetPositionBudgetsLocal).</summary>
    public const string LocalSource = "Local";

    /// <summary>Campus-wide dbo.PositionBudgetsCognos table from the UCP-391 Funding Entry report (dbo.usp_GetPositionBudgetsCognos).</summary>
    public const string CognosSource = "Cognos";

    public string ConnectionString { get; set; } = string.Empty;
    public string ApplicationName { get; set; } = "Walter";

    /// <summary>
    /// Which backing source position budgets are read from, for both the personnel section and
    /// burndown projections (which read local PositionBudgets unless Cognos). Defaults to the live UCPath
    /// data warehouse; set Datamart:PositionBudgetsSource=Local or Cognos (env
    /// Datamart__PositionBudgetsSource) to cut an environment over. Unrecognized values fall
    /// back to the default.
    /// </summary>
    public string PositionBudgetsSource { get; set; } = UCPathDWHSource;

    /// <summary>Stored procedure the personnel section reads, per <see cref="PositionBudgetsSource"/>.</summary>
    public string PositionBudgetsSproc => PositionBudgetsSource?.Trim().ToLowerInvariant() switch
    {
        "local" => "dbo.usp_GetPositionBudgetsLocal",
        "cognos" => "dbo.usp_GetPositionBudgetsCognos",
        _ => "dbo.usp_GetPositionBudgets",
    };

    /// <summary>Whether burndown projections read personnel from PositionBudgetsCognos instead of PositionBudgets.</summary>
    public bool UseCognosPositionBudgets =>
        string.Equals(PositionBudgetsSource?.Trim(), CognosSource, StringComparison.OrdinalIgnoreCase);
}

public interface IDatamartService
{
    /// <summary>Returns up to 20 imported project-search candidates, without status or date filters. The caller owns final ordering and the display limit.</summary>
    Task<IReadOnlyList<ProjectSearchRecord>> SearchProjectsAsync(
        string fuzzyQuery, string exactProjectNumber, CancellationToken ct = default);

    /// <summary>
    /// Searches People records that have both an IAM ID for navigation and an Employee ID for downstream project data.
    /// </summary>
    Task<IReadOnlyList<SearchablePersonRecord>> SearchPeopleAsync(
        string query, int limit, CancellationToken ct = default);

    /// <summary>
    /// Resolves an IAM ID using the same Employee ID requirement as people search.
    /// </summary>
    Task<SearchablePersonRecord?> GetSearchablePersonByIamIdAsync(
        string iamId, CancellationToken ct = default);

    /// <summary>
    /// Resolves a downstream Employee ID to a People record when Walter needs to decide whether a Person can be navigated by IAM ID.
    /// </summary>
    Task<SearchablePersonRecord?> GetSearchablePersonByEmployeeIdAsync(
        string employeeId, CancellationToken ct = default);

    /// <summary>
    /// Resolves downstream Employee IDs to People records in batches for project team navigation.
    /// </summary>
    Task<IReadOnlyList<SearchablePersonRecord>> GetSearchablePeopleByEmployeeIdsAsync(
        IEnumerable<string> employeeIds, CancellationToken ct = default);

    /// <summary>
    /// Resolves an email address from downstream project data to a People record when PPM does not provide Employee ID.
    /// </summary>
    Task<SearchablePersonRecord?> GetSearchablePersonByEmailAsync(
        string email, CancellationToken ct = default);

    Task<IReadOnlyList<EmployeeAccrualBalanceRecord>> GetEmployeeAccrualBalancesAsync(
        DateTime startDate, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    Task<IReadOnlyList<FacultyPortfolioRecord>> GetFacultyPortfolioAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    Task<IReadOnlyList<PositionBudgetRecord>> GetPositionBudgetsAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    Task<IReadOnlyList<GLPPMReconciliationRecord>> GetGLPPMReconciliationAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    Task<IReadOnlyList<GLTransactionRecord>> GetGLTransactionListingsAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    /// <summary>
    /// Per-expenditure-category budget burndown for a single project: the budget header
    /// plus a period x category grid of actuals, projections, and running remaining.
    /// <paramref name="historyMonths"/> (3, 6, or 12) sets both the trailing actual months returned
    /// and the window the non-personnel run-rate averages over.
    /// </summary>
    Task<ProjectProjectionResult> GetProjectProjectionAsync(
        string projectNumber, int historyMonths, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    /// <summary>PPM expenditure-item detail for a single project, from the local PPMProjectCosts table.</summary>
    Task<IReadOnlyList<ProjectCostRecord>> GetProjectCostsAsync(
        string projectNumber, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    /// <summary>Current-period balance measures grouped by the caller-selected chart-string segments.</summary>
    Task<IReadOnlyList<DepartmentBalanceRow>> GetGlBalanceSummaryAsync(
        DepartmentBalancesQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    /// <summary>Scoped picker options for one department-balances filter facet.</summary>
    Task<IReadOnlyList<DepartmentBalanceOption>> GetGlBalanceFilterOptionsAsync(
        DepartmentBalancesOptionsQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    /// <summary>Current 391 funding lines for the staffing list, by financial departments (subtree) or employee ids. Always reads the Cognos table.</summary>
    Task<IReadOnlyList<PositionBudgetRecord>> GetStaffingListAsync(
        StaffingListQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default);

    /// <summary>Up to 20 employees with current funding whose name contains, or employee id starts with, the query.</summary>
    Task<IReadOnlyList<StaffingEmployeeOption>> SearchStaffingEmployeesAsync(string query, CancellationToken ct = default);

    /// <summary>Every financial department; Level is "Parent" for rollups and "Leaf" otherwise.</summary>
    Task<IReadOnlyList<DepartmentBalanceOption>> GetFinancialDepartmentsAsync(CancellationToken ct = default);
}

public sealed class DatamartService : IDatamartService, IPpmPortfolioReader, IAccrualReportDataSource, IProjectionDataSource
{
    private const string GetSearchablePeopleSproc = "dbo.usp_GetSearchablePeople";

    private readonly string _connectionString;
    private readonly string _appName;
    private readonly string _positionBudgetsSproc;
    private readonly bool _useCognosPositionBudgets;
    private readonly AsyncRetryPolicy _retry;

    static DatamartService()
    {
        Dapper.DefaultTypeMap.MatchNamesWithUnderscores = true;
    }

    public DatamartService(IOptions<DatamartOptions> options)
    {
        ArgumentNullException.ThrowIfNull(options);

        var value = options.Value;
        _connectionString = string.IsNullOrWhiteSpace(value.ConnectionString)
            ? throw new InvalidOperationException("Datamart connection string is required. Set Datamart:ConnectionString or DM_CONNECTION.")
            : value.ConnectionString;

        _appName = string.IsNullOrWhiteSpace(value.ApplicationName)
            ? "Walter"
            : value.ApplicationName.Trim();

        // Feature flag: which source the personnel section reads position budgets from.
        _positionBudgetsSproc = value.PositionBudgetsSproc;
        _useCognosPositionBudgets = value.UseCognosPositionBudgets;

        _retry = Policy
            .Handle<SqlException>()
            .Or<TimeoutException>()
            .WaitAndRetryAsync(
                retryCount: 3,
                sleepDurationProvider: attempt =>
                    TimeSpan.FromMilliseconds(200 * Math.Pow(2, attempt))
            );
    }

    /// <summary>Searches the imported PPM snapshot with the existing AE percent/underscore wildcard semantics.</summary>
    public Task<IReadOnlyList<ProjectSearchRecord>> SearchProjectsAsync(
        string fuzzyQuery, string exactProjectNumber, CancellationToken ct = default)
    {
        // SQL Server adds bracket patterns to LIKE; AE treats brackets literally.
        var pattern = "%" + fuzzyQuery.Replace("[", "[[]", StringComparison.Ordinal) + "%";
        // Bound wildcard searches before transfer; retain an exact match before filling the candidate pool.
        return ExecuteQueryAsync<ProjectSearchRecord>("""
            SELECT TOP (20) ProjectNumber, Name AS ProjectName
            FROM dbo.PpmProjects
            WHERE Name COLLATE Latin1_General_100_CI_AS LIKE @Pattern
               OR ProjectNumber COLLATE Latin1_General_100_CI_AS LIKE @Pattern
               OR ProjectNumber COLLATE Latin1_General_100_CI_AS = @ExactProjectNumber
            ORDER BY CASE WHEN ProjectNumber COLLATE Latin1_General_100_CI_AS = @ExactProjectNumber THEN 0 ELSE 1 END,
                     Name COLLATE Latin1_General_100_CI_AS, ProjectNumber
            """, new { Pattern = pattern, ExactProjectNumber = exactProjectNumber }, ct: ct);
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<PpmProjectMembership>> GetEmployeeProjectsAsync(
        string employeeId, string roleName, CancellationToken ct = default)
    {
        // Award roles select projects, but only project roles populate the returned team.
        var rows = await ExecuteQueryAsync<ProjectMembershipRow>("""
            SELECT DISTINCT p.ProjectNumber, p.Name AS ProjectName,
                   t.EmployeeId, t.Name AS MemberName, t.RoleName
            FROM dbo.PpmProjects p
            LEFT JOIN dbo.PpmPersonRoles t ON t.ProjectNumber = p.ProjectNumber AND t.ScopeType = 'PROJECT'
            WHERE EXISTS (
                SELECT 1 FROM dbo.PpmPersonRoles r
                WHERE r.ProjectNumber = p.ProjectNumber AND r.EmployeeId = @EmployeeId
                  AND r.RoleName = @RoleName AND r.ScopeType IN ('PROJECT', 'AWARD'))
            ORDER BY p.ProjectNumber, t.Name, t.EmployeeId, t.RoleName
            """, new { EmployeeId = employeeId, RoleName = roleName }, ct: ct);
        return rows.GroupBy(r => r.ProjectNumber)
            .Select(g => new PpmProjectMembership(g.Key, g.First().ProjectName,
                g.Where(r => r.RoleName is not null)
                    .Select(r => new PpmTeamMember(r.EmployeeId ?? string.Empty, r.MemberName ?? string.Empty, r.RoleName!))
                    .ToArray()))
            .ToArray();
    }

    /// <inheritdoc />
    public Task<IReadOnlyList<PpmTeamMember>> GetProjectTeamAsync(
        string projectNumber, string roleName, CancellationToken ct = default) =>
        ExecuteQueryAsync<PpmTeamMember>("""
            SELECT DISTINCT r.EmployeeId, r.Name, r.RoleName
            FROM dbo.PpmPersonRoles r
            INNER JOIN dbo.PpmProjects p ON p.ProjectNumber = r.ProjectNumber
            WHERE r.ProjectNumber = @ProjectNumber AND r.ScopeType = 'PROJECT' AND r.RoleName = @RoleName
            ORDER BY r.Name, r.EmployeeId
            """, new { ProjectNumber = projectNumber, RoleName = roleName }, ct: ct);

    /// <inheritdoc />
    public async Task<IReadOnlySet<string>> GetProjectManagerEmployeeIdsAsync(
        IEnumerable<string> employeeIds, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        var result = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        // Chunk parameter lists below SQL Server's parameter limit, even outside the five-person search UI.
        foreach (var batch in employeeIds.Where(id => !string.IsNullOrWhiteSpace(id)).Distinct(StringComparer.OrdinalIgnoreCase).Chunk(500))
        {
            var ids = await ExecuteQueryAsync<string>("""
                SELECT DISTINCT r.EmployeeId
                FROM dbo.PpmPersonRoles r
                INNER JOIN dbo.PpmProjects p ON p.ProjectNumber = r.ProjectNumber
                WHERE r.EmployeeId IN @EmployeeIds AND r.RoleName = 'Project Manager'
                  AND r.ScopeType IN ('PROJECT', 'AWARD')
                """, new { EmployeeIds = batch }, ct: ct);
            result.UnionWith(ids);
        }
        return result;
    }

    private sealed class ProjectMembershipRow
    {
        public string ProjectNumber { get; set; } = string.Empty;
        public string ProjectName { get; set; } = string.Empty;
        public string? EmployeeId { get; set; }
        public string? MemberName { get; set; }
        public string? RoleName { get; set; }
    }

    public async Task<IReadOnlyList<FacultyPortfolioRecord>> GetFacultyPortfolioAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        var projectNumbersParam = string.Join(",", projectNumbers);
        return await ExecuteSprocAsync<FacultyPortfolioRecord>(
            "dbo.usp_GetProjectSummary",
            new { ProjectIds = projectNumbersParam, ApplicationName = _appName, ApplicationUser = applicationUser, EmulatingUser = emulatingUser },
            ct: ct);
    }

    public async Task<IReadOnlyList<SearchablePersonRecord>> SearchPeopleAsync(
        string query, int limit, CancellationToken ct = default)
    {
        const int MaxSearchPeopleLimit = 100;
        var normalizedQuery = query.Trim();
        if (normalizedQuery.Length < 3 || limit <= 0)
        {
            return Array.Empty<SearchablePersonRecord>();
        }
        var boundedLimit = Math.Min(limit, MaxSearchPeopleLimit);

        return await ExecuteSprocAsync<SearchablePersonRecord>(
            GetSearchablePeopleSproc,
            new
            {
                SearchQuery = normalizedQuery,
                Limit = boundedLimit,
            },
            ct: ct);
    }

    public async Task<SearchablePersonRecord?> GetSearchablePersonByIamIdAsync(
        string iamId, CancellationToken ct = default)
    {
        var normalizedIamId = iamId.Trim();
        if (string.IsNullOrWhiteSpace(normalizedIamId))
        {
            return null;
        }

        var results = await ExecuteSprocAsync<SearchablePersonRecord>(
            GetSearchablePeopleSproc,
            new { IamId = normalizedIamId },
            ct: ct);
        return results.FirstOrDefault();
    }

    public async Task<SearchablePersonRecord?> GetSearchablePersonByEmployeeIdAsync(
        string employeeId, CancellationToken ct = default)
    {
        var normalizedEmployeeId = employeeId.Trim();
        if (string.IsNullOrWhiteSpace(normalizedEmployeeId))
        {
            return null;
        }

        var results = await ExecuteSprocAsync<SearchablePersonRecord>(
            GetSearchablePeopleSproc,
            new { EmployeeId = normalizedEmployeeId },
            ct: ct);
        return results.FirstOrDefault();
    }

    public async Task<IReadOnlyList<SearchablePersonRecord>> GetSearchablePeopleByEmployeeIdsAsync(
        IEnumerable<string> employeeIds, CancellationToken ct = default)
    {
        var normalizedEmployeeIds = employeeIds
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Select(id => id.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToArray();

        if (normalizedEmployeeIds.Length == 0)
        {
            return Array.Empty<SearchablePersonRecord>();
        }

        return await ExecuteSprocAsync<SearchablePersonRecord>(
            GetSearchablePeopleSproc,
            new { EmployeeIds = string.Join(",", normalizedEmployeeIds) },
            ct: ct);
    }

    public async Task<SearchablePersonRecord?> GetSearchablePersonByEmailAsync(
        string email, CancellationToken ct = default)
    {
        var normalizedEmail = email.Trim();
        if (string.IsNullOrWhiteSpace(normalizedEmail))
        {
            return null;
        }

        var results = await ExecuteSprocAsync<SearchablePersonRecord>(
            GetSearchablePeopleSproc,
            new { Email = normalizedEmail.ToLowerInvariant() },
            ct: ct);
        return results.FirstOrDefault();
    }

    public async Task<IReadOnlyList<EmployeeAccrualBalanceRecord>> GetEmployeeAccrualBalancesAsync(
        DateTime startDate, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        const string sql = """
            SELECT
                EmployeeId,
                AsOfDate,
                EmployeeName,
                EmployeeEmail,
                EmployeeClassDescription,
                PositionNumber,
                HourlyRateFTE,
                Level5Dept,
                Level5DeptDesc,
                HoursTaken,
                CalculatedBal,
                AccrualLimit,
                AccrualHours,
                AccrualPercentage,
                TypeLabel
            FROM dbo.EmployeeAccrualBalances
            WHERE TypeLabel = 'Vacation'
              AND AsOfDate >= @StartDate
            ORDER BY EmployeeId, AsOfDate, PositionNumber
            """;

        return await ExecuteQueryAsync<EmployeeAccrualBalanceRecord>(
            sql,
            new
            {
                StartDate = startDate,
                ApplicationName = _appName,
                ApplicationUser = applicationUser,
                EmulatingUser = emulatingUser,
            },
            ct: ct);
    }

    public async Task<IReadOnlyList<PositionBudgetRecord>> GetPositionBudgetsAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        var projectNumbersParam = string.Join(",", projectNumbers);
        return await ExecuteSprocAsync<PositionBudgetRecord>(
            _positionBudgetsSproc,
            new { ProjectIds = projectNumbersParam, ApplicationName = _appName, ApplicationUser = applicationUser, EmulatingUser = emulatingUser },
            ct: ct);
    }

    public async Task<IReadOnlyList<GLPPMReconciliationRecord>> GetGLPPMReconciliationAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        var projectNumbersParam = string.Join(",", projectNumbers);
        return await ExecuteSprocAsync<GLPPMReconciliationRecord>(
            "dbo.usp_GetGLPPMReconciliation",
            new { ProjectIds = projectNumbersParam, ApplicationName = _appName, ApplicationUser = applicationUser, EmulatingUser = emulatingUser },
            ct: ct);
    }

    public async Task<IReadOnlyList<GLTransactionRecord>> GetGLTransactionListingsAsync(
        IEnumerable<string> projectNumbers, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        var projectNumbersParam = string.Join(",", projectNumbers);
        return await ExecuteSprocAsync<GLTransactionRecord>(
            "dbo.usp_GetGLTransactionListings",
            new { ProjectIds = projectNumbersParam, ApplicationName = _appName, ApplicationUser = applicationUser, EmulatingUser = emulatingUser },
            ct: ct);
    }

    public async Task<ProjectProjectionResult> GetProjectProjectionAsync(
        string projectNumber, int historyMonths, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        // The sproc returns two result sets, which ExecuteSprocAsync cannot consume.
        return await _retry.ExecuteAsync(async ct2 =>
        {
            await using var conn = new SqlConnection(_connectionString);
            await conn.OpenAsync(ct2);

            var parameters = new DynamicParameters(
                new { ProjectId = projectNumber, ApplicationName = _appName, ApplicationUser = applicationUser, EmulatingUser = emulatingUser });
            // Sent only when on, so the call works against the sproc before @PersonnelSource deploys.
            if (_useCognosPositionBudgets)
            {
                parameters.Add("PersonnelSource", DatamartOptions.CognosSource);
            }
            // Sent only when non-default, so the call works against the sproc before @HistoryMonths deploys.
            if (historyMonths != 3)
            {
                parameters.Add("HistoryMonths", historyMonths);
            }

            var cmd = new CommandDefinition(
                commandText: "dbo.usp_GetProjectProjection",
                parameters: parameters,
                commandType: CommandType.StoredProcedure,
                commandTimeout: 60,
                cancellationToken: ct2);

            await using var grid = await conn.QueryMultipleAsync(cmd);
            var categories = (await grid.ReadAsync<ProjectProjectionCategory>()).AsList();
            var periods = (await grid.ReadAsync<ProjectProjectionPeriod>()).AsList();

            return new ProjectProjectionResult
            {
                Categories = categories,
                Periods = periods,
            };
        }, ct);
    }

    /// <inheritdoc />
    public async Task<ProjectionSeedData> GetProjectionSeedAsync(
        string piEmployeeId, DateTime snapshotAtUtc, string? applicationUser, string? emulatingUser, CancellationToken ct)
    {
        return await _retry.ExecuteAsync(async ct2 =>
        {
            await using var conn = new SqlConnection(_connectionString);
            await conn.OpenAsync(ct2);

            var parameters = new DynamicParameters(new
            {
                PiEmployeeId = piEmployeeId,
                ApplicationName = _appName,
                ApplicationUser = applicationUser,
                EmulatingUser = emulatingUser,
            });
            // Preserve ticks so a final instant of the month cannot round into the next month.
            parameters.Add("SnapshotAt", snapshotAtUtc, DbType.DateTime2);
            var cmd = new CommandDefinition(
                commandText: "dbo.usp_GetProjectionSeed",
                parameters: parameters,
                commandType: CommandType.StoredProcedure,
                commandTimeout: 60,
                cancellationToken: ct2);

            await using var grid = await conn.QueryMultipleAsync(cmd);
            return new ProjectionSeedData
            {
                Projects = (await grid.ReadAsync<ProjectionSeedProject>()).AsList(),
                Budgets = (await grid.ReadAsync<ProjectionSeedBudget>()).AsList(),
                Actuals = (await grid.ReadAsync<ProjectionSeedActual>()).AsList(),
                RunRates = (await grid.ReadAsync<ProjectionSeedRunRate>()).AsList(),
            };
        }, ct);
    }

    public Task<IReadOnlyList<PositionBudgetRecord>> GetCognosPositionBudgetsAsync(
        IReadOnlyList<string> projectNumbers, string? applicationUser, string? emulatingUser, CancellationToken ct) =>
        ExecuteSprocAsync<PositionBudgetRecord>(
            "dbo.usp_GetPositionBudgetsCognos",
            new { ProjectIds = string.Join(",", projectNumbers), ApplicationName = _appName, ApplicationUser = applicationUser, EmulatingUser = emulatingUser },
            ct: ct);

    public Task<IReadOnlyList<JobCodeRecord>> GetJobCodesAsync(CancellationToken ct) =>
        ExecuteQueryAsync<JobCodeRecord>(
            "SELECT RateSet, JobCode, Title, CBR AS Cbr, VacationAccrual FROM dbo.CompositeBenefitRates ORDER BY JobCode, RateSet",
            ct: ct);

    public Task<IReadOnlyList<string>> GetExpenditureCategoriesAsync(CancellationToken ct) =>
        ExecuteQueryAsync<string>(
            "SELECT DISTINCT ExpenditureCategory FROM dbo.ExpenditureTypeByAccount ORDER BY ExpenditureCategory",
            ct: ct);

    public async Task<IReadOnlyList<ProjectCostRecord>> GetProjectCostsAsync(
        string projectNumber, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        return await ExecuteSprocAsync<ProjectCostRecord>(
            "dbo.usp_GetProjectCosts",
            new { ProjectId = projectNumber, ApplicationName = _appName, ApplicationUser = applicationUser, EmulatingUser = emulatingUser },
            ct: ct);
    }

    private static string? ToCsvParam(string[]? values)
    {
        if (values is null) return null;
        var cleaned = values.Where(v => !string.IsNullOrWhiteSpace(v)).Select(v => v.Trim()).ToArray();
        return cleaned.Length == 0 ? null : string.Join(",", cleaned);
    }

    public async Task<IReadOnlyList<DepartmentBalanceRow>> GetGlBalanceSummaryAsync(
        DepartmentBalancesQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        return await ExecuteSprocAsync<DepartmentBalanceRow>(
            "dbo.usp_GetGlBalanceSummary",
            new
            {
                Dimensions = ToCsvParam(query.Dimensions),
                Entities = ToCsvParam(query.Entities),
                FinancialDepartments = ToCsvParam(query.FinancialDepartments),
                Funds = ToCsvParam(query.Funds),
                Accounts = ToCsvParam(query.Accounts),
                Purposes = ToCsvParam(query.Purposes),
                Programs = ToCsvParam(query.Programs),
                Projects = ToCsvParam(query.Projects),
                Activities = ToCsvParam(query.Activities),
                PeriodName = query.PeriodName,
                ApplicationName = _appName,
                ApplicationUser = applicationUser,
                EmulatingUser = emulatingUser,
            },
            ct: ct);
    }

    public async Task<IReadOnlyList<DepartmentBalanceOption>> GetGlBalanceFilterOptionsAsync(
        DepartmentBalancesOptionsQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
    {
        return await ExecuteSprocAsync<DepartmentBalanceOption>(
            "dbo.usp_GetGlBalanceSummaryFilterOptions",
            new
            {
                Segment = query.Segment,
                Entities = ToCsvParam(query.Entities),
                FinancialDepartments = ToCsvParam(query.FinancialDepartments),
                Funds = ToCsvParam(query.Funds),
                Accounts = ToCsvParam(query.Accounts),
                Purposes = ToCsvParam(query.Purposes),
                Programs = ToCsvParam(query.Programs),
                Projects = ToCsvParam(query.Projects),
                Activities = ToCsvParam(query.Activities),
                PeriodName = query.PeriodName,
                ApplicationName = _appName,
                ApplicationUser = applicationUser,
                EmulatingUser = emulatingUser,
            },
            ct: ct);
    }

    public Task<IReadOnlyList<PositionBudgetRecord>> GetStaffingListAsync(
        StaffingListQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default) =>
        ExecuteSprocAsync<PositionBudgetRecord>(
            "dbo.usp_GetPositionBudgetsCognos",
            new
            {
                FinancialDepartments = ToCsvParam(query.FinancialDepartments),
                EmployeeIds = ToCsvParam(query.EmployeeIds),
                ApplicationName = _appName,
                ApplicationUser = applicationUser,
                EmulatingUser = emulatingUser,
            },
            ct: ct);

    public Task<IReadOnlyList<StaffingEmployeeOption>> SearchStaffingEmployeesAsync(string query, CancellationToken ct = default)
    {
        var escaped = SqlLike.Escape(query.Trim());
        return ExecuteQueryAsync<StaffingEmployeeOption>(
            """
            SELECT TOP 20 EmployeeId, MAX(Name) AS Name
            FROM dbo.PositionBudgetsCognos
            WHERE IsFuture = 0
              AND (Name LIKE @Contains ESCAPE '\' OR EmployeeId LIKE @Prefix ESCAPE '\')
            GROUP BY EmployeeId
            ORDER BY MAX(Name), EmployeeId
            """,
            new { Contains = "%" + escaped + "%", Prefix = escaped + "%" },
            ct: ct);
    }

    public Task<IReadOnlyList<DepartmentBalanceOption>> GetFinancialDepartmentsAsync(CancellationToken ct = default) =>
        ExecuteQueryAsync<DepartmentBalanceOption>(
            """
            SELECT d.Code, COALESCE(d.Description, d.Code) AS Name,
                CASE WHEN EXISTS (
                    SELECT 1 FROM dbo.ChartStringSegment c
                    WHERE c.SegmentName = N'UCD Financial Department'
                      AND c.Code <> d.Code
                      AND d.Code IN (c.ParentLevel0Code, c.ParentLevel1Code, c.ParentLevel2Code,
                                     c.ParentLevel3Code, c.ParentLevel4Code, c.ParentLevel5Code))
                THEN 'Parent' ELSE 'Leaf' END AS Level
            FROM dbo.ChartStringSegment d
            WHERE d.SegmentName = N'UCD Financial Department'
            ORDER BY d.Code
            """,
            ct: ct);

    private async Task<IReadOnlyList<T>> ExecuteSprocAsync<T>(
        string sprocName,
        object? parameters = null,
        int commandTimeoutSeconds = 60,
        CancellationToken ct = default)
    {
        return await _retry.ExecuteAsync(async ct2 =>
        {
            await using var conn = new SqlConnection(_connectionString);
            await conn.OpenAsync(ct2);

            var cmd = new CommandDefinition(
                commandText: sprocName,
                parameters: parameters,
                commandType: CommandType.StoredProcedure,
                commandTimeout: commandTimeoutSeconds,
                cancellationToken: ct2);

            var rows = await conn.QueryAsync<T>(cmd);
            return rows.AsList();
        }, ct);
    }

    private async Task<IReadOnlyList<T>> ExecuteQueryAsync<T>(
        string sql,
        object? parameters = null,
        int commandTimeoutSeconds = 60,
        CancellationToken ct = default)
    {
        return await _retry.ExecuteAsync(async ct2 =>
        {
            await using var conn = new SqlConnection(_connectionString);
            await conn.OpenAsync(ct2);

            var cmd = new CommandDefinition(
                commandText: sql,
                parameters: parameters,
                commandType: CommandType.Text,
                commandTimeout: commandTimeoutSeconds,
                cancellationToken: ct2);

            var rows = await conn.QueryAsync<T>(cmd);
            return rows.AsList();
        }, ct);
    }
}
