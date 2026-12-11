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
    [InlineData(false)]
    [InlineData(true)]
    public async Task Recent_continues_past_unresolved_identities_and_ignores_plans_repeated_by_offset_shifts(bool insertDuringRead)
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var createdAt = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        ctx.Projections.AddRange(Enumerable.Range(1, 35).Select(id => new Projection
        {
            Id = id,
            CreationKey = Guid.NewGuid(),
            PiEmployeeId = id is 1 or 2 or 6 ? "100" : "300",
            Name = $"Plan {id}",
            CreatedAt = createdAt.AddMinutes(id),
            UpdatedAt = createdAt.AddMinutes(id),
            SeededAt = createdAt,
        }));
        await ctx.SaveChangesAsync();
        var inserted = false;
        var datamart = new FakeDatamartService(new SearchablePersonRecord
        {
            IamId = PiIam, EmployeeId = "100", Name = "PI",
        })
        {
            BeforePeopleLookup = () =>
            {
                if (!insertDuringRead || inserted) return;
                inserted = true;
                // Shift the second batch so it includes plan 6 again.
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
                ctx.SaveChanges();
            },
        };

        var result = await CreateController(ctx, financialViewer: true, datamart: datamart).Recent(default);

        var recent = result.Should().BeOfType<OkObjectResult>().Which.Value
            .Should().BeOfType<List<ProjectionsController.RecentProjectionSummary>>().Subject;
        recent.Select(p => p.Id).Should().Equal(6, 2, 1);
        datamart.PeopleLookupBatches.Should().HaveCount(2);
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
