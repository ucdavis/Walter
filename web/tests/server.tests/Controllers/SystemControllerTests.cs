using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Configuration;
using Microsoft.FeatureManagement;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Identity.Web;
using Server.Controllers;
using Server.Services;
using Server.Tests;
using server.Helpers;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.core.Services;
using server.Services;
using server.tests.Fakes;

namespace server.tests.Controllers;

public class SystemControllerTests
{
    [Fact]
    public void GetRumConfig_returns_public_config_with_defaults()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var rumOptions = new RumOptions
        {
            Enabled = true,
            ServerUrl = "https://elastic.example",
        };

        var (controller, _) = CreateController(ctx, rumOptions, Environments.Development);
        controller.ControllerContext.HttpContext.Request.Scheme = "https";
        controller.ControllerContext.HttpContext.Request.Host = new HostString("walter.local");

        var result = controller.GetRumConfig();

        result.Result.Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeEquivalentTo(new
            {
                Enabled = true,
                Environment = Environments.Development,
                ServerUrl = "https://elastic.example",
                ServiceName = "walter-web",
                ServiceVersion = AppVersionHelper.ResolveServiceVersion(),
                TransactionSampleRate = 1d,
            });
    }

    [Fact]
    public void GetRumConfig_clamps_and_parses_sample_rate_and_uses_configured_origins()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var rumOptions = new RumOptions
        {
            Enabled = true,
            Environment = "staging",
            ServerUrl = "https://elastic.example",
            ServiceName = "walter-rum",
            ServiceVersion = "9.9.9",
            TransactionSampleRate = "1.5",
        };

        var (controller, _) = CreateController(ctx, rumOptions, Environments.Production);
        controller.ControllerContext.HttpContext.Request.Scheme = "https";
        controller.ControllerContext.HttpContext.Request.Host = new HostString("walter.example");

        var result = controller.GetRumConfig();

        result.Result.Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeEquivalentTo(new
            {
                Enabled = true,
                Environment = "staging",
                ServerUrl = "https://elastic.example",
                ServiceName = "walter-rum",
                ServiceVersion = "9.9.9",
                TransactionSampleRate = 1d,
            });
    }

    [Fact]
    public void GetRumConfig_disables_payload_when_server_url_is_missing_and_falls_back_for_invalid_sample_rate()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var rumOptions = new RumOptions
        {
            Enabled = true,
            TransactionSampleRate = "not-a-number",
        };

        var (controller, _) = CreateController(ctx, rumOptions, Environments.Production);
        controller.ControllerContext.HttpContext.Request.Scheme = "https";
        controller.ControllerContext.HttpContext.Request.Host = new HostString("walter.example");

        var result = controller.GetRumConfig();

        result.Result.Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeEquivalentTo(new
            {
                Enabled = false,
                Environment = Environments.Production,
                ServerUrl = string.Empty,
                ServiceName = "walter-web",
                ServiceVersion = AppVersionHelper.ResolveServiceVersion(),
                TransactionSampleRate = 0.2d,
            });
    }

    [Fact]
    public void GetRumConfig_falls_back_when_sample_rate_is_nan()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var rumOptions = new RumOptions
        {
            Enabled = true,
            ServerUrl = "https://elastic.example",
            TransactionSampleRate = "NaN",
        };

        var (controller, _) = CreateController(ctx, rumOptions, Environments.Production);
        controller.ControllerContext.HttpContext.Request.Scheme = "https";
        controller.ControllerContext.HttpContext.Request.Host = new HostString("walter.example");

        var result = controller.GetRumConfig();

        result.Result.Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeEquivalentTo(new
            {
                Enabled = true,
                Environment = Environments.Production,
                ServerUrl = "https://elastic.example",
                ServiceName = "walter-web",
                ServiceVersion = AppVersionHelper.ResolveServiceVersion(),
                TransactionSampleRate = 0.2d,
            });
    }

    [Theory]
    [InlineData(true, true, true, false, false, true, false)]
    [InlineData(true, false, false, true, true, false, true)]
    [InlineData(false, true, false, true, false, true, true)]
    [InlineData(false, false, true, false, true, false, false)]
    public async Task GetFeatures_reflects_the_configured_flags(
        bool burndownEnabled,
        bool expenditureProgressEnabled,
        bool projectCostsEnabled,
        bool projectWorkbookEnabled,
        bool projectionsEnabled,
        bool nicknamesEnabled,
        bool staffingListEnabled)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var (controller, _) = CreateController(
            ctx,
            featureFlags: new FeatureFlagOptions
            {
                BurndownEnabled = burndownEnabled,
                ExpenditureProgressEnabled = expenditureProgressEnabled,
                ProjectCostsEnabled = projectCostsEnabled,
                ProjectWorkbookEnabled = projectWorkbookEnabled,
                ProjectionsEnabled = projectionsEnabled,
                NicknamesEnabled = nicknamesEnabled,
                StaffingListEnabled = staffingListEnabled,
            });

        var result = await controller.GetFeatures();

        result.Result.Should().BeOfType<OkObjectResult>()
            .Which.Value.Should().BeEquivalentTo(new ClientFeatures(
                burndownEnabled,
                expenditureProgressEnabled,
                projectCostsEnabled,
                projectWorkbookEnabled,
                projectionsEnabled,
                nicknamesEnabled,
                staffingListEnabled));
    }

    [Fact]
    public async Task Emulate_accepts_guid_identifier()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var user = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "jdoe",
            IamId = "123456789",
            EmployeeId = "E12345",
            DisplayName = "John Doe",
            Email = "jdoe@example.com",
        };

        var role = new Role { Name = "TestRole" };

        ctx.Users.Add(user);
        ctx.Roles.Add(role);
        await ctx.SaveChangesAsync();

        ctx.Permissions.Add(new Permission { UserId = user.Id, RoleId = role.Id });
        await ctx.SaveChangesAsync();

        var (controller, auth) = CreateController(ctx);

        var result = await controller.Emulate(user.Id.ToString());

        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/");
        auth.SignedInScheme.Should().Be(CookieAuthenticationDefaults.AuthenticationScheme);

        auth.SignedInPrincipal.Should().NotBeNull();
        auth.SignedInPrincipal!.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(user.Id.ToString());
        auth.SignedInPrincipal.FindFirst(ClaimTypes.Name)!.Value.Should().Be(user.DisplayName);
        auth.SignedInPrincipal.FindFirst(ClaimTypes.Email)!.Value.Should().Be(user.Email);
        auth.SignedInPrincipal.FindFirst("kerberos")!.Value.Should().Be(user.Kerberos);
        auth.SignedInPrincipal.FindAll(ClaimTypes.Role).Select(c => c.Value).Should().Contain(role.Name);
    }

    [Fact]
    public async Task Emulate_accepts_employeeId_identifier()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var user = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "jdoe",
            IamId = "123456789",
            EmployeeId = "E12345",
            DisplayName = "John Doe",
            Email = "jdoe@example.com",
        };

        var role = new Role { Name = "TestRole" };

        ctx.Users.Add(user);
        ctx.Roles.Add(role);
        await ctx.SaveChangesAsync();

        ctx.Permissions.Add(new Permission { UserId = user.Id, RoleId = role.Id });
        await ctx.SaveChangesAsync();

        var (controller, auth) = CreateController(ctx);

        var result = await controller.Emulate(user.EmployeeId);

        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/");
        auth.SignedInScheme.Should().Be(CookieAuthenticationDefaults.AuthenticationScheme);

        auth.SignedInPrincipal.Should().NotBeNull();
        auth.SignedInPrincipal!.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(user.Id.ToString());
    }

    [Fact]
    public async Task Emulate_returns_not_found_when_missing_guid_user_cannot_be_provisioned()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var targetUserId = Guid.NewGuid();
        var graphService = new FakeGraphService();
        var profileOrchestrator = new FakeUserProfileOrchestrator(ctx);
        var (controller, _) = CreateController(
            ctx,
            graphService: graphService,
            profileOrchestrator: profileOrchestrator);

        var result = await controller.Emulate(targetUserId.ToString());

        result.Should().BeOfType<NotFoundObjectResult>();
        graphService.GetByIdCallCount.Should().Be(1);
        profileOrchestrator.CallCount.Should().Be(0);
    }

    [Fact]
    public async Task Emulate_provisions_missing_guid_user()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var targetUserId = Guid.NewGuid();
        var graphService = new FakeGraphService(
            new GraphUserProfile(targetUserId.ToString(), "Never Logged In", "new@example.com", "IAM-NEW"));
        var profileOrchestrator = new FakeUserProfileOrchestrator(ctx);
        var (controller, auth) = CreateController(
            ctx,
            graphService: graphService,
            profileOrchestrator: profileOrchestrator);

        var result = await controller.Emulate(targetUserId.ToString());

        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/");
        graphService.GetByIdCallCount.Should().Be(1);
        profileOrchestrator.CallCount.Should().Be(1);
        profileOrchestrator.Principal!.FindFirst(server.Helpers.ClaimsPrincipalExtensions.IamIdClaimType)!
            .Value.Should().Be("IAM-NEW");
        auth.SignedInPrincipal!.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(targetUserId.ToString());
        (await ctx.Users.SingleAsync()).Id.Should().Be(targetUserId);
    }

    [Fact]
    public async Task Emulate_provisions_missing_employee_id_user()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var targetUserId = Guid.NewGuid();
        var person = new SearchablePersonRecord
        {
            IamId = "IAM-EMP",
            EmployeeId = "E54321",
            Name = "Employee Target",
            Email = "employee@example.com",
        };
        var datamartService = new FakeDatamartService(person);
        var graphService = new FakeGraphService(
            new GraphUserProfile(targetUserId.ToString(), person.Name, person.Email, IamId: null));
        var profileOrchestrator = new FakeUserProfileOrchestrator(ctx, employeeId: person.EmployeeId);
        var (controller, auth) = CreateController(
            ctx,
            graphService: graphService,
            datamartService: datamartService,
            profileOrchestrator: profileOrchestrator);

        var result = await controller.Emulate(person.EmployeeId);

        result.Should().BeOfType<RedirectResult>().Which.Url.Should().Be("/");
        datamartService.GetByEmployeeIdCallCount.Should().Be(1);
        graphService.FindByEmailCallCount.Should().Be(1);
        profileOrchestrator.Principal!.FindFirst(server.Helpers.ClaimsPrincipalExtensions.IamIdClaimType)!
            .Value.Should().Be(person.IamId);
        auth.SignedInPrincipal!.FindFirst(ClaimConstants.ObjectId)!.Value.Should().Be(targetUserId.ToString());
    }

    [Theory]
    [InlineData(true, true)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(false, false)]
    public async Task Emulate_provisions_pm_role_using_configured_source(bool legacy, bool isPm)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        ctx.Roles.Add(new Role { Name = Role.Names.ProjectManager });
        await ctx.SaveChangesAsync();
        var id = Guid.NewGuid();
        IReadOnlyList<FakeFinancialProject> projects = isPm
            ? [new("P1", [], [new(PpmRole.ProjectManager, "Manager", "E-PM", null)])]
            : [];
        var service = new PpmPortfolioService(
            legacy ? new FakeFinancialApiService([], null, projects) : new UnusedFinancialApiService(),
            legacy ? new FakePpmPortfolioReader { Error = new Exception("Imported reader must not be used") } : new FakePpmPortfolioReader(projects),
            Options.Create(new FeatureFlagOptions { UseGraphQLAPI = legacy }));
        var orchestrator = new UserProfileOrchestrator(new UnusedAttributeService(), new EmulationIdentityService(),
            new UserService(NullLogger<UserService>.Instance, ctx), service, NullLogger<UserProfileOrchestrator>.Instance);
        var (controller, auth) = CreateController(ctx,
            graphService: new FakeGraphService(new GraphUserProfile(id.ToString(), "Manager", "pm@example.com", "IAM-PM")),
            profileOrchestrator: orchestrator);

        (await controller.Emulate(id.ToString())).Should().BeOfType<RedirectResult>();
        auth.SignedInPrincipal!.IsInRole(Role.Names.ProjectManager).Should().Be(isPm);
        (await ctx.Permissions.CountAsync()).Should().Be(isPm ? 1 : 0);
        (await ctx.Users.SingleAsync()).EmployeeId.Should().Be("E-PM");
    }

    private sealed class UnusedFinancialApiService : IFinancialApiService
    {
        public AggieEnterpriseApi.IAggieEnterpriseClient GetClient()
            => throw new InvalidOperationException("GraphQL must not be used.");
    }

    private sealed class UnusedAttributeService : IEntraUserAttributeService
    {
        public Task<EntraUserAttributes?> GetAttributesAsync(string userId, ClaimsPrincipal principal, CancellationToken cancellationToken = default)
            => throw new InvalidOperationException("Emulation provides the target IAM claim.");
    }

    private sealed class EmulationIdentityService : IIdentityService
    {
        public Task<IamIdentity?> GetByIamId(string iamId)
            => Task.FromResult<IamIdentity?>(new IamIdentity(iamId, "E-PM", "Manager"));
        public Task<string?> GetKerberosByIamId(string iamId) => Task.FromResult<string?>("manager");
    }

    private static (SystemController Controller, FakeAuthenticationService Auth) CreateController(
        AppDbContext ctx,
        RumOptions? rumOptions = null,
        string environmentName = "Development",
        FeatureFlagOptions? featureFlags = null,
        IGraphService? graphService = null,
        IDatamartService? datamartService = null,
        IUserProfileOrchestrator? profileOrchestrator = null)
    {
        var auth = new FakeAuthenticationService();

        var services = new ServiceCollection();
        services.AddSingleton<IAuthenticationService>(auth);
        var configuredFlags = featureFlags ?? new FeatureFlagOptions();
        var configuration = new ConfigurationManager();
        configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["FeatureFlags:BurndownEnabled"] = configuredFlags.BurndownEnabled.ToString(),
            ["FeatureFlags:ExpenditureProgressEnabled"] = configuredFlags.ExpenditureProgressEnabled.ToString(),
            ["FeatureFlags:ProjectCostsEnabled"] = configuredFlags.ProjectCostsEnabled.ToString(),
            ["FeatureFlags:ProjectWorkbookEnabled"] = configuredFlags.ProjectWorkbookEnabled.ToString(),
            ["FeatureFlags:ProjectionsEnabled"] = configuredFlags.ProjectionsEnabled.ToString(),
            ["FeatureFlags:NicknamesEnabled"] = configuredFlags.NicknamesEnabled.ToString(),
            ["FeatureFlags:StaffingListEnabled"] = configuredFlags.StaffingListEnabled.ToString(),
        });
        var userService = new UserService(NullLogger<UserService>.Instance, ctx);
        services.AddSingleton<IUserService>(userService);
        services.AddLogging();
        services.AddWalterFeatureManagement(configuration, environmentName);
        var sp = services.BuildServiceProvider();

        var httpContext = new DefaultHttpContext { RequestServices = sp };

        var controller = new SystemController(
            userService,
            graphService ?? new FakeGraphService(),
            datamartService ?? new FakeDatamartService(),
            profileOrchestrator ?? new FakeUserProfileOrchestrator(ctx),
            Options.Create(rumOptions ?? new RumOptions()),
            sp.GetRequiredService<IFeatureManager>(),
            sp.GetRequiredService<IFeatureDefinitionProvider>(),
            new FakeHostEnvironment { EnvironmentName = environmentName },
            NullLogger<SystemController>.Instance)
        {
            ControllerContext = new ControllerContext { HttpContext = httpContext },
        };

        return (controller, auth);
    }

    private sealed class FakeGraphService : IGraphService
    {
        private readonly GraphUserProfile? _profile;

        public FakeGraphService(GraphUserProfile? profile = null)
        {
            _profile = profile;
        }

        public int GetByIdCallCount { get; private set; }
        public int FindByEmailCallCount { get; private set; }

        public Task<GraphUserPhoto?> GetMePhotoAsync(
            ClaimsPrincipal principal,
            CancellationToken cancellationToken = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<GraphUserSearchResult>> SearchUsersAsync(
            ClaimsPrincipal principal,
            string query,
            CancellationToken cancellationToken = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<GraphUserProfile>> FindEligibleUsersByIamIdAsync(
            ClaimsPrincipal principal, string iamId, Guid? linkedObjectId = null, CancellationToken cancellationToken = default)
            => throw new NotImplementedException();

        public Task<GraphUserProfile?> FindUserByEmailAsync(
            ClaimsPrincipal principal,
            string email,
            CancellationToken cancellationToken = default)
        {
            FindByEmailCallCount++;
            return Task.FromResult(
                string.Equals(_profile?.Email, email, StringComparison.OrdinalIgnoreCase) ? _profile : null);
        }

        public Task<GraphUserProfile?> GetUserProfileAsync(
            ClaimsPrincipal principal,
            string userObjectId,
            CancellationToken cancellationToken = default)
        {
            GetByIdCallCount++;
            return Task.FromResult(
                string.Equals(_profile?.Id, userObjectId, StringComparison.OrdinalIgnoreCase) ? _profile : null);
        }
    }

    private sealed class FakeDatamartService : IDatamartService
    {
        private readonly SearchablePersonRecord? _person;

        public FakeDatamartService(SearchablePersonRecord? person = null)
        {
            _person = person;
        }

        public int GetByEmployeeIdCallCount { get; private set; }

        public Task<IReadOnlyList<ProjectSearchRecord>> SearchProjectsAsync(
            string fuzzyQuery, string exactProjectNumber, CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<SearchablePersonRecord>> SearchPeopleAsync(
            string query,
            int limit,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<SearchablePersonRecord?> GetSearchablePersonByIamIdAsync(
            string iamId,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<SearchablePersonRecord?> GetSearchablePersonByEmployeeIdAsync(
            string employeeId,
            CancellationToken ct = default)
        {
            GetByEmployeeIdCallCount++;
            return Task.FromResult(
                string.Equals(_person?.EmployeeId, employeeId, StringComparison.OrdinalIgnoreCase) ? _person : null);
        }

        public Task<IReadOnlyList<SearchablePersonRecord>> GetSearchablePeopleByEmployeeIdsAsync(
            IEnumerable<string> employeeIds,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<SearchablePersonRecord?> GetSearchablePersonByEmailAsync(
            string email,
            CancellationToken ct = default)
        {
            return Task.FromResult(
                string.Equals(_person?.Email, email, StringComparison.OrdinalIgnoreCase) ? _person : null);
        }

        public Task<IReadOnlyList<EmployeeAccrualBalanceRecord>> GetEmployeeAccrualBalancesAsync(
            DateTime startDate,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<FacultyPortfolioRecord>> GetFacultyPortfolioAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<PositionBudgetRecord>> GetPositionBudgetsAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<GLPPMReconciliationRecord>> GetGLPPMReconciliationAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<GLTransactionRecord>> GetGLTransactionListingsAsync(
            IEnumerable<string> projectNumbers,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<ProjectProjectionResult> GetProjectProjectionAsync(
            string projectNumber,
            int historyMonths,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<ProjectCostRecord>> GetProjectCostsAsync(
            string projectNumber,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<DepartmentBalanceRow>> GetGlBalanceSummaryAsync(
            DepartmentBalancesQuery query,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<DepartmentBalanceOption>> GetGlBalanceFilterOptionsAsync(
            DepartmentBalancesOptionsQuery query,
            string? applicationUser = null,
            string? emulatingUser = null,
            CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<PositionBudgetRecord>> GetStaffingListAsync(StaffingListQuery query, string? applicationUser = null, string? emulatingUser = null, CancellationToken ct = default)
            => throw new NotImplementedException();

        public Task<IReadOnlyList<DepartmentBalanceOption>> GetFinancialDepartmentsAsync(CancellationToken ct = default)
            => throw new NotImplementedException();
    }

    private sealed class FakeUserProfileOrchestrator : IUserProfileOrchestrator
    {
        private readonly AppDbContext _dbContext;
        private readonly string _employeeId;

        public FakeUserProfileOrchestrator(AppDbContext dbContext, string employeeId = "E12345")
        {
            _dbContext = dbContext;
            _employeeId = employeeId;
        }

        public int CallCount { get; private set; }
        public ClaimsPrincipal? Principal { get; private set; }

        public async Task<UserProfileData> EnsureUserProfileAsync(
            Guid userId,
            string userObjectId,
            ClaimsPrincipal principal,
            CancellationToken cancellationToken = default)
        {
            CallCount++;
            Principal = principal;

            var profile = new UserProfileData
            {
                UserId = userId,
                Kerberos = "provisioned",
                IamId = principal.FindFirst(server.Helpers.ClaimsPrincipalExtensions.IamIdClaimType)!.Value,
                EmployeeId = _employeeId,
                DisplayName = "Provisioned User",
                Email = principal.FindFirst("preferred_username")?.Value,
            };

            var userService = new UserService(NullLogger<UserService>.Instance, _dbContext);
            await userService.CreateOrUpdateUserAsync(profile, cancellationToken);
            return profile;
        }
    }

    private sealed class FakeAuthenticationService : IAuthenticationService
    {
        public string? SignedInScheme { get; private set; }
        public ClaimsPrincipal? SignedInPrincipal { get; private set; }
        public bool SignedOut { get; private set; }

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
            SignedOut = true;
            return Task.CompletedTask;
        }
    }

    private sealed class FakeHostEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = Environments.Development;
        public string ApplicationName { get; set; } = "server.tests";
        public string ContentRootPath { get; set; } = AppContext.BaseDirectory;
        public Microsoft.Extensions.FileProviders.IFileProvider ContentRootFileProvider { get; set; } =
            null!;
    }
}
