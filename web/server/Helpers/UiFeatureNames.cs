namespace server.Helpers;

public static class UiFeatureNames
{
    public const string Burndown = "walter.BurndownEnabled";
    public const string ExpenditureProgress = "walter.ExpenditureProgressEnabled";
    public const string ProjectCosts = "walter.ProjectCostsEnabled";
    public const string ProjectWorkbook = "walter.ProjectWorkbookEnabled";
    public const string Projections = "walter.ProjectionsEnabled";
    public const string Nicknames = "walter.NicknamesEnabled";
    public const string StaffingList = "walter.StaffingListEnabled";

    public static readonly IReadOnlyDictionary<string, string> LegacyNames = new Dictionary<string, string>
    {
        [nameof(FeatureFlagOptions.BurndownEnabled)] = Burndown,
        [nameof(FeatureFlagOptions.ExpenditureProgressEnabled)] = ExpenditureProgress,
        [nameof(FeatureFlagOptions.ProjectCostsEnabled)] = ProjectCosts,
        [nameof(FeatureFlagOptions.ProjectWorkbookEnabled)] = ProjectWorkbook,
        [nameof(FeatureFlagOptions.ProjectionsEnabled)] = Projections,
        [nameof(FeatureFlagOptions.NicknamesEnabled)] = Nicknames,
        [nameof(FeatureFlagOptions.StaffingListEnabled)] = StaffingList,
    };
}
