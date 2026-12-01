namespace server.core.Services;

public static class SqlLike
{
    /// <summary>Escapes LIKE wildcards with a backslash; pair with <c>ESCAPE '\'</c> so user text matches literally.</summary>
    public static string Escape(string value) =>
        value.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_").Replace("[", @"\[");
}
