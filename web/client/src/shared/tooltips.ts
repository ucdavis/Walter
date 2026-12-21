export const tooltipDefinitions = {
  awardCloseDate:
    'Final closeout date after which charges can no longer be posted to the award.',
  balance: 'Balance is your total budget minus expenses and commitments',
  billingCycle: 'How often the system is set to generate sponsor billing.',
  burdenScheduleRate:
    'Indirect cost rate setup used to calculate burden on eligible expenses.',
  burdenStructure:
    'Rule set that determines which costs receive indirect cost charges and how they are calculated.',
  cbr: 'Monthly composite benefit rate cost, including fringe/benefit burden.',
  chartStringLabel:
    'Labels are saved and displayed for the combination of Display Fields within the Financial Department(s) shown here. NOTE: All users will see the label for the combination of fields.',
  commitment:
    'Commitment / Encumbrance are funds set aside when a requisition is fully approved; it is automatically released when the associated purchase order is created (or when an approved requisition is canceled before PO creation).',
  contractAdministrator:
    'Research admin contact for invoicing, contract, and sponsor-facing award matters.',
  costShareRequiredBySponsor:
    'Indicates whether the sponsor requires the university to contribute part of the project cost.',
  distributionPercent:
    "Distribution percent shows what share of the position's effort and pay is charged to this funding line.",
  endingBalanceSign:
    'Negative (red) amounts indicate overdrafts. This report reverses the sign convention used in Aggie Enterprise GL Summary Balance reports.',
  endingWithinThreeMonths: 'Ending within 3 months',
  expenditureCategory:
    'High-level grouping of costs, such as labor, travel, or supplier costs.',
  failedToSaveLabel: 'Failed to save label',
  fte: 'Full-Time Equivalent (FTE) equals one employee working 100% time.',
  fundingEntryEnd: 'Funding Entry From UC Path End',
  fundingEntryStart: 'Funding Entry From UC Path Start',
  grantAdministrator:
    'Research admin contact for award setup and ongoing award administration.',
  minimizeFundingSummary:
    'Minimize funding warnings beside the plan name. You can reopen the summary there.',
  monthlyCbr:
    'Monthly composite benefit rate cost, including fringe/benefit burden.',
  openDepartmentDetails: 'Open department details',
  plannedSourceType:
    'Internal uses one shared balance for all spending. Sponsored uses separate category budgets, including salary and fringe.',
  postReportingPeriod:
    'Number of days after the award end date allowed for reporting and closeout activity.',
  projectBurndown:
    "Choose a timeline to view the project's remaining budget, including the current month and three, six, or twelve months of actuals (History), which also set the spending average used for non-personnel projections. Use the toggles to view All Expenses, Personnel, or Non-Personnel.",
  projectionAppointmentDetails: 'View appointment details and editing options',
  projectionCategoryBudgets:
    'Salary and fringe have separate budgets. An overall source surplus does not cover a shortfall in either category. Starting available includes budget adjustments made in this plan. These changes do not update financial-system budgets.',
  projectWorkbook:
    'Download an Excel workbook with the full project breakdown and all current and future personnel funding. Table filters do not affect the export.',
  projectWorkbookError:
    'Personnel could not be loaded. Retry personnel to enable the workbook export.',
  projectWorkbookLoading:
    'The Excel workbook will be available once Walter confirms your sign-in and finishes loading personnel.',
  reconciliationDiscrepancy: 'GL/PPM reconciliation discrepancy',
  selectFinancialDepartmentFirst: 'Select a financial department first',
  selectSingleDepartmentToLabel:
    'Display Financial Department or select a single financial department to add labels',
  showFundingSummary:
    'Show funding shortfalls and positions that are not funded at exactly 100%.',
  staffingAnnualCbr:
    'Annual benefit cost, calculated for each position as annual salary multiplied by its composite benefit rate (CBR).',
  staffingAppropriationsOngoing:
    'Ongoing appropriations to the selected departments. Includes accounts 775B00 and 775B05.',
  staffingMonthlyRate:
    'Monthly salary rate before applying the position’s FTE. Annual salary is this rate multiplied by FTE and 12.',
  staffingPayPercent:
    'Share of the position’s pay charged to this fund. The full distribution, including funding outside the selected departments, should total 100%.',
  staffingWhatIfAmount:
    'Annual salary and benefit cost charged to this fund using the what-if percentage.',
  staffingWhatIfPercent:
    'Try a different share of pay for this fund. What-if changes are saved for your account and do not update payroll funding.',
  taskBreakdown:
    'Summary of how project costs are organized by financial coding segments.',
  totalBalance:
    'Total remaining balance (budget minus expenses and commitments) across all active and expired projects. Closed projects are excluded.',
  totalBudget:
    'Total PPM budget across all active and expired projects. Closed projects are excluded.',
  viewChartStringInFinjector: 'View chart string in Finjector',
  viewPiProjections: 'View projections',
  viewPiProjects: 'View projects',
} as const;

export type TooltipDefinitionKey = keyof typeof tooltipDefinitions;

export function projectionHistoryTooltip(months: number) {
  return `Spending history: ${months} months`;
}

export function projectionCategoryShortfallTooltip({
  firstMonth,
  missingBudget,
  recoveredMonth,
}: {
  firstMonth: string;
  missingBudget: boolean;
  recoveredMonth: string | null;
}) {
  return `${missingBudget ? 'No budget recorded' : 'First shortfall'} · ${firstMonth}${
    recoveredMonth
      ? `. Recovers in ${recoveredMonth} and stays within budget through plan end.`
      : ''
  }`;
}

export function projectionExpenseSourceTooltip(
  label: string,
  identity: string
) {
  return `Open funding source overview: ${label} · ${identity}`;
}
