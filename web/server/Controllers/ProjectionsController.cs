using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.core.Services;
using server.Helpers;
using server.Services;
using Server.Services;

namespace Server.Controllers;

/// <summary>Per-PI budget projections. Anyone who can view the PI's portfolio can read and edit them.</summary>
public sealed class ProjectionsController(
    AppDbContext db,
    IDatamartService datamart,
    IAuthorizationService authorization,
    IUserService users,
    PpmPortfolioService portfolio,
    ProjectionSeeder seeder,
    IProjectionDataSource data,
    TimeProvider? timeProvider = null,
    ProjectNicknameService? nicknames = null) : ApiControllerBase
{
    private static readonly int[] Windows = [3, 6, 12];

    public sealed record ProjectionSummary(int Id, string Name, DateTime SeededAt, string? UpdatedBy, DateTime UpdatedAt,
        DateTime CreatedAt, string? CreatedBy, string? CreatedByName, string? PiName);
    public sealed record RecentProjectionSummary(int Id, string Name, DateTime SeededAt, string? UpdatedBy,
        DateTime UpdatedAt, DateTime CreatedAt, string? CreatedBy, string? CreatedByName, string PiIamId, string PiName);
    public sealed record CreateProjectionRequest(ProjectionDraft? Draft, Guid CreationKey);
    public sealed record DuplicateProjectionRequest(string Name, Guid CreationKey);
    public sealed record SaveProjectionRequest(string Name, [property: JsonRequired] ProjectionContent Content,
        DateTime? ExpectedUpdatedAt = null, DateTime? ExpectedSeededAt = null);
    /// <summary>A reviewed merge of the saved plan with a later source capture, including the new comparison.</summary>
    public sealed record RefreshProjectionRequest([property: JsonRequired] ProjectionContent Content,
        DateTime? SeededAt = null, DateTime? ExpectedUpdatedAt = null);
    public sealed record HistoryMonthsRequest(int HistoryMonths, DateTime? ExpectedUpdatedAt = null);
    public sealed record ProjectionConflict(string Code, string Message);
    public sealed record ProjectionLookups(IReadOnlyList<JobCodeRecord> JobCodes, IReadOnlyList<string> ExpenditureCategories,
        ProjectionAppointmentDefaults AppointmentDefaults);
    public sealed record ProjectionSourceKey(string ProjectNumber, string? TaskNumber);
    /// <summary>Fresh task identity and budget remaining after spending and commitments, without forecast assumptions.</summary>
    public sealed record ProjectionSourceSummary(string ProjectNumber, string? ProjectName, string? TaskNumber, string? TaskName,
        decimal AvailableBalance, DateTime CapturedAt, string? ProjectType,
        string? ProjectNickname = null, string? TaskNickname = null);
    public sealed record ImportProjectionSourcesRequest(List<ProjectionSourceKey>? Sources);

    [HttpGet("by-iam/{iamId}")]
    public async Task<IActionResult> ListByIam(string iamId, CancellationToken ct)
    {
        var (piEmployeeId, error) = await ResolvePiAsync(iamId, ct);
        if (error is not null) return error;

        var pi = await datamart.GetSearchablePersonByEmployeeIdAsync(piEmployeeId!, ct);
        return Ok(await db.Projections
            .Where(p => p.PiEmployeeId == piEmployeeId)
            .OrderByDescending(p => p.UpdatedAt)
            .Select(p => new ProjectionSummary(p.Id, p.Name, p.SeededAt, p.UpdatedBy, p.UpdatedAt,
                p.CreatedAt, p.CreatedBy,
                db.Users.Where(u => p.CreatedBy != null && (u.Kerberos == p.CreatedBy || u.Email == p.CreatedBy))
                    .Select(u => u.DisplayName).FirstOrDefault(), pi == null ? null : pi.Name))
            .ToListAsync(ct));
    }

    /// <summary>Returns the three newest saved plans whose PI portfolios the caller can open.</summary>
    [HttpGet("recent")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Recent(CancellationToken ct)
    {
        var financialViewer = await IsFinancialViewerAsync();
        var employeeId = financialViewer ? null : await GetCurrentEmployeeIdAsync(ct);
        var plans = db.Projections.AsNoTracking();
        if (!financialViewer)
        {
            var authorizedPiIds = new List<string>();
            if (!string.IsNullOrWhiteSpace(employeeId))
            {
                // Use the plan-read portfolio rule before fetching any saved-plan summaries.
                foreach (var pi in await plans.Select(p => p.PiEmployeeId).Distinct().ToListAsync(ct))
                {
                    if (await portfolio.IsOnAnyProjectForPiAsync(employeeId, pi, ct))
                        authorizedPiIds.Add(pi);
                }
            }
            plans = plans.Where(p => authorizedPiIds.Contains(p.PiEmployeeId));
        }
        var recent = new List<RecentProjectionSummary>();
        var includedPlanIds = new HashSet<int>();
        (DateTime CreatedAt, int Id)? cursor = null;
        const int batchSize = 30;
        while (recent.Count < 3)
        {
            var batch = plans;
            if (cursor is { } after)
                batch = batch.Where(p => p.CreatedAt < after.CreatedAt
                    || (p.CreatedAt == after.CreatedAt && p.Id < after.Id));
            var candidates = await batch
                .OrderByDescending(p => p.CreatedAt).ThenByDescending(p => p.Id)
                .Take(batchSize)
                .Select(p => new
                {
                    p.Id, p.Name, p.SeededAt, p.UpdatedBy, p.UpdatedAt, p.CreatedAt, p.CreatedBy, p.PiEmployeeId,
                    CreatedByName = db.Users
                        .Where(u => p.CreatedBy != null && (u.Kerberos == p.CreatedBy || u.Email == p.CreatedBy))
                        .Select(u => u.DisplayName).FirstOrDefault(),
                })
                .ToListAsync(ct);
            if (candidates.Count == 0) break;
            // Advance past the whole batch, including plans with unresolved PI identities.
            cursor = (candidates[^1].CreatedAt, candidates[^1].Id);

            var people = (await datamart.GetSearchablePeopleByEmployeeIdsAsync(
                    candidates.Select(p => p.PiEmployeeId).Distinct(), ct))
                .ToDictionary(p => p.EmployeeId, StringComparer.OrdinalIgnoreCase);
            foreach (var plan in candidates)
            {
                if (includedPlanIds.Contains(plan.Id) || !people.TryGetValue(plan.PiEmployeeId, out var pi)
                    || string.IsNullOrWhiteSpace(pi.IamId)) continue;
                includedPlanIds.Add(plan.Id);
                recent.Add(new(plan.Id, plan.Name, plan.SeededAt, plan.UpdatedBy, plan.UpdatedAt,
                    plan.CreatedAt, plan.CreatedBy, plan.CreatedByName, pi.IamId, pi.Name));
                if (recent.Count == 3) break;
            }
            if (candidates.Count < batchSize) break;
        }
        return Ok(recent);
    }

    /// <summary>Captures a fresh authorized draft without creating a saved plan or changing existing plans.</summary>
    [HttpGet("by-iam/{iamId}/seed")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Seed(string iamId, [FromQuery] int historyMonths = 3, CancellationToken ct = default)
    {
        if (!Windows.Contains(historyMonths)) return BadRequest("HistoryMonths must be 3, 6, or 12.");
        var (piEmployeeId, error) = await ResolvePiAsync(iamId, ct);
        if (error is not null) return error;

        return Ok(await seeder.CaptureDraftAsync(piEmployeeId!, historyMonths,
            User.GetUserIdentifier(), User.GetEmulatingUser(), ct));
    }

    /// <summary>Lists eligible tasks and their current available balances for the authorized PI portfolio without loading personnel.</summary>
    [HttpGet("by-iam/{iamId}/sources")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> Sources(string iamId, CancellationToken ct)
    {
        var (piEmployeeId, error) = await ResolvePiAsync(iamId, ct);
        if (error is not null) return error;
        var sources = await seeder.CaptureSourcesAsync(piEmployeeId!, User.GetUserIdentifier(), User.GetEmulatingUser(), ct);
        var nicknameMap = nicknames is null
            ? new Dictionary<(string, string), string>()
            : await nicknames.GetAsync(sources.Select(p => p.ProjectNumber), ct);
        return Ok(sources.Select(p =>
        {
            var (projectNickname, taskNickname) = ProjectNicknameService.Find(nicknameMap, p.ProjectNumber, p.TaskNumber);
            return new ProjectionSourceSummary(p.ProjectNumber!, p.ProjectName, p.TaskNumber, p.TaskName,
                p.Budgets.Sum(b => b.Budget - b.SpentToDate - b.Committed), p.CapturedAt, p.ProjectType,
                projectNickname, taskNickname);
        }).ToList());
    }

    /// <summary>Imports selected current task financials only; client assignment of local IDs cannot refresh staffing or persist a plan.</summary>
    [HttpPost("by-iam/{iamId}/sources/import")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> ImportSources(string iamId, ImportProjectionSourcesRequest request, CancellationToken ct)
    {
        if (request.Sources is null || request.Sources.Count == 0
            || request.Sources.Any(s => s is null || string.IsNullOrWhiteSpace(s.ProjectNumber)))
            return BadRequest("Select at least one project/task source.");
        var selectedKeys = request.Sources.Select(s => ProjectionSeedPolicy.TaskKey(s.ProjectNumber, s.TaskNumber)).ToList();
        if (selectedKeys.Distinct().Count() != selectedKeys.Count) return BadRequest("Each task may be selected only once.");
        var (piEmployeeId, error) = await ResolvePiAsync(iamId, ct);
        if (error is not null) return error;
        var sources = await seeder.CaptureSourcesAsync(piEmployeeId!,
            User.GetUserIdentifier(), User.GetEmulatingUser(), ct);
        var available = sources.ToDictionary(p => ProjectionSeedPolicy.TaskKey(p.ProjectNumber, p.TaskNumber));
        // Validate the complete selection against this fresh authorized read; never return a partial import.
        if (selectedKeys.Any(k => !available.ContainsKey(k))) return BadRequest("A selected source is no longer available in this PI's portfolio.");
        var selected = selectedKeys.Select(k => available[k]).ToList();
        await seeder.ApplyNicknamesAsync(selected, ct);
        return Ok(selected);
    }

    /// <summary>Creates the reviewed snapshot without fetching new source or personnel data.</summary>
    [HttpPost("by-iam/{iamId}")]
    public async Task<IActionResult> Create(string iamId, CreateProjectionRequest request, CancellationToken ct)
    {
        if (request.CreationKey == Guid.Empty)
            return BadRequest("A nonempty CreationKey is required when creating a reviewed draft.");
        if (request.Draft is null || !ValidDraft(request.Draft))
            return BadRequest("Draft requires valid sources, appointments, and expenses, including a nonnegative salary for every appointment, exact UTC SeededAt, unique positive IDs within their counters, and valid allocation references.");
        var (piEmployeeId, error) = await ResolvePiAsync(iamId, ct);
        if (error is not null) return error;

        var existing = await FindCreationAsync(piEmployeeId!, request.CreationKey, ct);
        if (existing is not null) return Ok(existing);
        var projection = new Projection
        {
            PiEmployeeId = piEmployeeId!,
            Name = request.Draft.Name,
            CreationKey = request.CreationKey,
        };
        CopySnapshot(projection, request.Draft);
        return await InsertAsync(projection, ct);
    }

    /// <summary>Copies the authorized stored snapshot, retaining nested IDs and assumptions without fetching fresh inputs.</summary>
    [HttpPost("{id:int}/duplicate")]
    public async Task<IActionResult> Duplicate(int id, DuplicateProjectionRequest request, CancellationToken ct)
    {
        if (!ValidName(request.Name)) return BadRequest("Name must contain 1 to 200 characters and cannot be blank.");
        if (request.CreationKey == Guid.Empty) return BadRequest("A nonempty CreationKey is required.");
        // Authorize the source on every attempt, including a replay of an already-created copy.
        var (source, error) = await LoadAsync(id, ct);
        if (error is not null) return error;
        var existing = await FindCreationAsync(source!.PiEmployeeId, request.CreationKey, ct);
        if (existing is not null) return Ok(existing);

        var snapshot = new ProjectionDraft(request.Name, source.SeededAt, source.Content);
        if (!ValidDraft(snapshot)) return BadRequest("The stored plan has incomplete or invalid inputs and cannot be duplicated.");

        var projection = new Projection
        {
            PiEmployeeId = source.PiEmployeeId,
            Name = request.Name,
            CreationKey = request.CreationKey,
        };
        CopySnapshot(projection, snapshot);
        return await InsertAsync(projection, ct);
    }

    [HttpGet("{id:int}")]
    public async Task<IActionResult> Get(int id, CancellationToken ct)
    {
        var (projection, error) = await LoadAsync(id, ct);
        return error ?? Ok(projection);
    }

    /// <summary>
    /// Saves editable scenario inputs and keeps the original <see cref="ProjectionContent.Comparison"/>.
    /// Updates audit fields while preserving snapshot, identity, and creator metadata.
    /// Saves keep captured averages, historical overrides, and explicit planned expenses as submitted.
    /// </summary>
    [HttpPut("{id:int}")]
    public async Task<IActionResult> Save(int id, SaveProjectionRequest request, CancellationToken ct)
    {
        if (!ValidToken(request.ExpectedUpdatedAt) || !ValidToken(request.ExpectedSeededAt))
            return BadRequest("ExpectedUpdatedAt and ExpectedSeededAt must be exact UTC timestamps from the loaded plan.");
        var (projection, error) = await LoadAsync(id, ct);
        if (error is not null) return error;
        if (projection!.SeededAt != request.ExpectedSeededAt) return SnapshotChanged();
        if (projection.UpdatedAt != request.ExpectedUpdatedAt) return Changed();

        var stored = projection.Content;
        var content = request.Content is null ? null : request.Content with { Comparison = stored.Comparison };
        if (content is null || !ValidDraft(new(request.Name, projection.SeededAt, content)))
            return BadRequest("The plan requires valid sources, appointments, and expenses, including a nonnegative salary for every appointment, unique positive IDs within their counters, and valid allocation references.");
        if (ReusesRetiredId(content, stored))
            return BadRequest("A removed appointment or funding source ID cannot be reused.");

        projection.Name = request.Name;
        ReplaceContent(projection, content);
        Touch(projection);
        try
        {
            // EF checks the loaded version again as part of the write.
            await db.SaveChangesAsync(ct);
            return Ok(projection);
        }
        catch (DbUpdateConcurrencyException)
        {
            db.Entry(projection).State = EntityState.Detached;
            return await ConcurrentChangeAsync(id, request.ExpectedSeededAt, ct);
        }
    }

    /// <summary>
    /// Saves a reviewed refresh: scenario content, its comparison, and a later capture time in one write.
    /// The caller merged and previewed the content, so no source data is read here.
    /// </summary>
    [HttpPost("{id:int}/refresh")]
    public async Task<IActionResult> Refresh(int id, RefreshProjectionRequest request, CancellationToken ct)
    {
        if (!ValidToken(request.ExpectedUpdatedAt) || !ValidToken(request.SeededAt))
            return BadRequest("ExpectedUpdatedAt and SeededAt must be exact UTC timestamps.");
        var (projection, error) = await LoadAsync(id, ct);
        if (error is not null) return error;
        if (projection!.UpdatedAt != request.ExpectedUpdatedAt) return Changed();
        if (request.SeededAt <= projection.SeededAt) return BadRequest("SeededAt must be later than the plan's current capture.");

        if (request.Content is null || !ValidDraft(new(projection.Name, request.SeededAt!.Value, request.Content)))
            return BadRequest("The refreshed plan has incomplete or invalid inputs. The saved plan was not changed.");
        if (ReusesRetiredId(request.Content, projection.Content))
            return BadRequest("A removed appointment or funding source ID cannot be reused.");

        projection.SeededAt = request.SeededAt.Value;
        ReplaceContent(projection, request.Content);
        Touch(projection);
        try
        {
            // EF checks the loaded version again as part of the write.
            await db.SaveChangesAsync(ct);
            return Ok(projection);
        }
        catch (DbUpdateConcurrencyException)
        {
            db.Entry(projection).State = EntityState.Detached;
            return await ConcurrentChangeAsync(id, null, ct);
        }
    }

    /// <summary>Deletes only the version originally loaded by the caller.</summary>
    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, [FromQuery] DateTime? expectedUpdatedAt, CancellationToken ct)
    {
        if (!ValidToken(expectedUpdatedAt)) return BadRequest("ExpectedUpdatedAt must be the exact UTC timestamp from the loaded plan.");
        var (projection, error) = await LoadAsync(id, ct);
        if (error is not null) return error;
        if (projection!.UpdatedAt != expectedUpdatedAt) return Changed();

        db.Entry(projection).Property(p => p.UpdatedAt).OriginalValue = expectedUpdatedAt!.Value;
        db.Projections.Remove(projection);
        try
        {
            await db.SaveChangesAsync(ct);
            return NoContent();
        }
        catch (DbUpdateConcurrencyException)
        {
            db.Entry(projection).State = EntityState.Detached;
            return await ConcurrentChangeAsync(id, null, ct);
        }
    }

    /// <summary>Reseeds only the loaded version from current data; identity, name, notes, forecast duration, and creator are kept.</summary>
    [HttpPost("{id:int}/reset")]
    public async Task<IActionResult> Reset(int id, HistoryMonthsRequest request, CancellationToken ct)
    {
        if (!Windows.Contains(request.HistoryMonths)) return BadRequest("HistoryMonths must be 3, 6, or 12.");
        if (!ValidToken(request.ExpectedUpdatedAt)) return BadRequest("ExpectedUpdatedAt must be the exact UTC timestamp from the loaded plan.");
        var (projection, error) = await LoadAsync(id, ct);
        if (error is not null) return error;
        if (projection!.UpdatedAt != request.ExpectedUpdatedAt) return Changed();
        db.Entry(projection).Property(p => p.UpdatedAt).OriginalValue = request.ExpectedUpdatedAt!.Value;

        var capture = await seeder.CaptureDraftAsync(projection.PiEmployeeId, request.HistoryMonths,
            User.GetUserIdentifier(), User.GetEmulatingUser(), ct, projection.SeededAt);
        // Reject incomplete fresh inputs before replacing any saved fields or advancing the version.
        var content = capture.Draft.Content with { Notes = projection.Content.Notes, ForecastMonths = projection.Content.ForecastMonths };
        if (!ValidDraft(capture.Draft with { Name = projection.Name, Content = content }))
            return BadRequest("Fresh data has incomplete or invalid inputs. The saved plan was not reset.");
        // Replace captured inputs while retaining the user's name, notes, and forecast duration.
        projection.SeededAt = capture.Draft.SeededAt;
        projection.Content = content;
        Touch(projection);
        try
        {
            await db.SaveChangesAsync(ct);
            return Ok(projection);
        }
        catch (DbUpdateConcurrencyException)
        {
            db.Entry(projection).State = EntityState.Detached;
            return await ConcurrentChangeAsync(id, null, ct);
        }
    }

    [HttpGet("lookups")]
    public async Task<IActionResult> Lookups(CancellationToken ct) =>
        Ok(new ProjectionLookups(await data.GetJobCodesAsync(ct), await data.GetExpenditureCategoriesAsync(ct), ProjectionAppointmentDefaults.Default));

    /// <summary>Loads the projection and applies the PI portfolio access rule.</summary>
    internal async Task<(Projection? projection, IActionResult? error)> LoadAsync(int id, CancellationToken ct)
    {
        var projection = await db.Projections.SingleOrDefaultAsync(p => p.Id == id, ct);
        if (projection is null) return (null, NotFound());
        return await CanAccessPiAsync(projection.PiEmployeeId, ct) ? (projection, null) : (null, Forbid());
    }

    /// <summary>Every write strictly advances the UTC audit token, including with a stalled clock.</summary>
    internal void Touch(Projection projection)
    {
        projection.UpdatedBy = User.GetUserIdentifier();
        projection.UpdatedAt = ProjectionTimestamps.Advance(projection.UpdatedAt,
            (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime);
    }

    private static bool ValidName(string? name) => !string.IsNullOrWhiteSpace(name) && name.Length <= ProjectionPlanDefaults.MaximumNameLength;

    /// <summary>Keep the exact selected duration within the date range supported by the saved plan and calculator.</summary>
    private static bool ValidForecastWindow(DateTime seededAt, int forecastMonths) =>
        forecastMonths is >= ProjectionPlanDefaults.MinimumForecastMonths and <= ProjectionPlanDefaults.MaximumForecastMonths
        && seededAt.Year * 12 + seededAt.Month + forecastMonths - 1 <= 9999 * 12 + 12;

    /// <summary>Copies the request so the tracked plan stays independent of it, and never lowers an ID counter.</summary>
    private static void ReplaceContent(Projection projection, ProjectionContent content)
    {
        var stored = projection.Content;
        projection.Content = JsonSerializer.Deserialize<ProjectionContent>(JsonSerializer.Serialize(content))! with
        {
            LastAppointmentId = Math.Max(stored.LastAppointmentId, content.LastAppointmentId),
            LastFundingSourceId = Math.Max(stored.LastFundingSourceId, content.LastFundingSourceId),
        };
    }

    private static bool ReusesRetiredId(ProjectionContent content, ProjectionContent stored) =>
        ReusesRetiredId(content.Appointments.Select(a => a.Id), stored.Appointments.Select(a => a.Id), stored.LastAppointmentId)
        || ReusesRetiredId(content.FundingSources.Select(s => s.Id), stored.FundingSources.Select(s => s.Id), stored.LastFundingSourceId);

    /// <summary>Protect the original comparison from pairing a retired ID with a new row.</summary>
    private static bool ReusesRetiredId(IEnumerable<int> submitted, IEnumerable<int> current, int lastId)
        => submitted.Except(current).Any(id => id <= lastId);

    private static bool ValidDraft(ProjectionDraft draft)
    {
        var content = draft.Content;
        if (!ValidName(draft.Name) || !ValidToken(draft.SeededAt) || content is null
            || !Windows.Contains(content.HistoryMonths)
            || !ValidForecastWindow(draft.SeededAt, content.ForecastMonths)
            || content.Notes?.Length > ProjectionPlanDefaults.MaximumNotesLength
            || content.LastAppointmentId < 0 || content.LastFundingSourceId < 0
            || !ValidComparison(content.Comparison, content.LastAppointmentId, content.LastFundingSourceId)
            || content.FundingSources is null || content.Appointments is null) return false;
        if (content.FundingSources.Any(p => p is null || p.Id <= 0 || p.Id > content.LastFundingSourceId || p.Budgets is null || p.CategoryAdjustments is null || p.Actuals is null || p.RunRates is null || p.HistoricalExpenseOverrides is null || p.Expenses is null
                || p.CategoryAdjustments.Any(a => a is null) || p.Budgets.Any(b => b is null) || p.Actuals.Any(a => a is null) || p.RunRates.Any(r => r is null)
                || p.HistoricalExpenseOverrides.Any(e => e is null) || p.Expenses.Any(e => e is null))
            || content.Appointments.Any(j => j is null || j.Id <= 0 || j.Id > content.LastAppointmentId || j.Allocations is null || j.Allocations.Any(f => f is null))) return false;
        if (!ValidSources(content.FundingSources) || !ValidAppointments(content.Appointments)) return false;
        var sourceIds = content.FundingSources.Select(p => p.Id).ToHashSet();
        return sourceIds.Count == content.FundingSources.Count
            && content.Appointments.Select(j => j.Id).Distinct().Count() == content.Appointments.Count
            && content.Appointments.SelectMany(j => j.Allocations).All(f => f.FundingSourceId is null || sourceIds.Contains(f.FundingSourceId.Value));
    }

    /// <summary>Captured inputs may have missing pay. Their immutable identities and scoped funding references must be usable.</summary>
    private static bool ValidComparison(ProjectionComparison? comparison, int lastAppointmentId, int lastFundingSourceId)
    {
        if (comparison?.Appointments is null || comparison.FundingSources is null
            || comparison.FundingSources.Any(s => s is null || s.Id <= 0 || s.Id > lastFundingSourceId || string.IsNullOrWhiteSpace(s.Name))
            || comparison.Appointments.Any(a => a is null || a.Id <= 0 || a.Id > lastAppointmentId
                || a.Allocations?.Any(f => f is null) == true)) return false;
        var sourceIds = comparison.FundingSources.Select(s => s.Id).ToHashSet();
        return sourceIds.Count == comparison.FundingSources.Count
            && comparison.Appointments.Select(a => a.Id).Distinct().Count() == comparison.Appointments.Count
            && comparison.Appointments.All(a => a.Allocations is null
                || a.Allocations.All(f => f.FundingSourceId is null || sourceIds.Contains(f.FundingSourceId.Value)));
    }

    /// <summary>Missing imported salary may be reviewed in a draft, but every retained appointment must be complete before persistence.</summary>
    private static bool ValidAppointments(List<ProjectionAppointment> appointments) => appointments.All(appointment =>
        appointment.MonthlySalary is >= 0
        && appointment.Fte is >= 0 and <= 1
        && appointment.CbrRate >= 0
        && appointment.ColaRate > -1
        && appointment.ColaMonth is >= 1 and <= 12
        && (appointment.FeeRemissionMonthly is null or >= 0)
        && !(appointment.StartDate > appointment.EndDate)
        && ValidAllocations(appointment.Allocations)
        && (appointment.IsSeeded || (appointment.StartDate is not null && !string.IsNullOrWhiteSpace(appointment.Name))));

    /// <summary>Each allocation must be valid on its own; funding gaps, overlaps, and dates outside source availability remain saveable.</summary>
    private static bool ValidAllocations(List<ProjectionFundingAllocation> allocations) => allocations.All(allocation =>
        allocation.Percent is >= 0 and <= 1
        && !(allocation.StartDate > allocation.EndDate));

    /// <summary>Historical overrides survive window changes; explicit expense dates need not overlap source availability.</summary>
    private static bool ValidExpenses(ProjectionFundingSource source) =>
        source.HistoricalExpenseOverrides.All(expense => ValidExpenseCategory(expense.ExpenditureCategory, historical: true))
        && source.HistoricalExpenseOverrides.Select(expense => expense.ExpenditureCategory.Trim()).Distinct(StringComparer.Ordinal).Count() == source.HistoricalExpenseOverrides.Count
        && source.Expenses.All(expense => expense.Id > 0
            && Enum.IsDefined(expense.Kind)
            && !string.IsNullOrWhiteSpace(expense.Description)
            && ValidExpenseCategory(expense.ExpenditureCategory, historical: false)
            && expense.StartMonth.Day == 1
            && (expense.Kind == ProjectionExpenseKind.OneTime
                ? expense.EndMonth is null
                : expense.EndMonth is null || (expense.EndMonth.Value.Day == 1 && expense.StartMonth <= expense.EndMonth.Value)))
        && source.Expenses.Select(expense => expense.Id).Distinct().Count() == source.Expenses.Count;

    private static bool ValidExpenseCategory(string? category, bool historical)
    {
        if (string.IsNullOrWhiteSpace(category)) return false;
        return !Regex.IsMatch(category.Trim(), historical ? @"^(01|02|04)(?:\s|-|$)" : @"^(01|02)(?:\s|-|$)");
    }

    /// <summary>Each source has an explicit capture and kind; a captured task may appear only once in a plan.</summary>
    private static bool ValidSources(List<ProjectionFundingSource> sources)
    {
        foreach (var source in sources)
        {
            if (!ValidToken(source.CapturedAt) || !Enum.IsDefined(source.SourceKind)
                || string.IsNullOrWhiteSpace(source.Name) || source.StartDate > source.EndDate || !ValidExpenses(source) || !ValidSourceBudgets(source)) return false;
            if (source.SourceKind == ProjectionSourceKind.Task && string.IsNullOrWhiteSpace(source.ProjectNumber)) return false;
            if (source.SourceKind == ProjectionSourceKind.Planned
                && (source.ProjectNumber is not null || source.TaskNumber is not null || source.StartDate is null)) return false;
        }
        var tasks = sources.Where(s => s.SourceKind == ProjectionSourceKind.Task).ToList();
        return tasks.Select(s => ProjectionSeedPolicy.TaskKey(s.ProjectNumber, s.TaskNumber)).Distinct().Count() == tasks.Count;
    }

    /// <summary>Category identity is its full financial label; saving a captured plan does not require live datamart access.</summary>
    private static bool ValidSourceBudgets(ProjectionFundingSource source)
    {
        if (source.CategoryAdjustments.Any(row => !ValidFinancialCategory(row.ExpenditureCategory) || row.Amount != decimal.Round(row.Amount, 2))
            || source.CategoryAdjustments.Select(row => row.ExpenditureCategory).Distinct(StringComparer.Ordinal).Count() != source.CategoryAdjustments.Count)
            return false;
        var categoryBased = source.SourceKind == ProjectionSourceKind.Planned
            ? source.PlannedBudgetMode == ProjectionPlannedBudgetMode.Categories
            : source.ProjectType?.Trim().ToLowerInvariant() is "sponsored" or "sponsored capital";
        if (categoryBased ? source.BalanceAdjustment != 0 : source.CategoryAdjustments.Count != 0) return false;
        if (source.SourceKind == ProjectionSourceKind.Task)
            return source.PlannedBudgetMode is null && source.InitialPlannedBalance == 0;
        if (source.PlannedBudgetMode is null || !Enum.IsDefined(source.PlannedBudgetMode.Value)
            || source.Actuals.Count != 0 || source.RunRates.Count != 0
            || source.CapturedStartDate is not null || source.CapturedEndDate is not null)
            return false;
        if (source.PlannedBudgetMode == ProjectionPlannedBudgetMode.GeneralPool) return source.Budgets.Count == 0;
        return source.InitialPlannedBalance == 0
            && source.Budgets.All(row => ValidFinancialCategory(row.ExpenditureCategory) && row.Budget == decimal.Round(row.Budget, 2) && row.SpentToDate == 0 && row.Committed == 0)
            && source.Budgets.Select(row => row.ExpenditureCategory).Distinct(StringComparer.Ordinal).Count() == source.Budgets.Count;
    }

    private static bool ValidFinancialCategory(string? category) => category is { Length: <= 200 }
        && Regex.IsMatch(category, @"^0[1-9] - \S(?:.*\S)?\z");

    private static void CopySnapshot(Projection projection, ProjectionDraft snapshot)
    {
        var copy = JsonSerializer.Deserialize<ProjectionDraft>(JsonSerializer.Serialize(snapshot))!;
        projection.SeededAt = copy.SeededAt;
        projection.Content = copy.Content;
    }

    private Task<Projection?> FindCreationAsync(string piEmployeeId, Guid creationKey, CancellationToken ct) =>
        db.Projections.AsNoTracking()
            .SingleOrDefaultAsync(p => p.PiEmployeeId == piEmployeeId && p.CreationKey == creationKey, ct);

    /// <summary>The database unique key chooses one creation winner; retries return that row without replacing subsequent edits.</summary>
    private async Task<IActionResult> InsertAsync(Projection projection, CancellationToken ct)
    {
        projection.CreatedBy = User.GetUserIdentifier();
        projection.CreatedAt = (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime;
        Touch(projection);
        db.Projections.Add(projection);
        try
        {
            await db.SaveChangesAsync(ct);
            return Ok(projection);
        }
        catch (DbUpdateException exception) when (IsCreationKeyConflict(exception))
        {
            db.Entry(projection).State = EntityState.Detached;
            // A winning insert may have raced with an access change; never return it without rechecking.
            if (!await CanAccessPiAsync(projection.PiEmployeeId, ct)) return Forbid();
            var existing = await FindCreationAsync(projection.PiEmployeeId, projection.CreationKey, ct);
            if (existing is null) throw;
            return Ok(existing);
        }
    }

    /// <summary>Only the creation-key unique index represents a safely replayable insert race.</summary>
    private static bool IsCreationKeyConflict(DbUpdateException exception) =>
        exception.InnerException is SqlException sqlException && sqlException.Errors.Cast<SqlError>().Any(error =>
            error.Number is 2601 or 2627 && error.Message.Contains("IX_Projections_PiEmployeeId_CreationKey", StringComparison.OrdinalIgnoreCase));

    /// <summary>Missing or ambiguous timestamps must never disable an atomic version check.</summary>
    private static bool ValidToken(DateTime? timestamp) =>
        timestamp is { Kind: DateTimeKind.Utc } && timestamp.Value > DateTime.MinValue && timestamp.Value < DateTime.MaxValue;

    private ConflictObjectResult Changed() =>
        Conflict(new ProjectionConflict("conflict", "The plan changed since it was loaded."));

    private ConflictObjectResult SnapshotChanged() =>
        Conflict(new ProjectionConflict("snapshotChanged", "The plan was reset. Reload its current snapshot before saving."));

    /// <summary>Rechecks existence, access and snapshot after a failed atomic version check.</summary>
    private async Task<IActionResult> ConcurrentChangeAsync(int id, DateTime? expectedSeededAt, CancellationToken ct)
    {
        var (projection, error) = await LoadAsync(id, ct);
        if (error is not null) return error;
        return expectedSeededAt is not null && projection!.SeededAt != expectedSeededAt ? SnapshotChanged() : Changed();
    }

    private async Task<bool> IsFinancialViewerAsync() =>
        (await authorization.AuthorizeAsync(User, null, AuthorizationHelper.Policies.CanViewFinancials)).Succeeded;

    /// <summary>CanViewFinancials, the PI themselves, or PI/PM on any of the PI's projects.</summary>
    private async Task<bool> CanAccessPiAsync(string piEmployeeId, CancellationToken ct) =>
        await IsFinancialViewerAsync()
        || await portfolio.IsOnAnyProjectForPiAsync(await GetCurrentEmployeeIdAsync(ct), piEmployeeId, ct);

    private async Task<(string? piEmployeeId, IActionResult? error)> ResolvePiAsync(string iamId, CancellationToken ct)
    {
        var person = await datamart.GetSearchablePersonByIamIdAsync(iamId, ct);
        // Restricted callers must not be able to tell unknown IAM ids from inaccessible portfolios.
        if (person is null) return (null, await IsFinancialViewerAsync() ? NotFound() : Forbid());
        return await CanAccessPiAsync(person.EmployeeId, ct) ? (person.EmployeeId, null) : (null, Forbid());
    }

    private async Task<string?> GetCurrentEmployeeIdAsync(CancellationToken ct) =>
        (await users.GetByIdAsync(User.GetUserId(), ct))?.EmployeeId;
}
