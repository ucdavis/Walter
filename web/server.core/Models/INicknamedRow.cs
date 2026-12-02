namespace server.core.Models;

/// <summary>A report row that can carry the shared project and task nicknames.</summary>
public interface INicknamedRow
{
    string ProjectNumber { get; }

    /// <summary>Null or blank when the row is not task-level.</summary>
    string? NicknameTaskNumber { get; }

    string? ProjectNickname { set; }

    string? TaskNickname { set; }
}
