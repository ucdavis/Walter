using Microsoft.EntityFrameworkCore;
using Microsoft.FeatureManagement;
using server.core.Data;
using server.core.Models;
using server.Helpers;

namespace server.Services;

/// <summary>
/// Attaches shared project and task nicknames to report rows. Nicknames live in the app
/// database and report rows come from the datamart, so they are joined here, not in SQL.
/// </summary>
public sealed class ProjectNicknameService(AppDbContext db, IFeatureManager features)
{
    /// <summary>
    /// Nicknames for the given projects, keyed by normalized (project, task); task is "" for
    /// the project itself. Empty when the feature is off.
    /// </summary>
    public async Task<IReadOnlyDictionary<(string Project, string Task), string>> GetAsync(
        IEnumerable<string?> projectNumbers, CancellationToken ct)
    {
        var numbers = projectNumbers
            .Select(Normalize)
            .Where(n => n.Length > 0)
            .Distinct()
            .ToList();

        if (numbers.Count == 0 || !await features.IsEnabledAsync(UiFeatureNames.Nicknames))
        {
            return new Dictionary<(string, string), string>();
        }

        return await db.ProjectNicknames
            .AsNoTracking()
            .Where(n => numbers.Contains(n.ProjectNumber))
            .ToDictionaryAsync(n => (n.ProjectNumber, n.TaskNumber), n => n.Nickname, ct);
    }

    /// <summary>Sets ProjectNickname and TaskNickname on each row that has one.</summary>
    public async Task ApplyAsync(IReadOnlyCollection<INicknamedRow> rows, CancellationToken ct)
    {
        var nicknames = await GetAsync(rows.Select(r => r.ProjectNumber), ct);
        if (nicknames.Count == 0)
        {
            return;
        }

        foreach (var row in rows)
        {
            var (projectNickname, taskNickname) = Find(nicknames, row.ProjectNumber, row.NicknameTaskNumber);
            row.ProjectNickname = projectNickname;
            row.TaskNickname = taskNickname;
        }
    }

    public static (string? Project, string? Task) Find(
        IReadOnlyDictionary<(string Project, string Task), string> nicknames,
        string? projectNumber,
        string? taskNumber)
    {
        var project = Normalize(projectNumber);
        var task = Normalize(taskNumber);
        return (
            nicknames.GetValueOrDefault((project, "")),
            task.Length > 0 ? nicknames.GetValueOrDefault((project, task)) : null);
    }

    private static string Normalize(string? value) => (value ?? "").Trim().ToUpperInvariant();
}
