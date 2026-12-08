using FluentAssertions;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Options;
using server.core.Services;

namespace server.tests.Integration;

[Trait("Category", "SqlServer")]
public sealed class ProjectSearchSqlServerTests(ProjectionSqlServerFixture sql)
    : IClassFixture<ProjectionSqlServerFixture>, IAsyncLifetime
{
    [ProjectionSqlServerTheory]
    [InlineData("Soil%carbon", "SOIL CARBON")]
    [InlineData("K30", "K30")]
    public async Task Search_returns_only_projects_the_project_page_can_open(string fuzzyQuery, string exactQuery)
    {
        var service = new DatamartService(Options.Create(new DatamartOptions { ConnectionString = sql.ConnectionString }));

        var results = await service.SearchProjectsAsync(fuzzyQuery, exactQuery);

        results.Select(r => r.ProjectNumber).Should().Equal("K30ACTIVE1");
    }

    public async Task InitializeAsync()
    {
        if (string.IsNullOrEmpty(sql.ConnectionString)) return;
        await ExecuteAsync("DROP TABLE IF EXISTS dbo.PpmProjects, dbo.FacultyDeptPortfolio;");
        foreach (var table in new[] { "PpmProjects.sql", "FacultyDeptPortfolio.sql" })
        {
            var script = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Sql", table));
            foreach (var batch in script.Split("\nGO", StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                await ExecuteAsync(batch);
        }
        await ExecuteAsync("""
            INSERT dbo.PpmProjects (ProjectNumber, Name, ProjectStartDate, ProjectEndDate, ProjectStatus, ProjectStatusCode,
                ProjectOrganizationName, BusinessUnitName, LegalEntityName, LegalEntityCode, ProjectTypeName, ProjectCategory,
                LastUpdateDateTime, LastUpdateUserId, GlPostingEntityCode, GlPostingDepartmentCode, GlPostingProjectCode)
            SELECT v.ProjectNumber, v.Name, '2030-01-01', '2031-01-01', v.Status, v.Status,
                'Org', 'BU', 'Entity', '3110', 'Type', 'SPONSORED', '2030-01-01', 'test', '3110', 'ADNO001', v.ProjectNumber
            FROM (VALUES
                ('K30ACTIVE1', 'Soil carbon active', 'ACTIVE'),
                ('K30CLOSED1', 'Soil carbon closed', 'CLOSED'),
                ('K30NOPORT1', 'Soil carbon without portfolio rows', 'ACTIVE')) v (ProjectNumber, Name, Status);

            INSERT dbo.FacultyDeptPortfolio (ProjectNumber, ProjectStatus)
            VALUES ('K30ACTIVE1', 'ACTIVE'), ('K30CLOSED1', 'CLOSED');
            """);
    }

    public Task DisposeAsync() => Task.CompletedTask;

    private async Task ExecuteAsync(string commandText)
    {
        await using var connection = new SqlConnection(sql.ConnectionString);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = commandText;
        await command.ExecuteNonQueryAsync();
    }
}
