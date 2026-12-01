using System.Text.Json.Serialization;

namespace server.core.Models;

/// <summary>POST body for the staffing list: exactly one of the two selectors is non-empty.</summary>
public sealed class StaffingListQuery
{
    public string[]? FinancialDepartments { get; set; }
    public string[]? EmployeeIds { get; set; }
}

/// <summary>One employee typeahead option.</summary>
public sealed class StaffingEmployeeOption
{
    [JsonPropertyName("employeeId")] public string EmployeeId { get; set; } = "";
    [JsonPropertyName("name")] public string Name { get; set; } = "";
}
