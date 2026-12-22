import { aggregateTotals } from '@/lib/projectSummary.ts';
import type { ProjectRecord } from '@/queries/project.ts';

export interface TaskBreakdownRow {
  activityCode: string;
  activityDesc: string;
  balance: number;
  budget: number;
  commitments: number;
  expenses: number;
  financialDepartment: string;
  financialDepartmentCode: string;
  fundCode: string;
  fundDesc: string;
  programCode: string;
  programDesc: string;
  purposeCode: string;
  purposeDesc: string;
  taskName: string;
  /** Empty when the task has no nickname. */
  taskNickname: string;
  taskNum: string;
  taskStatus: string;
}

export interface ExpenditureCategoryFilters {
  activity?: string;
  dept?: string;
  fund?: string;
  program?: string;
  task?: string;
}

export interface ExpenditureCategoryRow {
  balance: number;
  budget: number;
  commitments: number;
  expenditureCategoryName: string;
  expenses: number;
}

// Keep zero-balance chart strings. Only the workbook splits task rows by purpose.
function groupTaskRecords(
  records: ProjectRecord[],
  { byPurpose = false } = {}
) {
  const groups = new Map<string, ProjectRecord[]>();
  for (const r of records) {
    const purpose = byPurpose ? (r.purposeCode?.trim() ?? '') : '';
    const key = JSON.stringify([
      r.taskNum ?? '',
      r.projectOwningOrgCode ?? '',
      r.fundCode ?? '',
      r.programCode ?? '',
      r.activityCode ?? '',
      purpose,
      byPurpose && !purpose ? (r.purposeDesc ?? '') : '',
    ]);
    const group = groups.get(key);
    if (group) {
      group.push(r);
    } else {
      groups.set(key, [r]);
    }
  }
  return Array.from(groups.values());
}

function taskDetails(r: ProjectRecord) {
  return {
    activityCode: r.activityCode ?? '',
    activityDesc: r.activityDesc,
    financialDepartment: r.projectOwningOrg,
    financialDepartmentCode: r.projectOwningOrgCode ?? '',
    fundCode: r.fundCode ?? '',
    fundDesc: r.fundDesc,
    programCode: r.programCode ?? '',
    programDesc: r.programDesc,
    purposeCode: r.purposeCode ?? '',
    purposeDesc: r.purposeDesc ?? '',
    taskName: r.taskName ?? '',
    taskNickname: r.taskNickname ?? '',
    taskNum: r.taskNum ?? '',
    taskStatus: r.taskStatus,
  };
}

export function buildTaskRows(
  records: ProjectRecord[],
  options?: { byPurpose: boolean }
): TaskBreakdownRow[] {
  return groupTaskRecords(records, options).map((group) => ({
    ...taskDetails(group[0]),
    ...sumAmounts(group),
  }));
}

export function buildTaskCategoryRows(records: ProjectRecord[]) {
  return groupTaskRecords(records, { byPurpose: true }).flatMap((group) =>
    buildCategoryRows(group).map((row) => ({
      ...taskDetails(group[0]),
      ...row,
    }))
  );
}

function sumAmounts(records: ProjectRecord[]) {
  const { balance, budget, encumbrance, expense } = aggregateTotals(records);
  return { balance, budget, commitments: encumbrance, expenses: expense };
}

export function buildCategoryRows(
  records: ProjectRecord[],
  filters: ExpenditureCategoryFilters = {}
): ExpenditureCategoryRow[] {
  const filtered = records.filter((r) => {
    if (filters.task !== undefined && (r.taskNum ?? '') !== filters.task) {
      return false;
    }
    if (filters.fund !== undefined && (r.fundCode ?? '') !== filters.fund) {
      return false;
    }
    if (
      filters.program !== undefined &&
      (r.programCode ?? '') !== filters.program
    ) {
      return false;
    }
    if (
      filters.activity !== undefined &&
      (r.activityCode ?? '') !== filters.activity
    ) {
      return false;
    }
    if (
      filters.dept !== undefined &&
      (r.projectOwningOrgCode ?? '') !== filters.dept
    ) {
      return false;
    }
    return true;
  });

  const groups = new Map<string, ProjectRecord[]>();
  for (const r of filtered) {
    const category = r.expenditureCategoryName ?? '';
    const group = groups.get(category);
    if (group) {
      group.push(r);
    } else {
      groups.set(category, [r]);
    }
  }

  return Array.from(groups, ([expenditureCategoryName, group]) => ({
    expenditureCategoryName,
    ...sumAmounts(group),
  })).sort((a, b) =>
    a.expenditureCategoryName.localeCompare(b.expenditureCategoryName)
  );
}
