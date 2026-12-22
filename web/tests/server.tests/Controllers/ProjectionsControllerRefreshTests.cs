using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using Server.Controllers;
using Server.Tests;
using server.core.Domain;

namespace server.tests.Controllers;

public sealed partial class ProjectionsControllerTests
{
    private static ProjectionsController.RefreshProjectionRequest RefreshRequest(Projection plan) =>
        new(JsonSerializer.Deserialize<ProjectionContent>(JsonSerializer.Serialize(plan.Content))!,
            plan.SeededAt.AddDays(1), plan.UpdatedAt);

    [Fact]
    public async Task Refresh_replaces_content_comparison_and_capture_time()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var stored = await StoreCapturedPlanAsync(ctx);
        var original = new { stored.Id, stored.Name, stored.CreatedBy, stored.CreationKey };
        var (seededAt, updatedAt) = (stored.SeededAt, stored.UpdatedAt);
        var request = RefreshRequest(stored);
        request.Content.FundingSources.Single().Budgets.Single().SpentToDate = 4321;
        request.Content.Comparison.Appointments.Add(new() { Id = 73, Name = "Source name", MonthlySalary = 7000 });

        (await CreateController(ctx, financialViewer: true).Refresh(stored.Id, request, default)).Should().BeOfType<OkObjectResult>();

        ctx.ChangeTracker.Clear();
        var saved = Document(await CreateController(ctx, financialViewer: true).Get(stored.Id, default));
        saved.Should().BeEquivalentTo(original);
        saved.SeededAt.Should().Be(seededAt.AddDays(1));
        saved.UpdatedAt.Should().BeAfter(updatedAt);
        saved.UpdatedBy.Should().Be("tester");
        saved.Content.FundingSources.Single().Budgets.Single().SpentToDate.Should().Be(4321);
        saved.Content.Comparison.Appointments.Should().ContainSingle()
            .Which.Should().BeEquivalentTo(new { Name = "Source name", MonthlySalary = 7000m });
    }

    [Fact]
    public async Task Refresh_rejects_a_stale_version()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var stored = await StoreCapturedPlanAsync(ctx);
        var request = RefreshRequest(stored);
        var controller = CreateController(ctx, financialViewer: true);
        await controller.Save(stored.Id, Draft(stored) with { Name = "Newer edit" }, default);
        var before = JsonSerializer.Serialize(Document(await controller.Get(stored.Id, default)));

        ConflictCode(await controller.Refresh(stored.Id, request, default)).Should().Be("conflict");

        ctx.ChangeTracker.Clear();
        JsonSerializer.Serialize(Document(await controller.Get(stored.Id, default))).Should().Be(before);
    }

    [Fact]
    public async Task Refresh_requires_a_later_capture_and_valid_tokens()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var stored = await StoreCapturedPlanAsync(ctx);
        var controller = CreateController(ctx, financialViewer: true);
        var request = RefreshRequest(stored);
        ProjectionsController.RefreshProjectionRequest[] invalid =
        [
            request with { SeededAt = stored.SeededAt },
            request with { SeededAt = stored.SeededAt.AddDays(-1) },
            request with { SeededAt = null },
            request with { SeededAt = DateTime.SpecifyKind(stored.SeededAt.AddDays(1), DateTimeKind.Unspecified) },
            request with { ExpectedUpdatedAt = null },
        ];

        foreach (var attempt in invalid)
            (await controller.Refresh(stored.Id, attempt, default)).Should().BeOfType<BadRequestObjectResult>();
    }

    [Fact]
    public async Task Refresh_rejects_incomplete_content_and_retired_ids()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var stored = await StoreCapturedPlanAsync(ctx);
        var controller = CreateController(ctx, financialViewer: true);
        var noSalary = RefreshRequest(stored);
        noSalary.Content.Appointments.Single().MonthlySalary = null;
        var retired = RefreshRequest(stored);
        retired.Content.Appointments.Single().Id = 5;

        (await controller.Refresh(stored.Id, noSalary, default)).Should().BeOfType<BadRequestObjectResult>();
        (await controller.Refresh(stored.Id, retired, default)).Should().BeOfType<BadRequestObjectResult>();
    }

    [Fact]
    public async Task Unrelated_user_cannot_refresh()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var stored = await StoreCapturedPlanAsync(ctx);

        (await CreateController(ctx, employeeId: "999").Refresh(stored.Id, RefreshRequest(stored), default))
            .Should().BeOfType<ForbidResult>();
    }

    [Fact]
    public async Task Save_after_refresh_reports_snapshot_changed()
    {
        using var ctx = TestDbContextFactory.CreateInMemory();
        var stored = await StoreCapturedPlanAsync(ctx);
        var controller = CreateController(ctx, financialViewer: true);
        var openInAnotherTab = Draft(stored);
        await controller.Refresh(stored.Id, RefreshRequest(stored), default);

        ConflictCode(await controller.Save(stored.Id, openInAnotherTab, default)).Should().Be("snapshotChanged");
    }
}
