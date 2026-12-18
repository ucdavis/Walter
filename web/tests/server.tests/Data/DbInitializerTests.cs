using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Server.Tests;
using server.core.Data;
using server.core.Domain;

namespace server.tests.Data;

public sealed class DbInitializerTests
{
    [Fact]
    public async Task InitializeAsync_in_development_seeds_fake_accrual_viewer_idempotently()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var initializer = new DbInitializer(ctx, NullLogger<DbInitializer>.Instance);

        await initializer.SeedAsync(includeDevSeed: true, includeDemoLogins: true);
        await initializer.SeedAsync(includeDevSeed: true, includeDemoLogins: true);

        var seededUser = await ctx.Users
            .SingleAsync(u => u.Id == DevelopmentSeedData.AccrualViewerUserId);

        seededUser.DisplayName.Should().Be(DevelopmentSeedData.AccrualViewerDisplayName);
        seededUser.Kerberos.Should().Be(DevelopmentSeedData.AccrualViewerKerberos);
        seededUser.Email.Should().Be(DevelopmentSeedData.AccrualViewerEmail);
        seededUser.IamId.Should().Be(DevelopmentSeedData.AccrualViewerIamId);
        seededUser.EmployeeId.Should().Be(DevelopmentSeedData.AccrualViewerEmployeeId);

        var roleNames = await ctx.Roles
            .OrderBy(r => r.Name)
            .Select(r => r.Name)
            .ToListAsync();

        roleNames.Should().BeEquivalentTo(
            [
                Role.Names.System,
                Role.Names.Admin,
                Role.Names.Manager,
                Role.Names.AccrualViewer,
                Role.Names.FinancialViewer,
                Role.Names.ProjectManager,
                Role.Names.DepartmentViewer,
                Role.Names.AssistantUser,
            ]);

        var permissions = await ctx.Permissions
            .Where(p => p.UserId == DevelopmentSeedData.AccrualViewerUserId)
            .ToListAsync();

        permissions.Should().ContainSingle();
        permissions[0].GrantedByUserId.Should().BeNull();

        var accrualViewerRoleId = await ctx.Roles
            .Where(r => r.Name == Role.Names.AccrualViewer)
            .Select(r => r.Id)
            .SingleAsync();

        permissions[0].RoleId.Should().Be(accrualViewerRoleId);
        permissions[0].DeptCode.Should().BeNull();

        ctx.Users.Count().Should().Be(4);
        ctx.Permissions.Count().Should().Be(6);
    }

    [Fact]
    public async Task InitializeAsync_in_production_safe_mode_does_not_seed_fake_user()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var initializer = new DbInitializer(ctx, NullLogger<DbInitializer>.Instance);

        await initializer.SeedAsync(includeDevSeed: false, includeDemoLogins: false);

        ctx.Users.Should().BeEmpty();
        ctx.Permissions.Should().BeEmpty();
        ctx.Roles.Select(r => r.Name).Should().Contain(Role.Names.AccrualViewer);
    }

    [Fact]
    public async Task Sandbox_preserves_persona_ownership_and_existing_permissions_on_reseed()
    {
        using var db = TestDbContextFactory.CreateInMemory();
        var initializer = new DbInitializer(db, NullLogger<DbInitializer>.Instance);
        await initializer.SeedAsync(includeDevSeed: false, includeDemoLogins: true);

        var owners = await db.Users.ToDictionaryAsync(u => u.Kerberos, u => u.Id);
        owners.Should().BeEquivalentTo(new Dictionary<string, Guid>
        {
            ["ada.example"] = Guid.Parse("d3000000-0000-4000-8000-000000000001"),
            ["pat.demo"] = Guid.Parse("d3000000-0000-4000-8000-000000000002"),
            ["taylor.sample"] = Guid.Parse("d3000000-0000-4000-8000-000000000101")
        });
        var manager = await db.Roles.SingleAsync(r => r.Name == Role.Names.Manager);
        db.Permissions.Add(new Permission { UserId = owners["ada.example"], RoleId = manager.Id });
        await db.SaveChangesAsync();
        db.ChangeTracker.Clear();

        await initializer.SeedAsync(includeDevSeed: false, includeDemoLogins: true);
        (await db.Users.ToDictionaryAsync(u => u.Kerberos, u => u.Id)).Should().BeEquivalentTo(owners);

        var grants = await db.Permissions.Select(p => new { p.UserId, Role = p.Role!.Name, p.DeptCode }).ToListAsync();
        grants.Should().OnlyContain(grant => grant.DeptCode == null);
        grants.Select(grant => (grant.UserId, grant.Role)).Should().BeEquivalentTo(new[]
        {
            (owners["ada.example"], Role.Names.Manager),
            (owners["ada.example"], Role.Names.AssistantUser),
            (owners["pat.demo"], Role.Names.ProjectManager),
            (owners["taylor.sample"], Role.Names.FinancialViewer),
            (owners["taylor.sample"], Role.Names.AccrualViewer),
            (owners["taylor.sample"], Role.Names.DepartmentViewer)
        });
    }
}
