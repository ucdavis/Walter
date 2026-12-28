using Microsoft.AspNetCore.Authorization;
using server.core.Domain;

namespace server.Helpers;

public static class AuthorizationHelper
{
    public static class Policies
    {
        public const string CanViewAccruals = nameof(CanViewAccruals);
        public const string CanViewFinancials = nameof(CanViewFinancials);
        public const string IsManager = nameof(IsManager);
        public const string IsSystem = nameof(IsSystem);
        public const string CanViewDepartmentBalances = nameof(CanViewDepartmentBalances);
        public const string CanUseAssistant = nameof(CanUseAssistant);
    }

    /// <summary>
    /// Configures authorization policies for the application.
    /// Admin role bypasses all policy checks via AdminBypassHandler.
    /// </summary>
    public static IServiceCollection AddAuthorizationPolicies(this IServiceCollection services)
    {
        services.AddAuthorization(options =>
        {
            options.AddPolicy(Policies.CanViewAccruals, policy =>
                policy.RequireRole(Role.Names.AccrualViewer));

            options.AddPolicy(Policies.CanViewFinancials, policy =>
                policy.RequireRole(Role.Names.FinancialViewer));

            options.AddPolicy(Policies.IsManager, policy =>
                policy.RequireRole(Role.Names.Manager));

            options.AddPolicy(Policies.IsSystem, policy =>
                policy.RequireRole(Role.Names.System));

            options.AddPolicy(Policies.CanViewDepartmentBalances, policy =>
                policy.RequireRole(Role.Names.DepartmentViewer));

            options.AddPolicy(Policies.CanUseAssistant, policy =>
                policy.RequireRole(Role.Names.AssistantUser));
        });

        services.AddSingleton<IAuthorizationHandler, AdminBypassHandler>();

        return services;
    }
}

/// <summary>
/// Authorization handler that grants Admin role access to all resources.
/// This handler runs for every authorization check and succeeds all requirements
/// if the user has the Admin role.
/// Note: System role is intentionally excluded - it only grants access to system
/// operations like user emulation, not general application resources.
/// </summary>
public class AdminBypassHandler : IAuthorizationHandler
{
    public Task HandleAsync(AuthorizationHandlerContext context)
    {
        var user = context.User;

        if (user.IsInRole(Role.Names.Admin))
        {
            foreach (var requirement in context.PendingRequirements.ToList())
            {
                context.Succeed(requirement);
            }
        }

        return Task.CompletedTask;
    }
}
