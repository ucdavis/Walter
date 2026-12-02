using System;
using System.Security.Claims;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.Identity.Web;
using Server.Services;

namespace server.Helpers;

public static class AuthenticationHelper
{
    /// <summary>The local sandbox issues its own cookie and refreshes the roles from Walter on every request.</summary>
    public static void AddSandboxAuthentication(this IServiceCollection services, string? cookieSuffix)
    {
        var prefix = $"Walter.Sandbox.{cookieSuffix ?? "local"}";
        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(options =>
            {
                options.Cookie.Name = $"{prefix}.Auth";
                options.Cookie.SameSite = SameSiteMode.Strict;
                options.LoginPath = "/login";
                options.Events.OnValidatePrincipal = OnValidatePrincipal;
            });
        services.AddAntiforgery(options => options.Cookie.Name = $"{prefix}.Antiforgery");
    }

    /// <summary>
    /// Configures Microsoft Identity Web authentication with Azure AD/Entra ID
    /// </summary>
    public static IServiceCollection AddAuthenticationServices(
        this IServiceCollection services,
        IConfiguration configuration,
        string dbConnectionString)
    {
        if (string.IsNullOrWhiteSpace(dbConnectionString))
        {
            throw new InvalidOperationException("Database connection string is required for distributed token caching.");
        }

        // Persist MSAL token cache in SQL so delegated Graph calls survive server restarts.
        // Table is created via EF Core migrations in server.core (see AppCache migration).
        // https://learn.microsoft.com/en-us/entra/msal/dotnet/how-to/token-cache-serialization?tabs=aspnetcore
        services.AddDistributedSqlServerCache(options =>
        {
            options.ConnectionString = dbConnectionString;
            options.SchemaName = "dbo";
            options.TableName = "AppCache";
            // IMPORTANT: SqlServerCache defaults to a ~20 minute sliding expiration.
            // If left as-is, MSAL's distributed token cache entries can expire quickly,
            // causing MsalUiRequiredException (user_null) while the auth cookie is still valid.
            // if we use distributed cache for something else later, we may need to revisit this.
            options.DefaultSlidingExpiration = TimeSpan.FromDays(14);
        });

        var authBuilder = services
            .AddAuthentication(options =>
            {
                options.DefaultScheme = CookieAuthenticationDefaults.AuthenticationScheme;
                options.DefaultChallengeScheme = OpenIdConnectDefaults.AuthenticationScheme;
            })
            .AddMicrosoftIdentityWebApp(options =>
            {
                configuration.Bind("Auth", options);

                options.Scope.Add("User.Read.All"); // ability to look up other users and our own extension attributes

                options.TokenValidationParameters = new()
                {
                    NameClaimType = "name",
                    RoleClaimType = ClaimTypes.Role
                };

                options.Events ??= new OpenIdConnectEvents();
                options.Events.OnRedirectToIdentityProvider = OnRedirectToIdentityProvider;
                options.Events.OnTokenValidated = OnTokenValidated;
            });

        authBuilder
            .EnableTokenAcquisitionToCallDownstreamApi(initialScopes: EntraUserAttributeService.RequiredScopes)
            .AddDistributedTokenCaches();

        services.PostConfigure<CookieAuthenticationOptions>(CookieAuthenticationDefaults.AuthenticationScheme, options =>
        {
            options.Events = new CookieAuthenticationEvents
            {
                OnValidatePrincipal = OnValidatePrincipal,
                OnRedirectToAccessDenied = ctx =>
                {
                    // If the request is for an API endpoint, don't redirect to the access denied page
                    if (ctx.Request.Path.StartsWithSegments("/api"))
                    {
                        ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
                    }
                    return Task.CompletedTask;
                }
            };
        });

        return services;
    }

    /// <summary>
    /// Handles redirect to identity provider - prevents API endpoints from redirecting to login page
    /// </summary>
    private static Task OnRedirectToIdentityProvider(Microsoft.AspNetCore.Authentication.OpenIdConnect.RedirectContext ctx)
    {
        // If the request is for an API endpoint, don't redirect to the login page
        if (ctx.Request.Path.StartsWithSegments("/api"))
        {
            ctx.Response.StatusCode = 401;
            ctx.HandleResponse();
            return Task.CompletedTask;
        }

        // Set domain hint for UC Davis
        ctx.ProtocolMessage.DomainHint = "ucdavis.edu";

        return Task.CompletedTask;
    }

    /// <summary>
    /// Handles token validation - loads user roles on first login
    /// </summary>
    private static async Task OnTokenValidated(TokenValidatedContext ctx)
    {
        var principal = ctx.Principal ?? throw new InvalidOperationException("Token validation did not provide a claims principal.");
        var userId = principal.GetUserId();
        var userObjectId = userId.ToString();

        var profileOrchestrator = ctx.HttpContext.RequestServices.GetRequiredService<IUserProfileOrchestrator>();
        var cancellationToken = ctx.HttpContext.RequestAborted;

        await profileOrchestrator.EnsureUserProfileAsync(userId, userObjectId, principal, cancellationToken);

        // now we have our user in the DB, and can load them via their name identifier.
        // we'll load the roles from the db when validating the cookie on future requests.
        // If we want, later on we can add roles/attribute claims here for the initial login token.
    }

    /// <summary>
    /// Validates cookie principal on every request - updates user roles/claims if needed
    /// </summary>
    private static async Task OnValidatePrincipal(CookieValidatePrincipalContext ctx)
    {
        // On every request with a cookie, check if the user's roles/claims need updating
        // We could use a cache here or roleVersion or timestamp or something, but for simplicity we'll just hit the DB every time
        var userService = ctx.HttpContext.RequestServices.GetRequiredService<IUserService>();
        var updated = await userService.UpdateUserPrincipalIfNeeded(ctx.Principal!);

        if (updated != null)
        {
            ctx.ReplacePrincipal(updated);
            ctx.ShouldRenew = true; // Renew the cookie with the new principal
        }
    }

}
