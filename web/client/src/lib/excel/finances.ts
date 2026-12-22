import type { Workbook } from 'exceljs';
import {
  buildCategoryRows,
  buildTaskCategoryRows,
  buildTaskRows,
  type TaskBreakdownRow,
} from '@/lib/projectBreakdown.ts';
import type { ProjectSummary } from '@/lib/projectSummary.ts';
import type { ProjectRecord } from '@/queries/project.ts';
import { addDetail, amount } from '@/lib/excel/sheets.ts';

const financialColumns = ['Budget', 'Expenses', 'Commitments', 'Balance'].map(
  (name) => amount(name)
);
const category = { name: 'Expenditure category', width: 36 };
const taskColumns = [
  { name: 'Task', width: 18 },
  { name: 'Task nickname', width: 26 },
  { name: 'Task name', width: 36 },
  { name: 'Status', width: 16 },
];
const chartColumns = [
  { name: 'Dept code', width: 17 },
  { name: 'Financial department', width: 36 },
  { name: 'Fund', width: 15 },
  { name: 'Fund description', width: 36 },
  { name: 'Program', width: 15 },
  { name: 'Program description', width: 32 },
  { name: 'Activity', width: 15 },
  { name: 'Activity description', width: 32 },
  { name: 'Purpose', width: 15 },
  { name: 'Purpose description', width: 32 },
];

function amounts(
  row: Pick<TaskBreakdownRow, 'budget' | 'expenses' | 'commitments' | 'balance'>
) {
  // Use the reported PPM balance, including any source adjustments.
  return [row.budget, row.expenses, row.commitments, row.balance];
}

function task(row: TaskBreakdownRow) {
  return [row.taskNum, row.taskNickname, row.taskName, row.taskStatus];
}

function chart(row: TaskBreakdownRow) {
  return [
    row.financialDepartmentCode,
    row.financialDepartment,
    row.fundCode,
    row.fundDesc,
    row.programCode,
    row.programDesc,
    row.activityCode,
    row.activityDesc,
    row.purposeCode,
    row.purposeDesc,
  ];
}

export function addFinances(
  book: Workbook,
  summary: ProjectSummary,
  records: ProjectRecord[]
) {
  const { isCapital, isInternal, projectNumber: project } = summary;
  const showTasks = isInternal || isCapital;
  const categoryNote = isInternal
    ? 'Internal project budgets may sit in one category. Check Tasks for balances across categories.'
    : 'Balances include commitments. Filters change the visible total only.';

  if (showTasks) {
    addDetail(book, {
      columns: [...taskColumns, ...financialColumns, ...chartColumns],
      name: 'Tasks',
      note: 'One row per task and chart string. Includes closed and zero-balance tasks.',
      project,
      rows: buildTaskRows(records, { byPurpose: true }).map((row) => [
        ...task(row),
        ...amounts(row),
        ...chart(row),
      ]),
      table: 'ProjectTasks',
    });
  }

  addDetail(book, {
    columns: [category, ...financialColumns],
    name: 'Expenditure Categories',
    note: categoryNote,
    project,
    rows: buildCategoryRows(records).map((row) => [
      row.expenditureCategoryName || 'Uncategorized',
      ...amounts(row),
    ]),
    table: 'ProjectCategories',
  });

  if (showTasks) {
    addDetail(book, {
      columns: [...taskColumns, category, ...financialColumns, ...chartColumns],
      name: 'Task Categories',
      note: categoryNote,
      project,
      rows: buildTaskCategoryRows(records).map((row) => [
        ...task(row),
        row.expenditureCategoryName || 'Uncategorized',
        ...amounts(row),
        ...chart(row),
      ]),
      table: 'TaskCategories',
    });
  }
}
