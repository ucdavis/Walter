using FluentAssertions;
using Microsoft.FeatureManagement;
using Server.Tests;
using server.core.Data;
using server.core.Domain;
using server.core.Models;
using server.Services;

namespace server.tests.Services;

public sealed class ProjectNicknameServiceTests
{
    [Fact]
    public async Task Apply_sets_project_and_task_nicknames_on_matching_rows()
    {
        using AppDbContext ctx = Seed();
        var rows = new List<FacultyPortfolioRecord>
        {
            new() { ProjectNumber = "sp001 ", TaskNum = "task01" },
            new() { ProjectNumber = "SP001", TaskNum = "TASK02" },
            new() { ProjectNumber = "SP002", TaskNum = "TASK01" },
        };

        await new ProjectNicknameService(ctx, new FakeFeatureManager(true)).ApplyAsync(rows, CancellationToken.None);

        rows[0].ProjectNickname.Should().Be("Smith startup");
        rows[0].TaskNickname.Should().Be("Field work");
        rows[1].ProjectNickname.Should().Be("Smith startup");
        rows[1].TaskNickname.Should().BeNull();
        rows[2].ProjectNickname.Should().BeNull();
        rows[2].TaskNickname.Should().BeNull();
    }

    [Fact]
    public async Task Apply_leaves_rows_alone_when_feature_is_off()
    {
        using AppDbContext ctx = Seed();
        var rows = new List<ProjectCostRecord> { new() { ProjectNumber = "SP001", TaskNumber = "TASK01" } };

        await new ProjectNicknameService(ctx, new FakeFeatureManager(false)).ApplyAsync(rows, CancellationToken.None);

        rows[0].ProjectNickname.Should().BeNull();
        rows[0].TaskNickname.Should().BeNull();
    }

    [Fact]
    public async Task Get_returns_only_requested_projects()
    {
        using AppDbContext ctx = Seed();
        ctx.ProjectNicknames.Add(new ProjectNickname { ProjectNumber = "SP999", TaskNumber = "", Nickname = "Other" });
        ctx.SaveChanges();

        var map = await new ProjectNicknameService(ctx, new FakeFeatureManager(true))
            .GetAsync(["SP001"], CancellationToken.None);

        map.Keys.Select(k => k.Project).Should().OnlyContain(p => p == "SP001");
    }

    private static AppDbContext Seed()
    {
        var ctx = TestDbContextFactory.CreateInMemory();
        ctx.ProjectNicknames.AddRange(
            new ProjectNickname { ProjectNumber = "SP001", TaskNumber = "", Nickname = "Smith startup" },
            new ProjectNickname { ProjectNumber = "SP001", TaskNumber = "TASK01", Nickname = "Field work" });
        ctx.SaveChanges();
        return ctx;
    }

    private sealed class FakeFeatureManager(bool enabled) : IFeatureManager
    {
        public async IAsyncEnumerable<string> GetFeatureNamesAsync()
        {
            await Task.CompletedTask;
            yield break;
        }

        public Task<bool> IsEnabledAsync(string feature) => Task.FromResult(enabled);

        public Task<bool> IsEnabledAsync<TContext>(string feature, TContext context) => Task.FromResult(enabled);
    }
}
