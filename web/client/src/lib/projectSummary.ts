import type { ProjectRecord } from '@/queries/project.ts';

export interface ProjectTotals {
  balance: number;
  budget: number;
  encumbrance: number;
  expense: number;
}

export interface ProjectSummary {
  awardCloseDate: string | null;
  awardEndDate: string | null;
  awardName: string | null;
  awardNumber: string | null;
  awardPi: string | null;
  awardStartDate: string | null;
  awardStatus: string | null;
  awardType: string | null;
  billingCycle: string | null;
  contractAdministrator: string | null;
  copi: string | null;
  costShareRequiredBySponsor: string | null;
  displayName: string;
  flowThroughFundsAmount: string | null;
  flowThroughFundsEndDate: string | null;
  flowThroughFundsPrimarySponsor: string | null;
  flowThroughFundsReferenceAwardName: string | null;
  flowThroughFundsStartDate: string | null;
  grantAdministrator: string | null;
  internalFundedProject: string | null;
  /** PPM type Capital or Fabrication: multi-task like internal, category budgets like sponsored. */
  isCapital: boolean;
  isInternal: boolean;
  pa: string | null;
  pi: string | null;
  pm: string | null;
  pmEmployeeId: string | null;
  postReportingPeriod: string | null;
  primarySponsorName: string | null;
  projectBurdenCostRate: string | null;
  projectBurdenScheduleBase: string | null;
  projectEndDate: string | null;
  projectFund: string | null;
  /** Shared nickname attached by the server; absent when none is set. */
  projectNickname?: string | null;
  projectNumber: string;
  projectOwningOrgCode: string | null;
  projectStartDate: string | null;
  projectStatusCode: string | null;
  sponsorAwardNumber: string | null;
  taskNum: string | null;
  totals: ProjectTotals;
}

type DateKey =
  | 'awardStartDate'
  | 'awardEndDate'
  | 'projectStartDate'
  | 'projectEndDate';

const DEFAULT_SUMMARY_NAME = 'All Projects Dashboard';
const DEFAULT_SUMMARY_NUMBER = 'MULTIPLE';

export const aggregateTotals = (records: ProjectRecord[]): ProjectTotals => {
  let balanceCents = 0;
  let budgetCents = 0;
  let committedCents = 0;
  let expenseCents = 0;

  for (const record of records) {
    balanceCents += Math.round(record.balance * 100);
    budgetCents += Math.round(record.budget * 100);
    committedCents += Math.round(record.commitments * 100);
    expenseCents += Math.round(record.expenses * 100);
  }

  return {
    balance: balanceCents / 100,
    budget: budgetCents / 100,
    encumbrance: committedCents / 100,
    expense: expenseCents / 100,
  };
};

const pickDate = (
  records: ProjectRecord[],
  key: DateKey,
  sortFn: (current: string, candidate: string) => string
) => {
  let resolved: string | null = null;

  for (const record of records) {
    const value = record[key];
    if (!value) {
      continue;
    }

    resolved = !resolved ? value : sortFn(resolved, value);
  }

  return resolved;
};

const findEarliestDate = (records: ProjectRecord[], key: DateKey) =>
  pickDate(records, key, (current, candidate) =>
    candidate < current ? candidate : current
  );

const findLatestDate = (records: ProjectRecord[], key: DateKey) =>
  pickDate(records, key, (current, candidate) =>
    candidate > current ? candidate : current
  );

export const summarizeAllProjects = (
  records: ProjectRecord[]
): ProjectSummary => {
  const totals = aggregateTotals(records);
  return {
    awardCloseDate: null,
    awardEndDate: findLatestDate(records, 'awardEndDate'),
    awardName: null,
    awardNumber: null,
    awardPi: null,
    awardStartDate: findEarliestDate(records, 'awardStartDate'),
    awardStatus: null,
    awardType: null,
    billingCycle: null,
    contractAdministrator: null,
    copi: null,
    costShareRequiredBySponsor: null,
    displayName: DEFAULT_SUMMARY_NAME,
    flowThroughFundsAmount: null,
    flowThroughFundsEndDate: null,
    flowThroughFundsPrimarySponsor: null,
    flowThroughFundsReferenceAwardName: null,
    flowThroughFundsStartDate: null,
    grantAdministrator: null,
    internalFundedProject: null,
    isCapital: false,
    isInternal: false,
    pa: null,
    pi: 'Multiple',
    pm: 'Multiple',
    pmEmployeeId: null,
    postReportingPeriod: null,
    primarySponsorName: null,
    projectBurdenCostRate: null,
    projectBurdenScheduleBase: null,
    projectEndDate: findLatestDate(records, 'projectEndDate'),
    projectFund: null,
    projectNumber: DEFAULT_SUMMARY_NUMBER,
    projectOwningOrgCode: null,
    projectStartDate: findEarliestDate(records, 'projectStartDate'),
    projectStatusCode: 'ACTIVE',
    sponsorAwardNumber: null,
    taskNum: null,
    totals,
  };
};

export const summarizeProjectByNumber = (
  records: ProjectRecord[],
  projectNumber: string
): ProjectSummary | null => {
  const filtered = records.filter(
    (record) => record.projectNumber === projectNumber
  );

  if (!filtered.length) {
    return null;
  }

  const totals = aggregateTotals(filtered);
  const first = filtered[0];

  return {
    awardCloseDate: first.awardCloseDate,
    awardEndDate: findLatestDate(filtered, 'awardEndDate'),
    awardName: first.awardName,
    awardNumber: first.awardNumber,
    awardPi: first.awardPi,
    awardStartDate: findEarliestDate(filtered, 'awardStartDate'),
    awardStatus: first.awardStatus,
    awardType: first.awardType,
    billingCycle: first.billingCycle,
    contractAdministrator: first.contractAdministrator,
    copi: first.copi,
    costShareRequiredBySponsor: first.costShareRequiredBySponsor,
    displayName: first.displayName,
    flowThroughFundsAmount: first.flowThroughFundsAmount,
    flowThroughFundsEndDate: first.flowThroughFundsEndDate,
    flowThroughFundsPrimarySponsor: first.flowThroughFundsPrimarySponsor,
    flowThroughFundsReferenceAwardName:
      first.flowThroughFundsReferenceAwardName,
    flowThroughFundsStartDate: first.flowThroughFundsStartDate,
    grantAdministrator: first.grantAdministrator,
    internalFundedProject: first.projectType
      ? first.projectType === 'Internal'
        ? 'Yes'
        : 'No'
      : null,
    isCapital:
      first.projectType === 'Capital' || first.projectType === 'Fabrication',
    isInternal: first.projectType === 'Internal',
    pa: first.pa,
    pi: first.pi,
    pm: first.pm,
    pmEmployeeId: first.pmEmployeeId,
    postReportingPeriod: first.postReportingPeriod,
    primarySponsorName: first.primarySponsorName,
    projectBurdenCostRate: first.projectBurdenCostRate,
    projectBurdenScheduleBase: first.projectBurdenScheduleBase,
    projectEndDate: findLatestDate(filtered, 'projectEndDate'),
    projectFund: first.projectFund,
    projectNickname: first.projectNickname ?? null,
    projectNumber: first.projectNumber,
    projectOwningOrgCode: first.projectOwningOrgCode,
    projectStartDate: findEarliestDate(filtered, 'projectStartDate'),
    projectStatusCode: first.projectStatusCode,
    sponsorAwardNumber: first.sponsorAwardNumber,
    taskNum: first.taskNum,
    totals,
  };
};
