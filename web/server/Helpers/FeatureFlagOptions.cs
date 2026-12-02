using server.core.Services;

namespace server.Helpers;

/// <summary>
/// Backend rollout settings and legacy UI defaults bound from "FeatureFlags". The UI values
/// seed Microsoft Feature Management only when no Azure App Configuration endpoint is configured.
/// </summary>
public sealed class FeatureFlagOptions
{
    public const string SectionName = "FeatureFlags";

    /// <summary>
    /// Uses legacy AE GraphQL PPM reads by default. False uses imported datamart data for
    /// project search, portfolios, authorization, and PM role synchronization during
    /// login or new-user emulation provisioning.
    /// </summary>
    public bool UseGraphQLAPI { get; set; } = true;

    public bool BurndownEnabled { get; set; }

    public bool ExpenditureProgressEnabled { get; set; }

    public bool ProjectCostsEnabled { get; set; }

    public bool ProjectionsEnabled { get; set; }

    public bool NicknamesEnabled { get; set; }

    /// <summary>Serves in-memory demo data for ids starting with DEMO. Read once at startup.</summary>
    public bool DemoDataEnabled { get; set; }

    /// <summary>The fictional portfolio identities can be resolved only by the demo data router.</summary>
    public bool SupportsDemoLogins(DatamartOptions datamart) =>
        DemoDataEnabled && !UseGraphQLAPI && !string.IsNullOrWhiteSpace(datamart.ConnectionString);
}
