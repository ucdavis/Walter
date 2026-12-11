using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Mjml.Net;
using Razor.Templating.Core;
using server.core.Data;
using server.HealthChecks;
using server.Helpers;
using Server.Assistant;
using Server.Demo;
using Server.Services;
using server.core.Services;
using UCDavis.CaesAi.AppSdk;
using server.Services;

var builder = WebApplication.CreateBuilder(args);
var sandbox = builder.Environment.IsEnvironment("Sandbox");

// setup configuration sources (last one wins)
builder.Configuration
    .AddJsonFile("appsettings.json", optional: false, reloadOnChange: true)
    .AddJsonFile($"appsettings.{builder.Environment.EnvironmentName}.json", optional: true, reloadOnChange: true);
// Sandbox containers must never inherit developer credentials from a mounted checkout.
if (!sandbox)
{
    builder.Configuration.AddEnvFile(".env", optional: true)
        .AddEnvFile($".env.{builder.Environment.EnvironmentName}", optional: true);
}
builder.Configuration.AddEnvironmentVariables(); // OS env vars override everything

var useAzureFeatureFlags = builder.Services.AddWalterFeatureManagement(
    builder.Configuration, builder.Environment.EnvironmentName);

// setup logging and telemetry
if (!sandbox)
{
    TelemetryHelper.ConfigureLogging(builder.Logging);
    TelemetryHelper.ConfigureOpenTelemetry(builder.Services, builder.Environment);
}

// handy for getting true client IP
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
});

// add db connection string (check secrets first, then config, then default)
var conn = builder.Configuration["DB_CONNECTION"]
            ?? builder.Configuration.GetConnectionString("DefaultConnection");

if (string.IsNullOrWhiteSpace(conn))
{
    const string message = "No database connection string configured. Set the DB_CONNECTION environment variable or " +
                           "configure ConnectionStrings:DefaultConnection. For local containers use " +
                           "Server=sql,1433;Database=AppDb;User ID=sa;Password=LocalDev123!;Encrypt=False;TrustServerCertificate=True;.";

    throw new InvalidOperationException(message);
}

// configure data protection (generated keys for auth and such)
var keysPath = Path.Combine(builder.Environment.ContentRootPath, "..", ".aspnet", "DataProtection-Keys");
Directory.CreateDirectory(keysPath);
var dataProtection = builder.Services.AddDataProtection()
    .PersistKeysToFileSystem(new DirectoryInfo(keysPath));

if (sandbox)
{
    var projectName = builder.Configuration["Auth:LocalCookieSuffix"];
    ArgumentException.ThrowIfNullOrWhiteSpace(projectName, "Auth:LocalCookieSuffix");
    var applicationName = $"Walter.Sandbox.{projectName}";
    dataProtection.SetApplicationName(applicationName);
    builder.Services.AddSandboxAuthentication(applicationName);
}
else
    builder.Services.AddAuthenticationServices(builder.Configuration, conn);

// add authorization
builder.Services.AddAuthorizationPolicies();

// app settings sections
builder.Services.Configure<IamSettings>(builder.Configuration.GetSection("Iam"));
builder.Services.Configure<FinancialSettings>(builder.Configuration.GetSection("Financial"));
builder.Services.Configure<RumOptions>(builder.Configuration.GetSection("Rum"));
builder.Services.Configure<AppOptions>(builder.Configuration.GetSection(AppOptions.SectionName));
builder.Services.Configure<DatamartOptions>(options =>
{
    options.ConnectionString = builder.Configuration["DM_CONNECTION"]
        ?? builder.Configuration.GetConnectionString("Datamart")
        ?? string.Empty;
    options.ApplicationName = builder.Configuration["Datamart:ApplicationName"]
        ?? $"Walter-{builder.Environment.EnvironmentName}";
    options.PositionBudgetsSource = builder.Configuration["Datamart:PositionBudgetsSource"]
        ?? DatamartOptions.UCPathDWHSource;
});

builder.Services.AddControllersWithViews();

// add response caching for pages that opt-in
// https://learn.microsoft.com/en-us/aspnet/core/performance/caching/middleware?view=aspnetcore-9.0
builder.Services.AddResponseCaching();

// add singleton services here
builder.Services.AddSingleton<IFinancialApiService, FinancialApiService>();
builder.Services.AddSingleton<DatamartService>();
if (sandbox || builder.Configuration.GetValue<bool>("FeatureFlags:DemoDataEnabled"))
{
    builder.Services.AddDemoData();
}
else
{
    builder.Services.AddSingleton<IDatamartService>(sp => sp.GetRequiredService<DatamartService>());
    builder.Services.AddSingleton<IPpmPortfolioReader>(sp => sp.GetRequiredService<DatamartService>());
    builder.Services.AddSingleton<IProjectionDataSource>(sp => sp.GetRequiredService<DatamartService>());
}
builder.Services.AddScoped<PpmPortfolioService>();
builder.Services.AddScoped<ProjectNicknameService>();

// The assistant is optional; without CaesAi:ServerUrl the session endpoint returns 503.
var caesAiSection = builder.Configuration.GetSection(CaesAiAppOptions.SectionName);
var caesAiConfigured = !string.IsNullOrWhiteSpace(caesAiSection["ServerUrl"]);
if (caesAiConfigured)
{
    builder.Services.AddCaesAiAppSdk(caesAiSection);
    builder.Services.AddScoped<ICaesAiToolDispatcher, PortfolioToolDispatcher>();
}
builder.Services.AddScoped<ProjectionSeeder>();

// add scoped services here
builder.Services.AddScoped<IDbInitializer, DbInitializer>();
builder.Services.AddScoped<IUserService, UserService>();
if (sandbox)
{
    builder.Services.AddScoped<IGraphService, SandboxDirectory>();
    builder.Services.AddScoped<IEntraUserAttributeService, SandboxDirectory>();
    builder.Services.AddScoped<IIdentityService, SandboxDirectory>();
}
else
{
    builder.Services.AddScoped<IEntraUserAttributeService, EntraUserAttributeService>();
    builder.Services.AddScoped<IGraphService, GraphService>();
    builder.Services.AddHttpClient<IIdentityService, IdentityService>();
}
builder.Services.AddScoped<IUserProfileOrchestrator, UserProfileOrchestrator>();
builder.Services.AddSingleton<MjmlRenderer>();
builder.Services.AddRazorTemplating();
builder.Services.AddScoped<INotificationRenderer, RazorMjmlNotificationRenderer>();
builder.Services.AddScoped<IOutboundMessageRenderer, AccrualOutboundMessageRenderer>();
// add auth policies here

builder.Services.AddDbContextPool<AppDbContext>(o => o.UseSqlServer(conn, opt => opt.MigrationsAssembly("server.core")));

var healthChecks = builder.Services.AddHealthChecks()
    .AddDbContextCheck<AppDbContext>();
if (sandbox)
    healthChecks.AddCheck<SandboxDatamartHealthCheck>("sandbox-datamart");

// Learn more about configuring Swagger/OpenAPI at https://aka.ms/aspnetcore/swashbuckle
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

var app = builder.Build();

// do db migrations at startup
using (var scope = app.Services.CreateScope())
{
    var init = scope.ServiceProvider.GetRequiredService<IDbInitializer>();
    var development = app.Environment.IsDevelopment();
    var flags = scope.ServiceProvider.GetRequiredService<IOptions<FeatureFlagOptions>>().Value;
    var datamart = scope.ServiceProvider.GetRequiredService<IOptions<DatamartOptions>>().Value;
    await init.InitializeAsync(development, includeDemoLogins: (development || sandbox) && flags.SupportsDemoLogins(datamart));
}

app.UseForwardedHeaders();

if (useAzureFeatureFlags)
{
    app.UseAzureAppConfiguration();
}

app.Use(async (context, next) =>
{
    context.Response.OnStarting(() =>
    {
        if (context.Response.StatusCode == StatusCodes.Status404NotFound &&
            IsAssetRequest(context.Request.Path))
        {
            ApplyNoStoreHeaders(context);
        }

        return Task.CompletedTask;
    });

    await next();
});

var staticFileOptions = new StaticFileOptions
{
    OnPrepareResponse = context =>
    {
        if (string.Equals(context.File.Name, "index.html", StringComparison.OrdinalIgnoreCase))
        {
            ApplyNoStoreHeaders(context.Context);
            return;
        }

        if (IsAssetRequest(context.Context.Request.Path))
        {
            context.Context.Response.Headers.CacheControl = "public,max-age=31536000,immutable";
        }
    }
};

app.UseDefaultFiles();
app.UseStaticFiles(staticFileOptions);

app.UseResponseCaching();

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    // swagger only in development
    app.UseSwagger();
    app.UseSwaggerUI();
}
else if (!sandbox)
{
    app.UseHttpsRedirection();
}


app.UseAuthentication();

// Enrich authorization failures as well as controller logs after authentication.
app.UseRequestContextLogging();
app.UseAuthorization();

// app.UseHttpLogging(); // if you want extra logging. It's a little overkill though with the current logging setup

app.MapControllers();
if (caesAiConfigured)
{
    app.MapCaesAiToolCallback();
}

app.MapHealthChecks("/health");

app.MapFallbackToFile("/index.html", staticFileOptions);

app.Run();

static bool IsAssetRequest(PathString path)
{
    var value = path.Value;
    return value is not null &&
           (string.Equals(value, "/assets", StringComparison.OrdinalIgnoreCase) ||
            value.StartsWith("/assets/", StringComparison.OrdinalIgnoreCase));
}

static void ApplyNoStoreHeaders(HttpContext context)
{
    context.Response.Headers.CacheControl = "no-store,max-age=0";
    context.Response.Headers.Pragma = "no-cache";
    context.Response.Headers.Expires = "0";
}
