using server.core.Domain;

namespace server.core.Data;

/// <summary>Local sign-in choices with stable user IDs so saved plans retain their owners across restarts.</summary>
public sealed record DemoLogin(Guid UserId, string Option, string Label, string Name,
    string Kerberos, string IamId, string EmployeeId, params string[] Roles)
{
    public string Email => $"{Kerberos}@example.invalid";

    public static readonly DemoLogin Pi = new(new("d3000000-0000-4000-8000-000000000001"),
        "demo-pi", "Principal investigator", "Professor Ada Example", "ada.example", "DEMO000001", "DEMO0001",
        Role.Names.AssistantUser);

    public static readonly DemoLogin Pm = new(new("d3000000-0000-4000-8000-000000000002"),
        "demo-pm", "Project manager", "Pat Demo", "pat.demo", "DEMO000002", "DEMO0002", Role.Names.ProjectManager);

    public static readonly DemoLogin Viewer = new(new("d3000000-0000-4000-8000-000000000101"),
        "demo-viewer", "Report viewer", "Taylor Sample", "taylor.sample", "DEMO000101", "DEMO0101",
        Role.Names.FinancialViewer, Role.Names.AccrualViewer, Role.Names.DepartmentViewer);

    public static IReadOnlyList<DemoLogin> All { get; } = [Pi, Pm, Viewer];
}
