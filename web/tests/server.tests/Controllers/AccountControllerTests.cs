using System.Net;
using System.Security.Claims;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authentication.OpenIdConnect;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Identity.Web;
using Microsoft.Extensions.Options;
using server.Helpers;
using Server.Controllers;
using Server.Tests;
using server.core.Data;
using server.core.Domain;
using server.core.Services;

namespace server.tests.Controllers;

public sealed class AccountControllerTests
{
    [Fact]
    public async Task Login_renders_chooser_in_dev_loopback()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var controller = CreateController(ctx, remoteIp: IPAddress.Loopback);

        var result = await controller.Login(returnUrl: "/x", asOption: null);

        var content = result.Should().BeOfType<ContentResult>().Which;
        content.ContentType.Should().Be("text/html");
        var links = Regex.Matches(content.Content!, @"<a\b.*?</a>", RegexOptions.Singleline)
            .Select(match => XElement.Parse(match.Value, LoadOptions.PreserveWhitespace))
            .Select(link => ((string?)link.Attribute("href"), Regex.Replace(link.Value, @"\s+", " ").Trim()));
        links.Should().BeEquivalentTo(new[]
        {
            ("/login?as=pi&returnUrl=%2Fx", "Principal investigator esspang@ucdavis.edu"),
            ("/login?as=pm&returnUrl=%2Fx", "Project manager kkolson@ucdavis.edu"),
            ("/login?as=accrual&returnUrl=%2Fx", "Accrual viewer Local development account"),
            ("/login?as=self&returnUrl=%2Fx", "Sign in as yourself")
        });
        AssertDemoChoices(content.Content!);
    }

    [Fact]
    public async Task Login_pi_signs_in_with_cookie_and_redirects()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var (controller, auth, piUserId, _, _) = CreateControllerWithUsers(ctx, remoteIp: IPAddress.Loopback);

        var result = await controller.Login(returnUrl: "/x", asOption: "pi");

        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/x");

        auth.SignedInScheme.Should().Be(CookieAuthenticationDefaults.AuthenticationScheme);
        auth.SignedInPrincipal.Should().NotBeNull();
        auth.SignedInPrincipal!.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(piUserId.ToString());
        auth.SignedInPrincipal.FindFirst("kerberos")!.Value.Should().Be("esspang");
        auth.SignedInPrincipal.FindFirst("ucdPersonIAMID").Should().BeNull();
    }

    [Fact]
    public async Task Login_pm_signs_in_with_cookie_and_redirects()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var (controller, auth, _, pmUserId, _) = CreateControllerWithUsers(ctx, remoteIp: IPAddress.Loopback);

        var result = await controller.Login(returnUrl: "/x", asOption: "pm");

        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/x");

        auth.SignedInScheme.Should().Be(CookieAuthenticationDefaults.AuthenticationScheme);
        auth.SignedInPrincipal.Should().NotBeNull();
        auth.SignedInPrincipal!.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(pmUserId.ToString());
        auth.SignedInPrincipal.FindFirst("kerberos")!.Value.Should().Be("kkolson");
        auth.SignedInPrincipal.FindFirst("ucdPersonIAMID").Should().BeNull();
    }

    [Fact]
    public async Task Login_accrual_signs_in_with_seeded_dev_user()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var (controller, auth, _, _, accrualUserId) = CreateControllerWithUsers(ctx, remoteIp: IPAddress.Loopback);

        var result = await controller.Login(returnUrl: "/x", asOption: "accrual");

        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/x");

        auth.SignedInScheme.Should().Be(CookieAuthenticationDefaults.AuthenticationScheme);
        auth.SignedInPrincipal.Should().NotBeNull();
        auth.SignedInPrincipal!.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(accrualUserId.ToString());
        auth.SignedInPrincipal.FindFirst("kerberos")!.Value.Should().Be(DevelopmentSeedData.AccrualViewerKerberos);
        auth.SignedInPrincipal.FindFirst("ucdPersonIAMID").Should().BeNull();
        auth.SignedInPrincipal.FindAll(ClaimTypes.Role).Select(c => c.Value)
            .Should().ContainSingle()
            .Which.Should().Be(Role.Names.AccrualViewer);
    }

    [Fact]
    public async Task Login_self_challenges_oidc()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var controller = CreateController(ctx, remoteIp: IPAddress.Loopback);

        var result = await controller.Login(returnUrl: "/x", asOption: "self");

        var challenge = result.Should().BeOfType<ChallengeResult>().Which;
        challenge.AuthenticationSchemes.Should().Contain(OpenIdConnectDefaults.AuthenticationScheme);
    }

    [Fact]
    public async Task Login_non_loopback_disables_chooser_and_challenges_oidc()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var controller = CreateController(ctx, remoteIp: IPAddress.Parse("8.8.8.8"));

        var result = await controller.Login(returnUrl: "/x", asOption: null);

        var challenge = result.Should().BeOfType<ChallengeResult>().Which;
        challenge.AuthenticationSchemes.Should().Contain(OpenIdConnectDefaults.AuthenticationScheme);
    }

    [Fact]
    public async Task Sandbox_chooser_offers_only_demo_forms_to_bridge_clients()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var controller = CreateController(ctx, IPAddress.Parse("172.18.0.8"), "Sandbox");
        var result = await controller.Login("/projects", null);
        var html = result.Should().BeOfType<ContentResult>().Which.Content!;
        AssertDemoChoices(html);
        html.Should().NotContain("as=self").And.NotContain("as=pi").And.NotContain("as=pm").And.NotContain("as=accrual");
        (await controller.Login("/", "self")).Should().BeOfType<ContentResult>();
        (await controller.Login("/", "demo-pi")).Should().BeOfType<ContentResult>();
    }

    [Theory]
    [InlineData(false, false, "Server=localhost;Database=WalterDatamart")]
    [InlineData(true, true, "Server=localhost;Database=WalterDatamart")]
    [InlineData(true, false, "")]
    public async Task Development_hides_and_rejects_demo_when_the_portfolio_reader_cannot_serve_it(
        bool demo, bool graph, string datamartConnection)
    {
        using var db = TestDbContextFactory.CreateInMemory();
        var controller = CreateController(db, IPAddress.Loopback, demoDataEnabled: demo, useGraphQl: graph,
            datamartConnection: datamartConnection);
        var page = (ContentResult)await controller.Login("/", null);
        page.Content.Should().Contain("as=self").And.Contain("as=accrual").And.NotContain("<form");
        foreach (var option in new[] { "demo-pi", "demo-pm", "demo-viewer" })
            (await controller.DemoSignIn("/", option)).Should().BeOfType<NotFoundResult>();
    }

    [Fact]
    public async Task Sandbox_cookie_uses_persisted_owner_and_current_permissions()
    {
        using var db = TestDbContextFactory.CreateInMemory();
        var demo = DemoLogin.Viewer;
        db.Users.Add(new User
        {
            Id = demo.UserId, Kerberos = demo.Kerberos, Email = demo.Email, IamId = demo.IamId,
            EmployeeId = demo.EmployeeId, DisplayName = demo.Name,
            Permissions = [new Permission { Role = new Role { Name = Role.Names.AccrualViewer } }]
        });
        await db.SaveChangesAsync();

        var controller = CreateController(db, IPAddress.Parse("172.18.0.8"), "Sandbox");
        var result = await controller.DemoSignIn("/reports", demo.Option);
        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/reports");
        var auth = (FakeAuthenticationService)controller.HttpContext.RequestServices.GetRequiredService<IAuthenticationService>();
        var principal = auth.SignedInPrincipal!;
        principal.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(demo.UserId.ToString());
        principal.FindAll(ClaimTypes.Role).Select(c => c.Value).Should().BeEquivalentTo([Role.Names.AccrualViewer]);
    }

    [Theory]
    [InlineData("Production", "127.0.0.1")]
    [InlineData("Test", "127.0.0.1")]
    [InlineData("Development", "172.18.0.8")]
    public async Task Demo_sign_in_requires_sandbox_or_loopback_development(string environment, string remote)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var controller = CreateController(ctx, IPAddress.Parse(remote), environment);
        (await controller.DemoSignIn("/", "demo-pi")).Should().BeOfType<NotFoundResult>();
    }

    private static void AssertDemoChoices(string html)
    {
        html.Should().Contain("<h2 id=\"demo-heading\">Demo accounts</h2>");
        var form = XElement.Parse(Regex.Matches(html, @"<form\b.*?</form>", RegexOptions.Singleline).Single().Value,
            LoadOptions.PreserveWhitespace);
        ((string?)form.Attribute("method")).Should().Be("post");
        ((string?)form.Attribute("action")).Should().Be("/login");
        form.Descendants("input").Should().Contain(input => (string?)input.Attribute("name") == "__RequestVerificationToken");
        var choices = form.Descendants("button")
            .Where(button => (string?)button.Attribute("type") == "submit" && (string?)button.Attribute("name") == "as"
                && button.Attribute("disabled") is null)
            .Select(button => ((string?)button.Attribute("value"), Regex.Replace(button.Value, @"\s+", " ").Trim()));
        choices.Should().BeEquivalentTo(new[]
        {
            ("demo-pi", "Professor Ada Example Principal investigator"),
            ("demo-pm", "Pat Demo Project manager"),
            ("demo-viewer", "Taylor Sample Report viewer")
        });
    }

    private static AccountController CreateController(AppDbContext ctx, IPAddress remoteIp, string environment = "Development",
        bool demoDataEnabled = true, bool useGraphQl = false, string datamartConnection = "Server=localhost;Database=WalterDatamart")
    {
        var auth = new FakeAuthenticationService();

        var services = new ServiceCollection();
        services.AddLogging();
        services.AddAntiforgery();
        services.AddSingleton<IAuthenticationService>(auth);
        var sp = services.BuildServiceProvider();

        var httpContext = new DefaultHttpContext { RequestServices = sp };
        httpContext.Connection.RemoteIpAddress = remoteIp;

        return new AccountController(new FakeWebHostEnvironment { EnvironmentName = environment }, ctx,
            Options.Create(new FeatureFlagOptions { DemoDataEnabled = demoDataEnabled, UseGraphQLAPI = useGraphQl }),
            Options.Create(new DatamartOptions { ConnectionString = datamartConnection }))
        {
            ControllerContext = new ControllerContext { HttpContext = httpContext },
        };
    }

    private static (AccountController Controller, FakeAuthenticationService Auth, Guid PiUserId, Guid PmUserId, Guid AccrualUserId)
        CreateControllerWithUsers(AppDbContext ctx, IPAddress remoteIp)
    {
        var testRole = new Role { Name = "TestRole" };
        var accrualViewerRole = new Role { Name = Role.Names.AccrualViewer };

        var pi = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "esspang",
            IamId = "IAM-PI",
            EmployeeId = "E-PI",
            DisplayName = "Erin Spang",
            Email = "esspang@ucdavis.edu",
        };

        var pm = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "kkolson",
            IamId = "IAM-PM",
            EmployeeId = "E-PM",
            DisplayName = "K Kolson",
            Email = "kkolson@ucdavis.edu",
        };

        var accrual = new User
        {
            Id = DevelopmentSeedData.AccrualViewerUserId,
            Kerberos = DevelopmentSeedData.AccrualViewerKerberos,
            IamId = DevelopmentSeedData.AccrualViewerIamId,
            EmployeeId = DevelopmentSeedData.AccrualViewerEmployeeId,
            DisplayName = DevelopmentSeedData.AccrualViewerDisplayName,
            Email = DevelopmentSeedData.AccrualViewerEmail,
        };

        ctx.Roles.Add(testRole);
        ctx.Roles.Add(accrualViewerRole);
        ctx.Users.Add(pi);
        ctx.Users.Add(pm);
        ctx.Users.Add(accrual);
        ctx.SaveChanges();

        ctx.Permissions.Add(new Permission { UserId = pi.Id, RoleId = testRole.Id });
        ctx.Permissions.Add(new Permission { UserId = pm.Id, RoleId = testRole.Id });
        ctx.Permissions.Add(new Permission { UserId = accrual.Id, RoleId = accrualViewerRole.Id });
        ctx.SaveChanges();

        var controller = CreateController(ctx, remoteIp);
        var auth = (FakeAuthenticationService)controller.HttpContext.RequestServices.GetRequiredService<IAuthenticationService>();

        return (controller, auth, pi.Id, pm.Id, accrual.Id);
    }

    private sealed class FakeWebHostEnvironment : IWebHostEnvironment
    {
        public string ApplicationName { get; set; } = "server.tests";
        public IFileProvider WebRootFileProvider { get; set; } = null!;
        public string WebRootPath { get; set; } = "";
        public string EnvironmentName { get; set; } = "Development";
        public string ContentRootPath { get; set; } = "";
        public IFileProvider ContentRootFileProvider { get; set; } = null!;
    }

    private sealed class FakeAuthenticationService : IAuthenticationService
    {
        public string? SignedInScheme { get; private set; }
        public ClaimsPrincipal? SignedInPrincipal { get; private set; }

        public Task<AuthenticateResult> AuthenticateAsync(HttpContext context, string? scheme)
        {
            throw new NotImplementedException();
        }

        public Task ChallengeAsync(HttpContext context, string? scheme, AuthenticationProperties? properties)
        {
            throw new NotImplementedException();
        }

        public Task ForbidAsync(HttpContext context, string? scheme, AuthenticationProperties? properties)
        {
            throw new NotImplementedException();
        }

        public Task SignInAsync(
            HttpContext context,
            string? scheme,
            ClaimsPrincipal principal,
            AuthenticationProperties? properties)
        {
            SignedInScheme = scheme;
            SignedInPrincipal = principal;
            return Task.CompletedTask;
        }

        public Task SignOutAsync(HttpContext context, string? scheme, AuthenticationProperties? properties)
        {
            throw new NotImplementedException();
        }
    }
}
