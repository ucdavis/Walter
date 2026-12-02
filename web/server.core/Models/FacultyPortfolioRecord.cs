using System.Text.Json.Serialization;

namespace server.core.Models;

/// <summary>
/// Maps output from usp_GetFacultyDeptPortfolio stored procedure.
/// </summary>
public sealed class FacultyPortfolioRecord : INicknamedRow
{
    [JsonPropertyName("awardNumber")]
    public string? AwardNumber { get; set; }

    [JsonPropertyName("awardName")]
    public string? AwardName { get; set; }

    [JsonPropertyName("awardStartDate")]
    public DateTime? AwardStartDate { get; set; }

    [JsonPropertyName("awardEndDate")]
    public DateTime? AwardEndDate { get; set; }

    [JsonPropertyName("projectStartDate")]
    public DateTime? ProjectStartDate { get; set; }

    [JsonPropertyName("projectEndDate")]
    public DateTime? ProjectEndDate { get; set; }

    [JsonPropertyName("projectNumber")]
    public string ProjectNumber { get; set; } = "";

    [JsonPropertyName("projectName")]
    public string? ProjectName { get; set; }

    [JsonPropertyName("projectType")]
    public string? ProjectType { get; set; }

    [JsonPropertyName("displayName")]
    public string DisplayName
    {
        get
        {
            var projectName = ProjectName ?? "";
            return string.IsNullOrEmpty(ProjectNumber)
                ? projectName.Trim()
                : projectName.Replace(ProjectNumber, "").Trim();
        }
    }

    [JsonPropertyName("projectOwningOrgCode")]
    public string? ProjectOwningOrgCode { get; set; }

    [JsonPropertyName("projectOwningOrg")]
    public string? ProjectOwningOrg { get; set; }

    [JsonPropertyName("projectStatusCode")]
    public string? ProjectStatus { get; set; }

    [JsonPropertyName("taskNum")]
    public string? TaskNum { get; set; }

    [JsonPropertyName("taskName")]
    public string? TaskName { get; set; }

    [JsonPropertyName("taskStatus")]
    public string? TaskStatus { get; set; }

    [JsonPropertyName("pm")]
    public string? Pm { get; set; }

    [JsonPropertyName("pa")]
    public string? Pa { get; set; }

    [JsonPropertyName("pi")]
    public string? Pi { get; set; }

    [JsonPropertyName("copi")]
    public string? Copi { get; set; }

    [JsonPropertyName("expenditureCategoryName")]
    public string? ExpenditureCategoryName { get; set; }

    [JsonPropertyName("fundCode")]
    public string? FundCode { get; set; }

    [JsonPropertyName("fundDesc")]
    public string? FundDesc { get; set; }

    [JsonPropertyName("purposeCode")]
    public string? PurposeCode { get; set; }

    [JsonPropertyName("purposeDesc")]
    public string? PurposeDesc { get; set; }

    [JsonPropertyName("programCode")]
    public string? ProgramCode { get; set; }

    [JsonPropertyName("programDesc")]
    public string? ProgramDesc { get; set; }

    [JsonPropertyName("activityCode")]
    public string? ActivityCode { get; set; }

    [JsonPropertyName("activityDesc")]
    public string? ActivityDesc { get; set; }

    [JsonPropertyName("ppmBudget")]
    public decimal PpmBudget { get; set; }

    [JsonPropertyName("ppmCommitments")]
    public decimal PpmCommitments { get; set; }

    [JsonPropertyName("ppmExpenses")]
    public decimal PpmExpenses { get; set; }

    [JsonPropertyName("ppmBudBal")]
    public decimal PpmBudBal { get; set; }

    [JsonPropertyName("awardStatus")]
    public string? AwardStatus { get; set; }

    [JsonPropertyName("awardType")]
    public string? AwardType { get; set; }

    [JsonPropertyName("awardCloseDate")]
    public DateTime? AwardCloseDate { get; set; }

    [JsonPropertyName("awardPi")]
    public string? AwardPi { get; set; }

    [JsonPropertyName("billingCycle")]
    public string? BillingCycle { get; set; }

    [JsonPropertyName("projectBurdenScheduleBase")]
    public string? ProjectBurdenScheduleBase { get; set; }

    [JsonPropertyName("projectBurdenCostRate")]
    public string? ProjectBurdenCostRate { get; set; }

    [JsonPropertyName("costShareRequiredBySponsor")]
    public string? CostShareRequiredBySponsor { get; set; }

    [JsonPropertyName("grantAdministrator")]
    public string? GrantAdministrator { get; set; }

    [JsonPropertyName("postReportingPeriod")]
    public string? PostReportingPeriod { get; set; }

    [JsonPropertyName("primarySponsorName")]
    public string? PrimarySponsorName { get; set; }

    [JsonPropertyName("projectFund")]
    public string? ProjectFund { get; set; }

    [JsonPropertyName("contractAdministrator")]
    public string? ContractAdministrator { get; set; }

    [JsonPropertyName("sponsorAwardNumber")]
    public string? SponsorAwardNumber { get; set; }

    [JsonPropertyName("flowThroughFundsPrimarySponsor")]
    public string? FlowThroughFundsPrimarySponsor { get; set; }

    [JsonPropertyName("flowThroughFundsReferenceAwardName")]
    public string? FlowThroughFundsReferenceAwardName { get; set; }

    [JsonPropertyName("flowThroughFundsStartDate")]
    public DateTime? FlowThroughFundsStartDate { get; set; }

    [JsonPropertyName("flowThroughFundsEndDate")]
    public DateTime? FlowThroughFundsEndDate { get; set; }

    [JsonPropertyName("flowThroughFundsAmount")]
    public string? FlowThroughFundsAmount { get; set; }

    [JsonPropertyName("glBeginningBalance")]
    public decimal? GlBeginningBalance { get; set; }

    [JsonPropertyName("glRevenue")]
    public decimal? GlRevenue { get; set; }

    [JsonPropertyName("glExpenses")]
    public decimal? GlExpenses { get; set; }

    // Consolidated financial fields: always use PPM (Faculty Department Portfolio Report).

    [JsonPropertyName("budget")]
    public decimal Budget => PpmBudget;

    [JsonPropertyName("expenses")]
    public decimal Expenses => PpmExpenses;

    [JsonPropertyName("commitments")]
    public decimal Commitments => PpmCommitments;

    [JsonPropertyName("balance")]
    public decimal Balance => PpmBudBal;

    /// <summary>
    /// Project Manager employee ID (from Financial Service API).
    /// </summary>
    [JsonPropertyName("pmEmployeeId")]
    public string? PmEmployeeId { get; set; }

    /// <summary>
    /// Display name of the employee whose dashboard this record is being fetched for,
    /// resolved from PPM team-member data rather than the faculty dept report.
    /// </summary>
    [JsonPropertyName("ownerName")]
    public string? OwnerName { get; set; }

    /// <summary>Shared project nickname from the app database; null when none is set.</summary>
    [JsonPropertyName("projectNickname")]
    public string? ProjectNickname { get; set; }

    /// <summary>Shared nickname for this row's task; null when none is set.</summary>
    [JsonPropertyName("taskNickname")]
    public string? TaskNickname { get; set; }

    string? INicknamedRow.NicknameTaskNumber => TaskNum;
}
