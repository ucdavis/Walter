using Microsoft.Extensions.Diagnostics.HealthChecks;
using server.core.Data;
using server.core.Services;

namespace server.HealthChecks;

/// <summary>Exercise the sandbox SQL login and the deployed People procedure, bypassing the in-memory demo router.</summary>
public sealed class SandboxDatamartHealthCheck(DatamartService datamart) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken cancellationToken = default)
    {
        var ada = await datamart.GetSearchablePersonByIamIdAsync(DemoLogin.Pi.IamId, cancellationToken);
        return ada?.EmployeeId == DemoLogin.Pi.EmployeeId
            ? HealthCheckResult.Healthy()
            : HealthCheckResult.Unhealthy("Sandbox People fixture is missing.");
    }
}
