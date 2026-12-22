import type { CellValue, Workbook } from 'exceljs';
import {
  addDetail,
  addSheet,
  amount,
  band,
  block,
  calendarDate,
  colors,
  dateFormat,
  firstDataRow,
  label,
  percent,
  sheetLink,
} from '@/lib/excel/sheets.ts';
import { FUNDING_INFO_UNAVAILABLE } from '@/lib/fundingInfo.ts';
import {
  aggregateByPosition,
  countIncompletePeople,
  currentFundingTotals,
  filledPositions,
  fundingStatus,
  incompleteFundingNote,
  type AggregatedDistribution,
  type AggregatedPosition,
} from '@/lib/projectPersonnel.ts';
import type { PersonnelRecord } from '@/queries/personnel.ts';

const employee = { name: 'Employee', width: 30 };
const position = { name: 'Position', width: 17 };
const positionKey = { name: 'Position key', width: 16 };
const projectColumn = { name: 'Project', width: 18 };
const info = { name: 'Funding information', width: 36 };
const dates = (name: string) => ({ format: dateFormat, name, width: 18 });
const projectAmounts = [
  amount('Project salary'),
  amount('Project CBR'),
  amount('Project total'),
];

function calculated(formula: string, result: number | null) {
  return result === null ? null : { formula, result };
}

function personnelRow(
  person: AggregatedPosition,
  key: string,
  row: number,
  project: string
) {
  const totals = currentFundingTotals([person]);
  const missing = person.distributions.some(
    (entry) => entry.record.isFuture === person.isFutureOnly && entry.incomplete
  );
  const currentAmount = (source: string, result: number | null) =>
    person.isFutureOnly
      ? null
      : calculated(
          `SUMIFS(FundingLines[${source}],FundingLines[Position key],C${row},FundingLines[Timing],"Current")`,
          result
        );
  return [
    person.name,
    person.positionNumber,
    key,
    person.isFutureOnly ? 'Future only' : 'Current',
    currentAmount('Project salary', totals.monthlyRate),
    currentAmount('Project CBR', totals.monthlyFringe),
    currentAmount('Project total', totals.monthlyTotal),
    person.fte,
    person.jobCode,
    person.positionDescription,
    calendarDate(person.jobEffectiveDate),
    calendarDate(person.jobEndDate),
    person.monthlyRate,
    person.monthlyFringe,
    calculated(`M${row}+N${row}`, person.monthlyTotal),
    project,
    !missing
      ? ''
      : person.isFutureOnly
        ? 'Incomplete future funding'
        : totals.monthlyRate === null
          ? FUNDING_INFO_UNAVAILABLE
          : 'Partial current funding',
  ];
}

function fundingRow(entry: AggregatedDistribution, key: string, row: number) {
  const { cbrRate, distributionPercent, record, salaryAtFte } = entry;
  const share = distributionPercent === null ? null : distributionPercent / 100;
  // Keep the combined earn-code mix when the user changes a distribution.
  const distributed = (
    formula: string,
    rate: number | null,
    result: number | null
  ) => {
    if (rate !== null) {
      return calculated(formula, result);
    }
    return result !== null && share
      ? calculated(`G${row}*(${result}/${share})`, result)
      : result;
  };
  return [
    record.name,
    record.positionNumber,
    record.isFuture ? 'Future' : 'Current',
    entry.task,
    calendarDate(record.fundingEffectiveDate),
    calendarDate(record.fundingEndDate),
    share,
    distributed(`G${row}*K${row}`, salaryAtFte, entry.monthlyRate),
    distributed(`H${row}*L${row}`, cbrRate, entry.monthlyFringe),
    calculated(`H${row}+I${row}`, entry.monthlyTotal),
    salaryAtFte,
    cbrRate,
    fundingStatus(entry),
    record.projectId,
    key,
    record.accountCode ?? null,
  ];
}

export function addPersonnel(
  book: Workbook,
  project: string,
  records: PersonnelRecord[]
) {
  const positions = aggregateByPosition(filledPositions(records));
  const people = new Set(
    positions.filter((p) => !p.isFutureOnly).map((p) => p.employeeId)
  ).size;
  const missing = countIncompletePeople(positions);
  const totals = currentFundingTotals(positions);
  const note = !positions.length
    ? 'No personnel were returned for this project.'
    : !people
      ? 'Only future funding is on file. There are no current personnel costs.'
      : totals.monthlyRate === null
        ? 'Funding information is unavailable for all current personnel. Monthly costs are unknown.'
        : missing
          ? incompleteFundingNote(missing)
          : 'Monthly costs include current funding only. Future entries are listed separately on Funding.';

  if (!positions.length) {
    const sheet = addSheet(book, 'Personnel', colors.teal);
    sheet.getColumn(1).width = 22;
    sheet.getColumn(2).width = 74;
    sheet.getRow(1).height = 32;
    sheet.getRow(2).height = 38;
    block(sheet, 'A1', sheetLink('Overview'), { background: colors.gold });
    block(sheet, 'B1', 'Personnel', { ...band, size: 15 });
    block(sheet, 'A2', project, label);
    block(sheet, 'B2', note);
  } else {
    const personnel: CellValue[][] = [];
    const funding: CellValue[][] = [];
    positions.forEach((person, index) => {
      // A workbook-local key survives sorting and duplicate names without storing employee IDs.
      const key = `P${String(index + 1).padStart(3, '0')}`;
      personnel.push(personnelRow(person, key, firstDataRow + index, project));
      for (const entry of person.distributions) {
        funding.push(fundingRow(entry, key, firstDataRow + funding.length));
      }
    });

    addDetail(book, {
      columns: [
        employee,
        position,
        positionKey,
        { name: 'Timing', width: 16 },
        ...projectAmounts,
        { format: percent, name: 'FTE', width: 13 },
        { name: 'Job code', width: 14 },
        { name: 'Job title', width: 35 },
        dates('Job start'),
        dates('Job end'),
        amount('Job salary', false),
        amount('Job CBR', false),
        amount('Job total', false),
        projectColumn,
        info,
      ],
      name: 'Personnel',
      note: `One row per position. Project costs are monthly. Job costs show full pay at FTE. CBR is the composite benefit rate.\n${note}`,
      project,
      rows: personnel,
      tabColor: colors.teal,
      table: 'PositionCosts',
    });
    addDetail(book, {
      columns: [
        employee,
        position,
        { name: 'Timing', width: 14 },
        { name: 'Task', width: 14 },
        dates('Funding start'),
        dates('Funding end'),
        {
          editable: (row) => {
            const benefits = row.getCell('I');
            return Boolean(
              row.getCell('H').formula &&
                (benefits.value === null || benefits.formula)
            );
          },
          format: percent,
          name: 'Distribution',
          width: 18,
        },
        ...projectAmounts,
        amount('Salary at FTE', false),
        { format: percent, name: 'CBR rate', width: 15 },
        info,
        projectColumn,
        positionKey,
        { name: 'Account code', width: 27 },
      ],
      name: 'Funding',
      note: 'Edit the gold Distribution cells to model monthly costs. Changes stay in this file.\nFilter Timing to Current to match Personnel. Blank amounts are unavailable. Partial totals include known amounts only.',
      project,
      rows: funding,
      tabColor: colors.teal,
      table: 'FundingLines',
    });
  }

  const monthly = (column: string, result: number | null) =>
    people ? calculated(`SUM(PositionCosts[${column}])`, result) : 0;
  return {
    fringe: monthly('Project CBR', totals.monthlyFringe),
    missing,
    note,
    people,
    salary: monthly('Project salary', totals.monthlyRate),
    total: monthly('Project total', totals.monthlyTotal),
  };
}
