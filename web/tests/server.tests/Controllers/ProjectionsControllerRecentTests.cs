using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using server.core.Domain;
using server.core.Models;
using server.tests.Fakes;
using Server.Controllers;
using Server.Tests;

namespace server.tests.Controllers;

public sealed partial class ProjectionsControllerTests
{
    [Theory]
    [InlineData("creator", "Original Creator")]
    [InlineData("creator@example.edu", "Original Creator")]
    [InlineData("former-creator", null)]
    [InlineData(null, null)]
    public async Task Plan_lists_include_pi_and_original_creator_metadata(string? createdBy, string? creatorName)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var createdAt = new DateTime(2026, 12, 15, 20, 45, 0, DateTimeKind.Utc);
        ctx.Users.Add(new User
        {
            Id = Guid.NewGuid(), Kerberos = "creator", Email = "creator@example.edu",
            DisplayName = "Original Creator", IamId = "IAM-CREATOR", EmployeeId = "400",
        });
        ctx.Projections.Add(new Projection
        {
            PiEmployeeId = "100", Name = "Shared plan", CreationKey = Guid.NewGuid(),
            CreatedBy = createdBy, CreatedAt = createdAt, UpdatedBy = "later-editor",
            UpdatedAt = createdAt.AddDays(2), SeededAt = createdAt.AddMonths(-1),
        });
        await ctx.SaveChangesAsync();
        var controller = CreateController(ctx, financialViewer: true);
        var expected = new { CreatedAt = createdAt, CreatedBy = createdBy, CreatedByName = creatorName, PiName = "PI" };

        var list = (await controller.ListByIam(PiIam, default)).Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.ProjectionSummary>>().Subject;
        list.Should().ContainSingle().Which.Should().BeEquivalentTo(expected);
        var recent = (await controller.Recent(default)).Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Subject;
        recent.Should().ContainSingle().Which.Should().BeEquivalentTo(expected);
    }

    [Theory]
    [InlineData("100")]
    [InlineData("200")]
    public async Task Recent_returns_three_newest_created_plans_with_stable_ties_and_pi_identity(string employeeId)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var createdAt = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        var plans = Enumerable.Range(1, 5).Select(id => new Projection
        {
            Id = id,
            CreationKey = Guid.NewGuid(),
            PiEmployeeId = "100",
            Name = $"Plan {id}",
            CreatedAt = createdAt.AddDays(Math.Min(id, 4)),
            UpdatedAt = createdAt.AddDays(20 - id),
            SeededAt = createdAt,
        }).ToArray();
        ctx.Projections.AddRange(plans);
        await ctx.SaveChangesAsync();

        var result = await CreateController(ctx, employeeId: employeeId).Recent(default);

        var recent = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Subject;
        recent.Select(p => p.Id).Should().Equal(5, 4, 3);
        recent.Should().OnlyContain(p => p.PiIamId == PiIam && p.PiName == "PI");
        recent[0].CreatedAt.Should().Be(plans[4].CreatedAt);
        recent[0].UpdatedAt.Should().Be(plans[4].UpdatedAt);
    }

    [Fact]
    public async Task Recent_filters_inaccessible_portfolios_before_fetching_batches()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var createdAt = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        ctx.Projections.AddRange(Enumerable.Range(1, 35).Select(id => new Projection
        {
            Id = id,
            CreationKey = Guid.NewGuid(),
            PiEmployeeId = id > 4 ? "300" : "100",
            Name = $"Plan {id}",
            CreatedAt = createdAt.AddMinutes(id),
            UpdatedAt = createdAt.AddMinutes(id),
            SeededAt = createdAt,
        }));
        await ctx.SaveChangesAsync();

        var datamart = new FakeDatamartService(new SearchablePersonRecord
        {
            IamId = PiIam, EmployeeId = "100", Name = "PI",
        });
        var result = await CreateController(ctx, employeeId: "200", datamart: datamart).Recent(default);

        var recent = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Subject;
        recent.Select(p => p.Id).Should().Equal(4, 3, 2);
        recent.Should().OnlyContain(p => p.PiIamId == PiIam);
        datamart.PeopleLookupBatches.Should().ContainSingle().Which.Should().Equal("100");
    }

    [Theory]
    [InlineData("none")]
    [InlineData("insert")]
    [InlineData("delete")]
    public async Task Recent_continues_past_unresolved_identities_when_plans_change_between_batches(string change)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var createdAt = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        ctx.Projections.AddRange(Enumerable.Range(1, 35).Select(id => new Projection
        {
            Id = id,
            CreationKey = Guid.NewGuid(),
            PiEmployeeId = id is 1 or 5 or 6 ? "100" : "300",
            Name = $"Plan {id}",
            CreatedAt = createdAt.AddMinutes(id),
            UpdatedAt = createdAt.AddMinutes(id),
            SeededAt = createdAt,
        }));
        await ctx.SaveChangesAsync();
        var changed = false;
        var datamart = new FakeDatamartService(new SearchablePersonRecord
        {
            IamId = PiIam, EmployeeId = "100", Name = "PI",
        })
        {
            BeforePeopleLookup = () =>
            {
                if (change == "none" || changed) return;
                changed = true;
                // Change rows ahead of the cursor between batch reads.
                if (change == "delete")
                    ctx.Projections.Remove(ctx.Projections.Local.Single(p => p.Id == 35));
                else
                {
                    ctx.Projections.Add(new Projection
                    {
                        Id = 36,
                        CreationKey = Guid.NewGuid(),
                        PiEmployeeId = "300",
                        Name = "Concurrent plan",
                        CreatedAt = createdAt.AddMinutes(36),
                        UpdatedAt = createdAt.AddMinutes(36),
                        SeededAt = createdAt,
                    });
                }
                ctx.SaveChanges();
            },
        };

        var result = await CreateController(ctx, financialViewer: true, datamart: datamart).Recent(default);

        var recent = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Subject;
        recent.Select(p => p.Id).Should().Equal(6, 5, 1);
        datamart.PeopleLookupBatches.Should().HaveCount(2);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task Recent_advances_past_entire_unresolved_batches_including_created_at_ties(bool tiedCreatedAt)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var createdAt = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        ctx.Projections.AddRange(Enumerable.Range(1, 65).Select(id => new Projection
        {
            Id = id,
            CreationKey = Guid.NewGuid(),
            PiEmployeeId = id <= 3 ? "100" : "300",
            Name = $"Plan {id}",
            CreatedAt = tiedCreatedAt ? createdAt : createdAt.AddMinutes(id),
            UpdatedAt = createdAt,
            SeededAt = createdAt,
        }));
        await ctx.SaveChangesAsync();
        var datamart = new FakeDatamartService(new SearchablePersonRecord
        {
            IamId = PiIam, EmployeeId = "100", Name = "PI",
        });

        var result = await CreateController(ctx, financialViewer: true, datamart: datamart).Recent(default);

        var recent = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Subject;
        recent.Select(p => p.Id).Should().Equal(3, 2, 1);
        datamart.PeopleLookupBatches.Should().HaveCount(3);
    }

    [Fact]
    public async Task Recent_allows_financial_viewers_to_see_plans_outside_their_managed_portfolios()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var controller = CreateController(ctx, employeeId: "200", financialViewer: true, piEmployeeId: "300");
        var plan = Document(await controller.Create("IAM-300", NewPlanRequest(), default));

        var result = await controller.Recent(default);

        var recent = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Subject;
        recent.Should().ContainSingle().Which.Should().BeEquivalentTo(new
        {
            plan.Id,
            PiIamId = "IAM-300",
            PiName = "PI",
        });
    }

    [Theory]
    [InlineData("999", true)]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("200", false)]
    public async Task Recent_omits_inaccessible_or_unnavigable_plans(string? employeeId, bool piIdentityAvailable)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        await CreateProjectionAsync(ctx);

        var result = await CreateController(ctx, employeeId: employeeId, piIdentityAvailable: piIdentityAvailable).Recent(default);

        result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Which.Should().BeEmpty();
    }
}
