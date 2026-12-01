using System.Security.Claims;
using FluentAssertions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Server.Controllers;
using Server.Services;
using Server.Tests;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.core.Services;
using server.Helpers;
using server.Services;
using server.tests.Fakes;

namespace server.tests.Controllers;

public sealed class ProjectNicknamesControllerTests
{
    [Fact]
    public async Task Upsert_creates_then_updates_then_clears_for_project_pi()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);

        (await Put(controller, "SP001", null, "Smith startup")).Should().BeOfType<OkObjectResult>();
        ctx.ProjectNicknames.Should().ContainSingle(n =>
            n.ProjectNumber == "SP001" && n.TaskNumber == "" && n.Nickname == "Smith startup"
            && n.UpdatedBy == "testuser");

        (await Put(controller, "SP001", null, "Lab funds")).Should().BeOfType<OkObjectResult>();
        ctx.ProjectNicknames.Should().ContainSingle(n => n.Nickname == "Lab funds");

        (await Put(controller, "SP001", null, "   ")).Should().BeOfType<NoContentResult>();
        ctx.ProjectNicknames.Should().BeEmpty();
    }

    [Fact]
    public async Task Upsert_keeps_project_and_task_nicknames_separate()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);

        await Put(controller, "SP001", null, "A");
        await Put(controller, "SP001", "TASK01", "B");

        ctx.ProjectNicknames.Should().HaveCount(2);
    }

    [Fact]
    public async Task Upsert_normalizes_numbers_so_case_and_padding_hit_the_same_row()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);

        await Put(controller, "SP001", "TASK01", "A");
        await Put(controller, " sp001 ", "task01 ", "B");

        ctx.ProjectNicknames.Should().ContainSingle(n =>
            n.ProjectNumber == "SP001" && n.TaskNumber == "TASK01" && n.Nickname == "B");
    }

    [Fact]
    public async Task Upsert_accepts_40_characters_and_rejects_41()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);

        (await Put(controller, "SP001", null, new string('x', 40))).Should().BeOfType<OkObjectResult>();
        (await Put(controller, "SP002", null, new string('x', 41))).Should().BeOfType<BadRequestObjectResult>();

        ctx.ProjectNicknames.Should().ContainSingle(n => n.ProjectNumber == "SP001");
    }

    [Fact]
    public async Task Upsert_rejects_blank_project_number()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);

        (await Put(controller, "  ", null, "A")).Should().BeOfType<BadRequestObjectResult>();
    }

    [Fact]
    public async Task Upsert_allows_project_manager_of_the_project()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var requester = SeedUser(ctx, "EPM");
        var controller = MakeController(ctx, CreateUser([], requester.Id), [PiProject("SP001", pm: "EPM")]);

        (await Put(controller, "SP001", null, "Smith startup")).Should().BeOfType<OkObjectResult>();
    }

    [Fact]
    public async Task Upsert_forbids_pm_on_another_project_of_the_same_pi()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var requester = SeedUser(ctx, "EPM");
        var controller = MakeController(ctx, CreateUser([], requester.Id),
            [PiProject("SP001", pm: "EPM"), PiProject("SP002", pm: "EOTHERPM")]);

        (await Put(controller, "SP002", null, "Nope")).Should().BeOfType<ForbidResult>();
        ctx.ProjectNicknames.Should().BeEmpty();
    }

    [Theory]
    [InlineData(Role.Names.FinancialViewer)]
    [InlineData(Role.Names.Admin)]
    public async Task Upsert_forbids_elevated_role_that_is_not_pi_or_pm(string role)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var requester = SeedUser(ctx, "ESTAFF");
        var controller = MakeController(ctx, CreateUser([role], requester.Id), [PiProject("SP001", pm: "EPM")]);

        (await Put(controller, "SP001", null, "Nope")).Should().BeOfType<ForbidResult>();
        ctx.ProjectNicknames.Should().BeEmpty();
    }

    [Fact]
    public async Task Upsert_forbids_caller_without_a_user_record()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakeController(ctx, CreateUser([]), [PiProject("SP001", pm: "EPM")]);

        (await Put(controller, "SP001", null, "Nope")).Should().BeOfType<ForbidResult>();
    }

    [Fact]
    public async Task GetEditable_lists_only_projects_where_caller_is_pi_or_pm()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var requester = SeedUser(ctx, "EPM");
        var controller = MakeController(ctx, CreateUser([], requester.Id),
            [PiProject("SP001", pm: "EPM"), PiProject("SP002", pm: "EOTHERPM")]);

        var result = await controller.GetEditableAsync(CancellationToken.None);

        result.Result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IReadOnlyCollection<string>>()
            .Which.Should().BeEquivalentTo("SP001");
    }

    [Fact]
    public async Task Get_returns_all_nicknames()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        ctx.ProjectNicknames.AddRange(
            new ProjectNickname { ProjectNumber = "SP001", TaskNumber = "", Nickname = "A" },
            new ProjectNickname { ProjectNumber = "SP001", TaskNumber = "TASK01", Nickname = "B" });
        ctx.SaveChanges();
        var controller = MakeController(ctx, CreateUser([]));

        var result = await controller.GetAsync(CancellationToken.None);

        result.Result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeAssignableTo<IReadOnlyList<ProjectNicknamesController.NicknameResponse>>()
            .Which.Should().HaveCount(2);
    }

    [Fact]
    public void Shared_list_does_not_expose_who_edited_a_nickname()
    {
        typeof(ProjectNicknamesController.NicknameResponse).GetProperties().Select(p => p.Name)
            .Should().BeEquivalentTo("ProjectNumber", "TaskNumber", "Nickname");
    }

    [Fact]
    public async Task GetEditInfo_returns_last_name_change_with_editor_display_name_and_utc_time()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);
        ctx.Users.Single().DisplayName = "Morgan Reed";
        var savedAt = new DateTime(2026, 12, 1, 19, 30, 0);
        ctx.ProjectNicknames.Add(new ProjectNickname
        {
            ProjectNumber = "SP001", Nickname = "Startup", UpdatedBy = "testuser", UpdatedAt = savedAt,
        });
        await ctx.SaveChangesAsync();

        var result = await controller.GetEditInfoAsync(" sp001 ", null, CancellationToken.None);

        var info = result.Result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<ProjectNicknamesController.NicknameEditInfoResponse>().Which;
        info.UpdatedBy.Should().Be("Morgan Reed");
        info.UpdatedAt.Should().Be(savedAt);
        info.UpdatedAt!.Value.Kind.Should().Be(DateTimeKind.Utc);
    }

    [Fact]
    public async Task GetEditInfo_keeps_project_and_task_changes_separate()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);
        var projectTime = new DateTime(2026, 11, 1, 12, 0, 0, DateTimeKind.Utc);
        var taskTime = projectTime.AddDays(1);
        ctx.ProjectNicknames.AddRange(
            new ProjectNickname
            {
                ProjectNumber = "SP001", Nickname = "Project", UpdatedBy = "project-editor", UpdatedAt = projectTime,
            },
            new ProjectNickname
            {
                ProjectNumber = "SP001", TaskNumber = "TASK01", Nickname = "Task",
                UpdatedBy = "task-editor", UpdatedAt = taskTime,
            });
        await ctx.SaveChangesAsync();

        var result = await controller.GetEditInfoAsync("SP001", " task01 ", CancellationToken.None);

        result.Result.Should().BeOfType<OkObjectResult>().Which.Value.Should()
            .Be(new ProjectNicknamesController.NicknameEditInfoResponse(taskTime, "task-editor"));
    }

    [Fact]
    public async Task GetEditInfo_has_no_details_when_no_saved_name_exists()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);

        var result = await controller.GetEditInfoAsync("SP001", null, CancellationToken.None);

        result.Result.Should().BeOfType<OkObjectResult>().Which.Value.Should()
            .Be(new ProjectNicknamesController.NicknameEditInfoResponse(null, null));
    }

    [Theory]
    [InlineData("former-user")]
    [InlineData(null)]
    public async Task GetEditInfo_preserves_the_saved_identifier_when_no_editor_name_can_be_resolved(string? editor)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var controller = MakePiController(ctx);
        ctx.Users.Single().DisplayName = "Current PI";
        var savedAt = new DateTime(2026, 12, 1, 19, 30, 0, DateTimeKind.Utc);
        ctx.ProjectNicknames.Add(new ProjectNickname
        {
            ProjectNumber = "SP001", Nickname = "Startup", UpdatedBy = editor, UpdatedAt = savedAt,
        });
        await ctx.SaveChangesAsync();

        var result = await controller.GetEditInfoAsync("SP001", null, CancellationToken.None);

        result.Result.Should().BeOfType<OkObjectResult>().Which.Value.Should()
            .Be(new ProjectNicknamesController.NicknameEditInfoResponse(savedAt, editor));
    }

    [Theory]
    [InlineData(Role.Names.FinancialViewer)]
    [InlineData(Role.Names.Admin)]
    public async Task GetEditInfo_forbids_roles_without_project_edit_access(string role)
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var requester = SeedUser(ctx, "ESTAFF");
        var controller = MakeController(ctx, CreateUser([role], requester.Id), [PiProject("SP001", pm: "EPM")]);

        var result = await controller.GetEditInfoAsync("SP001", null, CancellationToken.None);

        result.Result.Should().BeOfType<ForbidResult>();
    }

    [Fact]
    public async Task GetEditInfo_forbids_a_pm_on_another_project_of_the_same_pi()
    {
        using AppDbContext ctx = TestDbContextFactory.CreateInMemory();
        var requester = SeedUser(ctx, "EPM");
        var controller = MakeController(ctx, CreateUser([], requester.Id),
            [PiProject("SP001", pm: "EPM"), PiProject("SP002", pm: "EOTHERPM")]);

        var result = await controller.GetEditInfoAsync("SP002", null, CancellationToken.None);

        result.Result.Should().BeOfType<ForbidResult>();
    }

    private static Task<IActionResult> Put(
        ProjectNicknamesController controller, string? project, string? task, string? nickname)
        => controller.UpsertAsync(
            new ProjectNicknamesController.UpsertNicknameRequest(project, task, nickname),
            CancellationToken.None);

    private static FakeFinancialProject PiProject(string number, string pm)
        => new(
            ProjectNumber: number,
            TeamMembers:
            [
                new FakeFinancialProjectTeamMember(PpmRole.PrincipalInvestigator, "Target PI", "EPI", null),
                new FakeFinancialProjectTeamMember(PpmRole.ProjectManager, "Team PM", pm, null),
            ],
            AwardPersonnel: []);

    /// <summary>A controller whose caller is the PI on SP001 and SP002.</summary>
    private static ProjectNicknamesController MakePiController(AppDbContext ctx)
        => MakeController(ctx, CreateUser([], SeedUser(ctx, "EPI").Id),
            [PiProject("SP001", pm: "EPM"), PiProject("SP002", pm: "EPM")]);

    private static ProjectNicknamesController MakeController(
        AppDbContext ctx, ClaimsPrincipal user, IReadOnlyList<FakeFinancialProject>? projects = null)
    {
        projects ??= [];
        return new ProjectNicknamesController(
            ctx,
            new UserService(NullLogger<UserService>.Instance, ctx),
            new PpmPortfolioService(
                new FakeFinancialApiService([], null, projects),
                new FakePpmPortfolioReader(projects),
                Microsoft.Extensions.Options.Options.Create(new FeatureFlagOptions { UseGraphQLAPI = false })))
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext { User = user },
            },
        };
    }

    private static ClaimsPrincipal CreateUser(IReadOnlyList<string> roles, Guid? objectId = null)
    {
        var claims = roles.Select(r => new Claim(ClaimTypes.Role, r)).ToList();
        claims.Add(new Claim("kerberos", "testuser"));
        if (objectId is not null)
        {
            claims.Add(new Claim(Microsoft.Identity.Web.ClaimConstants.ObjectId, objectId.Value.ToString()));
        }

        return new ClaimsPrincipal(new ClaimsIdentity(claims, authenticationType: "Test"));
    }

    private static User SeedUser(AppDbContext ctx, string employeeId)
    {
        var user = new User
        {
            Id = Guid.NewGuid(),
            Kerberos = "testuser",
            IamId = $"IAM-{employeeId}",
            EmployeeId = employeeId,
        };
        ctx.Users.Add(user);
        ctx.SaveChanges();
        return user;
    }
}
