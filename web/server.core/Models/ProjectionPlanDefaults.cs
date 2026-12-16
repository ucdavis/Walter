namespace server.core.Models;

/// <summary>Initial plan settings and editor limits; saved plans keep their selected forecast duration and notes.</summary>
public static class ProjectionPlanDefaults
{
    public const int DefaultForecastMonths = 12;
    public const int MinimumForecastMonths = 1;
    public const int MaximumForecastMonths = 36;
    public const int MaximumNameLength = 200;
    public const int MaximumNotesLength = 2000;
}
