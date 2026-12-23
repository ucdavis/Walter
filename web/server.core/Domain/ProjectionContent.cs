using System.Text.Json.Serialization;
using server.core.Models;

namespace server.core.Domain;

/// <summary>Typed scenario document; plan identity, name, capture anchor, and concurrency metadata live on Projection.</summary>
public sealed record ProjectionContent
{
    /// <summary>3, 6, or 12; selects captured historical averages without changing custom expense amounts.</summary>
    [JsonRequired]
    public int HistoryMonths { get; set; } = 3;

    /// <summary>Number of forecast calendar months from the plan's capture month, including that month.</summary>
    [JsonRequired]
    public int ForecastMonths { get; set; } = ProjectionPlanDefaults.DefaultForecastMonths;

    /// <summary>Optional plain-text planning context; has no effect on forecast calculations.</summary>
    public string? Notes { get; set; }

    /// <summary>Original staffing assumptions and the source labels needed to compare funding shares.</summary>
    [JsonRequired]
    public ProjectionComparison Comparison { get; set; } = new();

    /// <summary>Highest appointment identity issued in this snapshot, including removed appointments.</summary>
    [JsonRequired]
    public int LastAppointmentId { get; set; }
    /// <summary>Highest funding source identity issued in this snapshot, including removed sources.</summary>
    [JsonRequired]
    public int LastFundingSourceId { get; set; }

    [JsonRequired]
    public List<ProjectionFundingSource> FundingSources { get; set; } = [];
    [JsonRequired]
    public List<ProjectionAppointment> Appointments { get; set; } = [];
}

public sealed record ProjectionComparison
{
    [JsonRequired]
    public List<ProjectionCapturedAppointment> Appointments { get; init; } = [];
    /// <summary>Retains enough identity to label excluded sources and their original funding shares.</summary>
    [JsonRequired]
    public List<ProjectionCapturedSource> FundingSources { get; init; } = [];
}

public sealed record ProjectionCapturedAppointment
{
    public int Id { get; init; }
    public string? PositionNumber { get; init; }
    public string Name { get; init; } = "";
    public string? JobCode { get; init; }
    public string? Title { get; init; }
    public string RateSet { get; init; } = "DVCMP";
    public decimal? MonthlySalary { get; init; }
    public decimal Fte { get; init; }
    [JsonRequired]
    public decimal CbrRate { get; init; }
    public decimal VacationAccrualRate { get; init; }
    public decimal ColaRate { get; init; }
    public int ColaMonth { get; init; } = 7;
    public decimal? FeeRemissionMonthly { get; init; }
    public DateOnly? StartDate { get; init; }
    public DateOnly? EndDate { get; init; }
    /// <summary>Null records an Unsplit appointment whose original funding schedule is unavailable.</summary>
    [JsonRequired]
    public List<ProjectionFundingAllocation>? Allocations { get; init; } = [];
}

public sealed record ProjectionCapturedSource(int Id, string Name, string? ProjectNumber, string? TaskNumber,
    string? ProjectOwningOrgCode = null);
