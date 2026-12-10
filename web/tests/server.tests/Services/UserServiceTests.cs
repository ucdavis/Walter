using System;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Server.Services;
using server.core.Data;
using server.core.Domain;
using Server.Tests;
using Xunit;

namespace server.tests.Services;

public class UserServiceTests
{
    [Fact]
    public async Task Object_lookup_observes_a_link_changed_after_the_initial_iam_lookup()
    {
        var options = new DbContextOptionsBuilder<AppDbContext>()
            .UseInMemoryDatabase(Guid.NewGuid().ToString()).Options;
        using var grant = new AppDbContext(options);
        using var login = new AppDbContext(options);
        var user = new User { Id = Guid.NewGuid(), IamId = "original", Kerberos = "person", EmployeeId = "12345" };
        login.Users.Add(user);
        await login.SaveChangesAsync();

        var service = new UserService(NullLogger<UserService>.Instance, grant);
        var snapshot = await service.GetByIamIdAsync("original");
        snapshot.Should().NotBeNull();

        user.IamId = "updated";
        await login.SaveChangesAsync();

        var current = await service.GetByIdAsync(snapshot!.Id);
        current!.IamId.Should().Be("updated");
    }

    [Fact]
    public async Task GetRolesForUser_returns_assigned_role()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var user = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "jdoe",
            IamId = "123456789",
            EmployeeId = "E12345",
            DisplayName = "John Doe",
            Email = "jdoe@example.com"
        };

        var role = new Role
        {
            Name = "TestRole"
        };

        ctx.Users.Add(user);
        ctx.Roles.Add(role);
        await ctx.SaveChangesAsync();

        ctx.Permissions.Add(new Permission
        {
            UserId = user.Id,
            RoleId = role.Id
        });

        await ctx.SaveChangesAsync();

        var service = new UserService(NullLogger<UserService>.Instance, ctx);

        var roles = await service.GetRolesForUser(user.Id);

        roles.Should().Equal(role.Name);
    }

    [Fact]
    public async Task AddRoleToUserAsync_inserts_permission_and_returns_true()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var targetUser = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "targetuser",
            IamId = "IAM-TARGET",
            EmployeeId = "E-TARGET",
            DisplayName = "Target User",
            Email = "target@example.com",
        };

        var grantingUser = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "grantinguser",
            IamId = "IAM-GRANT",
            EmployeeId = "E-GRANT",
            DisplayName = "Granting User",
            Email = "grant@example.com",
        };

        var role = new Role { Name = "TestRole" };

        ctx.Users.AddRange(targetUser, grantingUser);
        ctx.Roles.Add(role);
        await ctx.SaveChangesAsync();

        var service = new UserService(NullLogger<UserService>.Instance, ctx);

        var added = await service.AddRoleToUserAsync(targetUser.Id, role.Name, grantingUser.Id);

        added.Should().BeTrue();

        var roles = await service.GetRolesForUser(targetUser.Id);
        roles.Should().Equal(role.Name);

        ctx.Permissions.Should().ContainSingle(p =>
            p.UserId == targetUser.Id &&
            p.RoleId == role.Id &&
            p.DeptCode == null &&
            p.GrantedByUserId == grantingUser.Id);
    }

    [Fact]
    public async Task AddRoleToUserAsync_is_idempotent()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var targetUser = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "targetuser",
            IamId = "IAM-TARGET",
            EmployeeId = "E-TARGET",
            DisplayName = "Target User",
            Email = "target@example.com",
        };

        var grantingUser = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "grantinguser",
            IamId = "IAM-GRANT",
            EmployeeId = "E-GRANT",
            DisplayName = "Granting User",
            Email = "grant@example.com",
        };

        var role = new Role { Name = "TestRole" };

        ctx.Users.AddRange(targetUser, grantingUser);
        ctx.Roles.Add(role);
        await ctx.SaveChangesAsync();

        var service = new UserService(NullLogger<UserService>.Instance, ctx);

        (await service.AddRoleToUserAsync(targetUser.Id, role.Name, grantingUser.Id)).Should().BeTrue();
        (await service.AddRoleToUserAsync(targetUser.Id, role.Name, grantingUser.Id)).Should().BeFalse();

        ctx.Permissions.Count(p => p.UserId == targetUser.Id && p.RoleId == role.Id).Should().Be(1);
    }

    [Fact]
    public async Task RemoveRoleFromUserAsync_removes_all_permissions_for_role_and_returns_true()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var targetUser = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "targetuser",
            IamId = "IAM-TARGET",
            EmployeeId = "E-TARGET",
            DisplayName = "Target User",
            Email = "target@example.com",
        };

        var projectManagerRole = new Role { Name = Role.Names.ProjectManager };
        var accrualViewerRole = new Role { Name = Role.Names.AccrualViewer };

        ctx.Users.Add(targetUser);
        ctx.Roles.AddRange(projectManagerRole, accrualViewerRole);
        await ctx.SaveChangesAsync();

        ctx.Permissions.AddRange(
            new Permission
            {
                UserId = targetUser.Id,
                RoleId = projectManagerRole.Id,
                DeptCode = null,
            },
            new Permission
            {
                UserId = targetUser.Id,
                RoleId = projectManagerRole.Id,
                DeptCode = "AA100",
            },
            new Permission
            {
                UserId = targetUser.Id,
                RoleId = accrualViewerRole.Id,
                DeptCode = null,
            });

        await ctx.SaveChangesAsync();

        var service = new UserService(NullLogger<UserService>.Instance, ctx);

        var removed = await service.RemoveRoleFromUserAsync(targetUser.Id, Role.Names.ProjectManager);

        removed.Should().BeTrue();
        ctx.Permissions.Should().NotContain(p => p.UserId == targetUser.Id && p.RoleId == projectManagerRole.Id);
        ctx.Permissions.Should().ContainSingle(p => p.UserId == targetUser.Id && p.RoleId == accrualViewerRole.Id);
    }

    [Fact]
    public async Task RemoveRoleFromUserAsync_is_idempotent()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();

        var targetUser = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "targetuser",
            IamId = "IAM-TARGET",
            EmployeeId = "E-TARGET",
            DisplayName = "Target User",
            Email = "target@example.com",
        };

        var projectManagerRole = new Role { Name = Role.Names.ProjectManager };

        ctx.Users.Add(targetUser);
        ctx.Roles.Add(projectManagerRole);
        await ctx.SaveChangesAsync();

        ctx.Permissions.Add(new Permission
        {
            UserId = targetUser.Id,
            RoleId = projectManagerRole.Id,
            DeptCode = null,
        });
        await ctx.SaveChangesAsync();

        var service = new UserService(NullLogger<UserService>.Instance, ctx);

        (await service.RemoveRoleFromUserAsync(targetUser.Id, Role.Names.ProjectManager)).Should().BeTrue();
        (await service.RemoveRoleFromUserAsync(targetUser.Id, Role.Names.ProjectManager)).Should().BeFalse();
    }
}
