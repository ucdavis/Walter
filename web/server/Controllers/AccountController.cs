using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Encodings.Web;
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
    private static readonly HtmlEncoder HtmlEncoder = HtmlEncoder.Default;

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
            return RenderChooserHtml(safeReturnUrl, error: null);
        }

        // Sandbox has no Entra provider and may sign in only as the seeded fictional users.
        if (sandbox)
        {
            return RenderChooserHtml(safeReturnUrl, error: "Select a demo login.");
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

        return RenderChooserHtml(
            safeReturnUrl,
            error: $"Unknown login option '{asOption}'.");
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

    private ContentResult RenderChooserHtml(string safeReturnUrl, string? error)
    {
        var encodedReturnUrlParam = Uri.EscapeDataString(safeReturnUrl);
        var piHref = $"/login?as=pi&returnUrl={encodedReturnUrlParam}";
        var pmHref = $"/login?as=pm&returnUrl={encodedReturnUrlParam}";
        var accrualHref = $"/login?as=accrual&returnUrl={encodedReturnUrlParam}";
        var selfHref = $"/login?as=self&returnUrl={encodedReturnUrlParam}";

        var isAuthenticated = User.Identity?.IsAuthenticated == true;
        const string arrow = """
            <svg class="choice-arrow" aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path stroke-linecap="round" stroke-linejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" /></svg>
            """;

        var sb = new StringBuilder();
        sb.AppendLine("<!doctype html>");
        sb.AppendLine("<html lang=\"en\">");
        sb.AppendLine("<head>");
        sb.AppendLine("<meta charset=\"utf-8\" />");
        sb.AppendLine("<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />");
        sb.AppendLine("<title>Local login | Walter</title>");
        sb.AppendLine("""
            <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
            <style>
              @font-face {
                font-family: "Proxima Nova";
                src: url("https://ucdcdn.blob.core.windows.net/public/media/fonts/proximanova/proximanova-regular.woff2") format("woff2");
                font-weight: 400;
                font-style: normal;
                font-display: fallback;
              }
              @font-face {
                font-family: "Proxima Nova";
                src: url("https://ucdcdn.blob.core.windows.net/public/media/fonts/proximanova/proximanova-semibold.woff2") format("woff2");
                font-weight: 600;
                font-style: normal;
                font-display: fallback;
              }
              :root { color-scheme: light; --primary: #2459a6; --content: #313131; --muted: #6f6f6f; --surface: #fafafa; --border: #dfdfdf; --error: #a51d2d; }
              * { box-sizing: border-box; }
              body { margin: 0; background: #fff; color: var(--content); font: 1rem/1.5 "Proxima Nova", ui-sans-serif, system-ui, sans-serif; }
              main { width: min(100% - 2rem, 64rem); margin: 3rem auto; }
              .brand-header { background: var(--surface); border-bottom: 1px solid var(--border); }
              .brand-content { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1.5rem; width: min(100% - 2rem, 64rem); margin: 0 auto; padding-block: 1.25rem; }
              .brand { display: flex; align-items: center; gap: .75rem; min-width: 0; }
              .brand-logo { display: block; flex-shrink: 0; width: 3.5rem; height: 3.5rem; }
              .brand-name { color: #1f1f1f; font-size: 1.75rem; font-weight: 400; line-height: 1.2; }
              .brand-description { margin-top: .25rem; color: var(--muted); font-size: .875rem; }
              .campus-logo { display: block; width: 7.25rem; height: auto; }
              .page-intro { margin-bottom: 1.5rem; }
              h1 { margin: 0 0 .5rem; font-size: 2rem; line-height: 1.2; font-weight: 600; }
              h2 { margin: 0 0 .25rem; font-size: 1.125rem; font-weight: 600; }
              p { margin: 0; }
              .muted { color: var(--muted); }
              .account-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr)); align-items: start; gap: 2rem; margin-top: 1.5rem; }
              .account-group { min-width: 0; }
              .choices { margin: .75rem 0 0; padding: .25rem .75rem; list-style: none; background: var(--surface); border: 1px solid var(--border); border-radius: .375rem; }
              .choices li + li { border-top: 1px solid var(--border); }
              .choice { display: flex; align-items: center; justify-content: space-between; gap: 1rem; width: 100%; min-height: 4.5rem; margin: .25rem 0; padding: .75rem; border: 0; border-radius: .25rem; background: transparent; color: inherit; font: inherit; text-align: start; text-decoration: none; cursor: pointer; }
              .choice:hover { background: #e9e9e9; }
              .choice:hover .choice-title { text-decoration: underline; text-underline-offset: .2em; }
              .choice:hover .choice-detail { color: var(--content); }
              .choice-title, .choice-detail { display: block; overflow-wrap: anywhere; }
              .choice-title { font-weight: 600; }
              .choice-detail { margin-top: .125rem; color: var(--muted); font-size: .875rem; }
              .choice-arrow { flex-shrink: 0; color: var(--primary); }
              .button { display: inline-flex; align-items: center; justify-content: center; gap: .75rem; min-height: 2.75rem; padding: .5rem 1rem; border: 1px solid var(--border); border-radius: .25rem; background: var(--surface); color: var(--content); font-weight: 600; text-align: center; text-decoration: none; }
              .button:hover { background: #e9e9e9; }
              .button-primary { border-color: var(--primary); background: var(--primary); color: #fff; }
              .button-primary:hover { background: #1d4785; }
              .self-login { margin-top: 1rem; }
              .self-login .button { width: 100%; }
              .self-login p { margin-top: .5rem; font-size: .875rem; text-align: center; }
              .signed-in { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem; margin: 1.5rem 0; padding: 1rem 1.25rem; border: 1px solid var(--border); border-radius: .375rem; background: var(--surface); }
              .signed-in p { min-width: 0; overflow-wrap: anywhere; }
              .signed-in strong { display: block; font-weight: 600; }
              .error { margin-bottom: 1.5rem; padding: 1rem; border-inline-start: 6px solid var(--error); border-radius: .25rem; background: #f8e8ea; }
              a:focus-visible, button:focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }
              @media (max-width: 480px) { main { margin-block: 1.5rem; } .choices { padding-inline: .25rem; } }
            </style>
            </head>
            <body>
            <header class="brand-header">
            <div class="brand-content">
            <div class="brand">
            <img class="brand-logo" src="/walter.svg" alt="" width="56" height="56" />
            <div><p class="brand-name">Walter</p>
            <p class="brand-description">Warehouse Analytics &amp; Ledger Tools</p></div>
            </div>
            <img class="campus-logo" src="/ucdavis.svg" alt="UC Davis" width="328" height="55" />
            </div>
            </header>
            <main>
            <div class="page-intro">
            <h1>Local login</h1>
            <p class="muted">Choose an account to use in Walter.</p>
            </div>
            """);

        if (!string.IsNullOrWhiteSpace(error))
        {
            sb.Append("<p class=\"error\" role=\"alert\">");
            sb.Append(HtmlEncoder.Encode(error));
            sb.AppendLine("</p>");
        }

        if (isAuthenticated)
        {
            sb.Append("<div class=\"signed-in\"><p><span class=\"muted\">Currently signed in as</span><strong>");
            sb.Append(HtmlEncoder.Encode(User.Identity?.Name ?? "(unknown)"));
            sb.AppendLine("</strong></p>");
            sb.Append("<a class=\"button button-primary\" href=\"");
            sb.Append(HtmlEncoder.Encode(safeReturnUrl));
            sb.AppendLine("\">Continue</a></div>");
        }

        sb.AppendLine("<div class=\"account-groups\">");
        if (!_env.IsEnvironment("Sandbox"))
        {
            sb.AppendLine("<section class=\"account-group\" aria-labelledby=\"development-heading\">");
            sb.AppendLine("<h2 id=\"development-heading\">Development accounts</h2>");
            sb.AppendLine("<p class=\"muted\">Use an account from your local database.</p><ul class=\"choices\">");
            foreach (var (title, detail, href) in new[]
            {
                ("Principal investigator", "esspang@ucdavis.edu", piHref),
                ("Project manager", "kkolson@ucdavis.edu", pmHref),
                ("Accrual viewer", "Local development account", accrualHref)
            })
            {
                sb.AppendLine($"""
                    <li><a class="choice" href="{HtmlEncoder.Encode(href)}">
                    <span><span class="choice-title">{HtmlEncoder.Encode(title)}</span>
                    <span class="choice-detail">{HtmlEncoder.Encode(detail)}</span></span>
                    {arrow}</a></li>
                    """);
            }
            sb.AppendLine("</ul><div class=\"self-login\">");
            sb.AppendLine($"<a class=\"button\" href=\"{HtmlEncoder.Encode(selfHref)}\">Sign in as yourself</a>");
            sb.AppendLine("<p class=\"muted\">Use your UC Davis account through Entra.</p></div></section>");
        }

        if (_demoEnabled)
        {
            var tokens = HttpContext.RequestServices.GetRequiredService<IAntiforgery>().GetAndStoreTokens(HttpContext);
            sb.AppendLine("<section class=\"account-group\" aria-labelledby=\"demo-heading\">");
            sb.AppendLine("<h2 id=\"demo-heading\">Demo accounts</h2>");
            sb.AppendLine("<p class=\"muted\">Explore sample data with a fictional account.</p><form method=\"post\" action=\"/login\">");
            sb.AppendLine($"<input type=\"hidden\" name=\"{tokens.FormFieldName}\" value=\"{HtmlEncoder.Encode(tokens.RequestToken!)}\" />");
            sb.AppendLine($"<input type=\"hidden\" name=\"returnUrl\" value=\"{HtmlEncoder.Encode(safeReturnUrl)}\" /><ul class=\"choices\">");
            foreach (var login in DemoLogin.All)
            {
                sb.AppendLine($"""
                    <li><button class="choice" type="submit" name="as" value="{HtmlEncoder.Encode(login.Option)}">
                    <span><span class="choice-title">{HtmlEncoder.Encode(login.Name)}</span>
                    <span class="choice-detail">{HtmlEncoder.Encode(login.Label)}</span></span>
                    {arrow}</button></li>
                    """);
            }
            sb.AppendLine("</ul></form></section>");
        }
        sb.AppendLine("</div></main></body>");
        sb.AppendLine("</html>");

        return Content(sb.ToString(), "text/html");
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
            return RenderChooserHtml(safeReturnUrl, error: $"User '{email}' not found in the local database.");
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
