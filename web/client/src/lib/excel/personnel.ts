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
import {
  FUNDING_INFO_UNAVAILABLE,
  fundingInfoUnavailableNote,
} from '@/lib/fundingInfo.ts';
import {
  aggregateByPosition,
  countSalaryUnknownPeople,
  filledPositions,
  sumCurrentDistributions,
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

type Cost = 'monthlyRate' | 'monthlyFringe' | 'monthlyTotal';

function personnelRow(
  person: AggregatedPosition,
  key: string,
  row: number,
  project: string
) {
  const current = person.distributions.filter((d) => !d.record.isFuture);
  const available = current.some((d) => !d.salaryUnknown);
  const missing = current.some((d) => d.salaryUnknown);
  const currentAmount = (source: string, field: Cost) =>
    available
      ? {
          formula: `SUMIFS(FundingLines[${source}],FundingLines[Position key],C${row},FundingLines[Timing],"Current")`,
          result: sumCurrentDistributions([person], (d) => d[field]),
        }
      : null;
  return [
    person.name,
    person.positionNumber,
    key,
    person.isFutureOnly ? 'Future only' : 'Current',
    currentAmount('Project salary', 'monthlyRate'),
    currentAmount('Project CBR', 'monthlyFringe'),
    currentAmount('Project total', 'monthlyTotal'),
    person.fte,
    person.jobCode,
    person.positionDescription,
    calendarDate(person.jobEffectiveDate),
    calendarDate(person.jobEndDate),
    person.salaryUnknown ? null : person.monthlyRate,
    person.salaryUnknown ? null : person.monthlyFringe,
    person.salaryUnknown
      ? null
      : { formula: `M${row}+N${row}`, result: person.monthlyTotal },
    project,
    missing && available
      ? 'Partial current funding'
      : missing || person.salaryUnknown
        ? FUNDING_INFO_UNAVAILABLE
        : '',
  ];
}

function fundingRow(entry: AggregatedDistribution, key: string, row: number) {
  const { monthlyFringe, monthlyRate, monthlyTotal, record, salaryUnknown } =
    entry;
  const share = entry.distributionPercent / 100;
  // Keep the combined earn-code mix when the user changes a distribution.
  const basis = share ? monthlyRate / share : record.monthlyRate * record.fte;
  const cbr = monthlyRate
    ? monthlyFringe / monthlyRate
    : record.compositeBenefitRate;
  return [
    record.name,
    record.positionNumber,
    record.isFuture ? 'Future' : 'Current',
    record.task,
    calendarDate(record.fundingEffectiveDate),
    calendarDate(record.fundingEndDate),
    // Unsplit records contain raw pay that Walter cannot attribute. Never write it, even as a formula input.
    salaryUnknown ? null : share,
    salaryUnknown ? null : { formula: `G${row}*K${row}`, result: monthlyRate },
    salaryUnknown
      ? null
      : { formula: `H${row}*L${row}`, result: monthlyFringe },
    salaryUnknown ? null : { formula: `H${row}+I${row}`, result: monthlyTotal },
    salaryUnknown ? null : basis,
    salaryUnknown ? null : cbr,
    salaryUnknown ? FUNDING_INFO_UNAVAILABLE : '',
    record.projectId,
    key,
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
  const missing = countSalaryUnknownPeople(positions);
  const currentPayUnavailable =
    missing > 0 &&
    !positions.some((person) =>
      person.distributions.some(
        (entry) => !entry.record.isFuture && !entry.salaryUnknown
      )
    );
  const note = !positions.length
    ? 'No personnel were returned for this project.'
    : !people
      ? 'Only future funding is on file. There are no current personnel costs.'
      : currentPayUnavailable
        ? 'Funding information is unavailable for all current personnel. Monthly costs are unknown.'
        : missing
          ? fundingInfoUnavailableNote('Current monthly costs', missing)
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
        { editable: true, format: percent, name: 'Distribution', width: 18 },
        ...projectAmounts,
        amount('Salary at FTE', false),
        { format: percent, name: 'CBR rate', width: 15 },
        info,
        projectColumn,
        positionKey,
      ],
      name: 'Funding',
      note: 'Edit the gold Distribution cells to model monthly costs. Changes stay in this file.\nFilter Timing to Current to match Personnel. Blank distributions have no available funding information.',
      project,
      rows: funding,
      tabColor: colors.teal,
      table: 'FundingLines',
    });
  }

  const monthly = (column: string, field: Cost) =>
    currentPayUnavailable
      ? '—'
      : positions.length
        ? {
            formula: `SUM(PositionCosts[${column}])`,
            result: sumCurrentDistributions(positions, (d) => d[field]),
          }
        : 0;
  return {
    fringe: monthly('Project CBR', 'monthlyFringe'),
    missing,
    note,
    people,
    salary: monthly('Project salary', 'monthlyRate'),
    total: monthly('Project total', 'monthlyTotal'),
  };
}
