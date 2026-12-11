using System.Net;
using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Identity.Web;
using Microsoft.Extensions.Options;
using server.Helpers;
using server.core.Data;
using server.core.Services;

namespace Server.Controllers;

[AllowAnonymous]
public sealed class AccountController : Controller
{
    private readonly IWebHostEnvironment _env;
    private readonly AppDbContext _dbContext;
    private readonly bool _demoEnabled;

    public AccountController(IWebHostEnvironment env, AppDbContext dbContext,
        IOptions<FeatureFlagOptions> flags, IOptions<DatamartOptions> datamart)
    {
        _env = env;
        _dbContext = dbContext;
        _demoEnabled = flags.Value.SupportsDemoLogins(datamart.Value);
    }

    [HttpGet("login")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ApiExplorerSettings(IgnoreApi = true)]
    public async Task<IActionResult> Login([FromQuery] string? returnUrl, [FromQuery(Name = "as")] string? asOption)
    {
        var safeReturnUrl = NormalizeReturnUrl(returnUrl);

        // Keep the Entra challenge for deployed environments and remote Development requests.
        var sandbox = _env.IsEnvironment("Sandbox");
        if (!sandbox && !IsDevLoopback(HttpContext))
        {
            if (User.Identity?.IsAuthenticated == true)
            {
                return Redirect(safeReturnUrl);
            }

            return Challenge(
                new AuthenticationProperties { RedirectUri = safeReturnUrl },
                OpenIdConnectDefaults.AuthenticationScheme);
        }

        var normalizedAs = asOption?.Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(normalizedAs))
        {
            return RedirectToChooser(safeReturnUrl, error: null);
        }

        // Sandbox has no Entra provider and may sign in only as the seeded fictional users.
        if (sandbox)
        {
            return RedirectToChooser(safeReturnUrl, error: "Select a demo login.");
        }

        if (normalizedAs == "self")
        {
            // Redirect to OIDC challenge for self login
            return Challenge(
                new AuthenticationProperties { RedirectUri = safeReturnUrl },
                OpenIdConnectDefaults.AuthenticationScheme);
        }

        if (normalizedAs == "pi")
        {
            return await SignInAsUserAsync(
                email: "esspang@ucdavis.edu",
                kerberosFallback: "esspang",
                safeReturnUrl: safeReturnUrl);
        }

        if (normalizedAs == "pm")
        {
            return await SignInAsUserAsync(
                email: "kkolson@ucdavis.edu",
                kerberosFallback: "kkolson",
                safeReturnUrl: safeReturnUrl);
        }

        if (normalizedAs == "accrual")
        {
            return await SignInAsUserAsync(
                email: DevelopmentSeedData.AccrualViewerEmail,
                kerberosFallback: DevelopmentSeedData.AccrualViewerKerberos,
                safeReturnUrl: safeReturnUrl);
        }

        return RedirectToChooser(
            safeReturnUrl,
            error: $"Unknown login option '{asOption}'.");
    }

    public sealed record LoginChoice(string Option, string Title, string Detail);
    public sealed record LoginChooserOptions(string ReturnUrl, string? SignedInAs,
        IReadOnlyList<LoginChoice> DevelopmentAccounts, IReadOnlyList<LoginChoice> DemoAccounts,
        string? AntiforgeryFieldName, string? AntiforgeryToken);

    /// <summary>Supplies the public React chooser only where local or sandbox sign-in is permitted.</summary>
    [HttpGet("api/account/login-options")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public IActionResult LoginOptions([FromQuery] string? returnUrl)
    {
        var sandbox = _env.IsEnvironment("Sandbox");
        // UI visibility never grants access to local accounts outside these environments.
        if (!sandbox && !IsDevLoopback(HttpContext)) return NotFound();

        var tokens = _demoEnabled
            ? HttpContext.RequestServices.GetRequiredService<IAntiforgery>().GetAndStoreTokens(HttpContext)
            : null;
        return Ok(new LoginChooserOptions(
            NormalizeReturnUrl(returnUrl),
            User.Identity?.IsAuthenticated == true ? User.Identity.Name ?? "(unknown)" : null,
            sandbox ? [] :
            [
                new("pi", "Principal investigator", "esspang@ucdavis.edu"),
                new("pm", "Project manager", "kkolson@ucdavis.edu"),
                new("accrual", "Accrual viewer", "Local development account"),
            ],
            _demoEnabled
                ? DemoLogin.All.Select(login => new LoginChoice(login.Option, login.Name, login.Label)).ToArray()
                : [],
            tokens?.FormFieldName, tokens?.RequestToken));
    }

    [HttpPost("login")]
    [ValidateAntiForgeryToken]
    [ApiExplorerSettings(IgnoreApi = true)]
    public async Task<IActionResult> DemoSignIn([FromForm] string? returnUrl, [FromForm(Name = "as")] string? option)
    {
        // Docker bridge clients reach the chooser only in the explicitly isolated Sandbox environment.
        if (!_demoEnabled || (!_env.IsEnvironment("Sandbox") && !IsDevLoopback(HttpContext)))
            return NotFound();

        var demo = DemoLogin.All.FirstOrDefault(login => login.Option == option);
        if (demo is null) return BadRequest("Unknown demo login.");
        return await SignInAsUserAsync(demo.Email, demo.Kerberos, NormalizeReturnUrl(returnUrl), demo.UserId);
    }

    private bool IsDevLoopback(HttpContext ctx)
    {
        if (!_env.IsDevelopment())
        {
            return false;
        }

        var remoteIp = ctx.Connection.RemoteIpAddress;
        if (remoteIp is null)
        {
            return false;
        }

        // Prefer the first XFF IP only when the immediate connection is loopback. This avoids trusting spoofed headers
        // for non-local connections, while still supporting local proxies during dev.
        var effectiveIp = IPAddress.IsLoopback(remoteIp) ? ParseFirstForwardedFor(ctx) ?? remoteIp : remoteIp;

        return IPAddress.IsLoopback(effectiveIp);
    }

    private static IPAddress? ParseFirstForwardedFor(HttpContext ctx)
    {
        var xff = ctx.Request.Headers["X-Forwarded-For"].ToString();
        if (string.IsNullOrWhiteSpace(xff))
        {
            return null;
        }

        var first = xff.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .FirstOrDefault();

        return !string.IsNullOrWhiteSpace(first) && IPAddress.TryParse(first, out var parsed) ? parsed : null;
    }

    private static string NormalizeReturnUrl(string? returnUrl)
    {
        if (string.IsNullOrWhiteSpace(returnUrl))
        {
            return "/";
        }

        var trimmed = returnUrl.Trim();

        if (!trimmed.StartsWith('/'))
        {
            return "/";
        }

        if (trimmed.StartsWith("//", StringComparison.Ordinal) || trimmed.Contains('\\') || trimmed.Any(char.IsControl))
        {
            return "/";
        }

        return trimmed;
    }

    private RedirectResult RedirectToChooser(string safeReturnUrl, string? error)
    {
        var location = $"/local-login?returnUrl={Uri.EscapeDataString(safeReturnUrl)}";
        if (error is not null) location += $"&error={Uri.EscapeDataString(error)}";
        return Redirect(location);
    }

    private async Task<IActionResult> SignInAsUserAsync(
        string email,
        string kerberosFallback,
        string safeReturnUrl,
        Guid? demoUserId = null)
    {
        var normalizedEmail = email.Trim().ToLowerInvariant();
        var normalizedKerberos = kerberosFallback.Trim().ToLowerInvariant();

        var users = _dbContext.Users.AsNoTracking()
            .Include(u => u.Permissions).ThenInclude(p => p.Role);
        // Demo sign-in is bound to its stable seeded account, even if another user shares its email.
        var user = demoUserId.HasValue
            ? await users.SingleOrDefaultAsync(u => u.Id == demoUserId && u.IsActive)
            : await users.SingleOrDefaultAsync(u => u.Email != null && u.Email.ToLower() == normalizedEmail)
                ?? await users.SingleOrDefaultAsync(u => u.Kerberos.ToLower() == normalizedKerberos);

        if (user is null)
        {
            return RedirectToChooser(safeReturnUrl, error: $"User '{email}' not found in the local database.");
        }

        var roles = user.Permissions
            .Where(p => p.Role != null)
            .Select(p => p.Role!.Name)
            .Distinct(StringComparer.Ordinal)
            .ToList();

        var resolvedEmail = user.Email ?? email;

        var claims = new List<Claim>
        {
            new(ClaimConstants.ObjectId, user.Id.ToString()),
            new(ClaimTypes.Name, user.DisplayName ?? user.Kerberos),
            new(ClaimTypes.Email, resolvedEmail),
            new("preferred_username", resolvedEmail),
            new("kerberos", user.Kerberos),
        };

        foreach (var role in roles)
        {
            claims.Add(new Claim(ClaimTypes.Role, role));
        }

        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        var principal = new ClaimsPrincipal(identity);

        await HttpContext.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, principal);

        return Redirect(safeReturnUrl);
    }

}
