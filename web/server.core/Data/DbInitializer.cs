using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using server.core.Data;
using server.core.Domain;

public interface IDbInitializer
{
    Task InitializeAsync(bool includeDevSeed, bool includeDemoLogins, CancellationToken cancellationToken = default);
}

public class DbInitializer : IDbInitializer
{
    private readonly AppDbContext _db;
    private readonly ILogger<DbInitializer> _logger;

    public DbInitializer(AppDbContext db, ILogger<DbInitializer> logger)
    {
        _db = db;
        _logger = logger;
    }

    public async Task InitializeAsync(bool includeDevSeed, bool includeDemoLogins, CancellationToken cancellationToken = default)
    {
        _logger.LogInformation("Applying database migrations...");
        await _db.Database.MigrateAsync(cancellationToken);
        _logger.LogInformation("Migrations applied.");

        await SeedAsync(includeDevSeed, includeDemoLogins, cancellationToken);
    }

    internal async Task SeedAsync(bool includeDevSeed, bool includeDemoLogins, CancellationToken cancellationToken = default)
    {
        await AddRolesIfMissingAsync(cancellationToken);
        if (includeDevSeed)
        {
            await EnsureUserAsync(DevelopmentSeedData.AccrualViewerUserId, DevelopmentSeedData.AccrualViewerKerberos,
                DevelopmentSeedData.AccrualViewerIamId, DevelopmentSeedData.AccrualViewerEmployeeId,
                DevelopmentSeedData.AccrualViewerDisplayName, DevelopmentSeedData.AccrualViewerEmail,
                [Role.Names.AccrualViewer], cancellationToken);
        }

        if (includeDemoLogins)
        {
            foreach (var login in DemoLogin.All)
            {
                await EnsureUserAsync(login.UserId, login.Kerberos, login.IamId, login.EmployeeId,
                    login.Name, login.Email, login.Roles, cancellationToken);
            }
        }
    }

    private async Task AddRolesIfMissingAsync(CancellationToken ct)
    {
        var rolesToEnsure = new[]
        {
            Role.Names.System,
            Role.Names.Admin,
            Role.Names.Manager,
            Role.Names.AccrualViewer,
            Role.Names.FinancialViewer,
            Role.Names.ProjectManager,
            Role.Names.DepartmentViewer,
            Role.Names.AssistantUser
        };

        foreach (var roleName in rolesToEnsure)
        {
            var exists = await _db.Roles.AnyAsync(r => r.Name == roleName, ct);
            if (!exists)
            {
                _db.Roles.Add(new Role { Name = roleName });
            }
        }

        await _db.SaveChangesAsync(ct);
    }

    /// <summary>Keep the same owner identity on restart and add only missing global permissions.</summary>
    private async Task EnsureUserAsync(Guid id, string kerberos, string iamId, string employeeId,
        string name, string email, string[] roles, CancellationToken ct)
    {
        var user = await _db.Users.Include(u => u.Permissions).SingleOrDefaultAsync(u => u.Id == id, ct);
        if (user is null)
        {
            user = new User { Id = id };
            _db.Users.Add(user);
        }

        user.Kerberos = kerberos;
        user.IamId = iamId;
        user.EmployeeId = employeeId;
        user.DisplayName = name;
        user.Email = email;
        user.IsActive = true;

        foreach (var role in await _db.Roles.Where(r => roles.Contains(r.Name)).ToListAsync(ct))
        {
            if (!user.Permissions.Any(p => p.RoleId == role.Id && p.DeptCode == null))
            {
                user.Permissions.Add(new Permission { RoleId = role.Id, IncludeDescendants = true });
            }
        }
        await _db.SaveChangesAsync(ct);
    }
}
