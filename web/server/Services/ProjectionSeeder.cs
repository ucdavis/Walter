using server.core.Domain;
using server.core.Models;
using server.core.Services;

namespace server.Services;

/// <summary>Builds a plan's funding sources and appointments from a fresh datamart snapshot.</summary>
public sealed class ProjectionSeeder(IProjectionDataSource data, TimeProvider? timeProvider = null,
    ProjectNicknameService? nicknames = null)
{
    /// <summary>Captures editable inputs and setup-only roster provenance using one UTC anchor, without constructing a saved entity.</summary>
    public async Task<ProjectionSeedResponse> CaptureDraftAsync(string piEmployeeId, int historyMonths,
        string? applicationUser, string? emulatingUser, CancellationToken ct, DateTime previousSeededAt = default)
    {
        // Resets must advance even with a stalled clock; the query and returned capture always share one anchor.
        var snapshotAtUtc = ProjectionTimestamps.Advance(previousSeededAt,
            (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime);
        var seed = await data.GetProjectionSeedAsync(piEmployeeId, snapshotAtUtc, applicationUser, emulatingUser, ct);
        var prepared = ProjectionSeedPolicy.Prepare(seed, snapshotAtUtc);
        await ApplyNicknamesAsync(prepared.FundingSources, ct);
        // Include excluded source projects so their dated funding remains outside the prepared plan.
        var projectNumbers = seed.Projects.Select(p => p.ProjectNumber).Distinct().ToList();
        var personnel = projectNumbers.Count == 0
            ? Array.Empty<PositionBudgetRecord>()
            : await data.GetCognosPositionBudgetsAsync(projectNumbers, applicationUser, emulatingUser, ct);

        (bool Known, ProjectionFundingSource? Source) Match(PositionBudgetRecord r)
        {
            var known = prepared.TryMatchFunding(r.ProjectId, r.Task, out var source);
            return (known, source);
        }

        var appointments = new List<ProjectionAppointment>();
        var captures = new List<ProjectionCapturedAppointment>();
        var roster = new List<ProjectionRosterEntry>();
        foreach (var group in personnel.Where(r => !r.IsFuture).GroupBy(r => (r.EmployeeId, r.PositionNumber)))
        {
            var rows = group.ToList();
            // Match raw rows even when Unsplit prevents constructing allocations, so task selection cannot hide that appointment.
            var fundingSourceIds = rows.Select(Match).Where(m => m.Source is not null)
                .Select(m => m.Source!.Id).Distinct().Order().ToList();
            var unsplit = rows.Any(r => r.EarnCodeStatus == "Unsplit");
            var appointment = ToAppointment(appointments.Count + 1, rows, unsplit, Match);
            appointments.Add(appointment);
            captures.Add(CaptureAppointment(appointment, rows[0].Name, unsplit));
            roster.Add(new(appointment.Id, fundingSourceIds));
        }
        return new(new("New projection", snapshotAtUtc, new ProjectionContent
        {
            HistoryMonths = historyMonths,
            FundingSources = prepared.FundingSources,
            Appointments = appointments,
            // Setup edits must never mutate the original inputs, including their nested allocation schedules.
            Comparison = new()
            {
                Appointments = captures,
                FundingSources = prepared.FundingSources.Select(s => new ProjectionCapturedSource(s.Id, s.Name, s.ProjectNumber, s.TaskNumber, s.ProjectOwningOrgCode)).ToList(),
            },
            LastAppointmentId = appointments.Select(a => a.Id).DefaultIfEmpty().Max(),
            LastFundingSourceId = prepared.FundingSources.Select(s => s.Id).DefaultIfEmpty().Max(),
        }), roster);
    }

    /// <summary>
    /// Copies current shared nicknames into newly captured sources. Plans keep the copy until a refresh: later
    /// nickname changes do not reach existing plans before then, and renames made in a plan stay in that plan.
    /// </summary>
    public async Task ApplyNicknamesAsync(IReadOnlyCollection<ProjectionFundingSource> sources, CancellationToken ct)
    {
        if (nicknames is null) return;
        var map = await nicknames.GetAsync(sources.Select(s => s.ProjectNumber), ct);
        foreach (var source in sources)
        {
            var (project, task) = ProjectNicknameService.Find(map, source.ProjectNumber, source.TaskNumber);
            // Name and ProjectName move together so the client still reads the source as not renamed.
            if (project is not null) source.Name = source.ProjectName = project;
            if (task is not null) source.TaskName = task;
        }
    }

    /// <summary>Captures eligible task financials for Add without querying personnel or changing any saved plan.</summary>
    public async Task<List<ProjectionFundingSource>> CaptureSourcesAsync(string piEmployeeId,
        string? applicationUser, string? emulatingUser, CancellationToken ct)
    {
        var snapshotAtUtc = (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime;
        var seed = await data.GetProjectionSeedAsync(piEmployeeId, snapshotAtUtc, applicationUser, emulatingUser, ct);
        return ProjectionSeedPolicy.Prepare(seed, snapshotAtUtc).FundingSources;
    }

    private static ProjectionCapturedAppointment CaptureAppointment(ProjectionAppointment a, string? originalName, bool unsplit) => new()
    {
        Id = a.Id,
        PositionNumber = a.PositionNumber,
        Name = string.IsNullOrWhiteSpace(originalName) ? $"Appointment {a.Id}" : originalName,
        JobCode = a.JobCode,
        Title = a.Title,
        RateSet = a.RateSet,
        MonthlySalary = a.MonthlySalary,
        Fte = a.Fte,
        CbrRate = a.CbrRate,
        VacationAccrualRate = a.VacationAccrualRate,
        ColaRate = a.ColaRate,
        ColaMonth = a.ColaMonth,
        FeeRemissionMonthly = a.FeeRemissionMonthly,
        StartDate = a.StartDate,
        EndDate = a.EndDate,
        Allocations = unsplit ? null : a.Allocations.Select(f => new ProjectionFundingAllocation
        {
            FundingSourceId = f.FundingSourceId,
            Percent = f.Percent,
            StartDate = f.StartDate,
            EndDate = f.EndDate,
        }).ToList(),
    };

    private static ProjectionAppointment ToAppointment(int id, List<PositionBudgetRecord> rows, bool unsplit,
        Func<PositionBudgetRecord, (bool Known, ProjectionFundingSource? Source)> match)
    {
        var first = rows[0];
        var appointment = new ProjectionAppointment
        {
            Id = id,
            EmployeeId = first.EmployeeId,
            PositionNumber = first.PositionNumber,
            Name = first.Name ?? first.EmployeeId ?? "",
            JobCode = first.JobCode,
            Title = first.PositionDescription,
            RateSet = first.BusinessUnit ?? "DVCMP",
            MonthlySalary = unsplit ? null : first.MonthlyRate,
            Fte = first.Fte ?? 0,
            CbrRate = first.CompositeBenefitRate ?? ProjectionAppointmentDefaults.Default.CbrRate,
            VacationAccrualRate = first.VacationAccrual ?? 0,
            ColaRate = ProjectionAppointmentDefaults.Default.ColaRate,
            ColaMonth = ProjectionAppointmentDefaults.Default.ColaMonth,
            StartDate = ToDate(first.JobEffectiveDate),
            EndDate = ToDate(first.JobEndDate),
            IsSeeded = true,
            HasUnmatchedFunding = rows.Any(r => !match(r).Known),
        };
        if (unsplit) return appointment;

        foreach (var r in rows)
        {
            var matched = match(r);
            if (!matched.Known) continue;
            appointment.Allocations.Add(new ProjectionFundingAllocation
            {
                FundingSourceId = matched.Source?.Id,
                Percent = (r.DistributionPercent ?? 0) / 100 * (r.EarnCodeShare ?? 1),
                StartDate = ToDate(r.FundingEffectiveDate),
                EndDate = ToDate(r.FundingEndDate),
            });
        }

        // Count all imported shares before omitting unknown tasks, so their gaps never become outside funding.
        var funded = rows.Sum(r => (r.DistributionPercent ?? 0) / 100 * (r.EarnCodeShare ?? 1));
        if (funded < 1)
            appointment.Allocations.Add(new ProjectionFundingAllocation { Percent = 1 - funded });
        return appointment;
    }

    private static DateOnly? ToDate(DateTime? value) => value is null ? null : DateOnly.FromDateTime(value.Value);
}
