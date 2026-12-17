import type { CsvColumn } from '@/lib/csv.ts';
import type { StaffingLine } from '@/queries/staffingList.ts';
import type { FilterOption } from '@/shared/MultiSelectFilter.tsx';

export interface StaffingPosition {
  annualBenefits: number | null;
  annualSalary: number;
  cbr: number | null;
  employeeId: string;
  fte: number;
  hasOutsideLines: boolean;
  jobCode: string | null;
  key: string;
  lines: StaffingLine[];
  monthlyRate: number;
  name: string;
  positionDescription: string;
  positionNumber: string;
  /** Salary plus benefits for the whole position; a missing CBR counts as zero. */
  totalCost: number;
}

/** A funding line that exists only in the what-if. */
export interface AddedLine {
  activity: string | null;
  fundCode: string;
  fundDescription: string | null;
  id: string;
  percent: number;
  positionKey: string;
}

export interface WhatIfState {
  added: AddedLine[];
  /** What-if percent of position pay, by lineKey. */
  percents: Record<string, number>;
}

export const EMPTY_WHAT_IF: WhatIfState = { added: [], percents: {} };

export interface FundTotalRow {
  change: number;
  current: number;
  fundCode: string;
  fundDescription: string | null;
  whatIf: number;
}

export interface FundTotals {
  current: number;
  missingRateCount: number;
  rows: FundTotalRow[];
  unbalancedCount: number;
  /** Positions whose pay in view can't be split across funds (Unsplit, no UCP-310); left out of the totals. */
  unknownSplitCount: number;
  whatIf: number;
}

const BALANCE_TOLERANCE = 0.005;

export const positionKey = (line: Pick<StaffingLine, 'employeeId' | 'positionNumber'>) =>
  `${line.employeeId}|${line.positionNumber}`;

export const lineKey = (line: StaffingLine) =>
  `${positionKey(line)}|${line.accountCode}|${line.earnCode ?? ''}`;

/** Share of the position's pay on this line, as a percent; null when the line can't be costed (Unsplit). */
export function lineSharePercent(line: StaffingLine): number | null {
  if (line.earnCodeStatus === 'Unsplit' || line.earnCodeShare === null) {
    return null;
  }
  return (line.earnCodeShare ?? 1) * line.distributionPercent;
}

export function groupPositions(lines: StaffingLine[]): StaffingPosition[] {
  const byKey = new Map<string, StaffingLine[]>();
  for (const line of lines) {
    const key = positionKey(line);
    byKey.set(key, [...(byKey.get(key) ?? []), line]);
  }

  return [...byKey.entries()]
    .map(([key, group]) => {
      const [first] = group;
      const annualSalary = first.monthlyRate * first.fte * 12;
      const cbr = first.compositeBenefitRate ?? null;
      const annualBenefits = cbr === null ? null : annualSalary * cbr;
      return {
        annualBenefits,
        annualSalary,
        cbr,
        employeeId: first.employeeId,
        fte: first.fte,
        hasOutsideLines: group.some((l) => !l.inSelection),
        jobCode: first.jobCode,
        key,
        lines: group,
        monthlyRate: first.monthlyRate,
        name: first.name ?? '',
        positionDescription: first.positionDescription ?? '',
        positionNumber: first.positionNumber,
        totalCost: annualSalary + (annualBenefits ?? 0),
      };
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.positionNumber.localeCompare(b.positionNumber, undefined, { numeric: true })
    );
}

/** Positions with at least one line in the picked departments; every line counts in an employee lookup. */
export const selectedPositions = (lines: StaffingLine[]) =>
  groupPositions(lines).filter((p) => p.lines.some((l) => l.inSelection));

export function filterPositions(positions: StaffingPosition[], text: string) {
  const needle = text.trim().toLowerCase();
  if (!needle) {
    return positions;
  }
  return positions.filter((p) =>
    [p.name, p.employeeId, p.positionDescription, p.jobCode ?? ''].some((v) =>
      v.toLowerCase().includes(needle)
    )
  );
}

export function whatIfPercent(line: StaffingLine, state: WhatIfState): number | null {
  const current = lineSharePercent(line);
  if (current === null) {
    return null;
  }
  return state.percents[lineKey(line)] ?? current;
}

export const addedLinesFor = (position: StaffingPosition, state: WhatIfState) =>
  state.added.filter((a) => a.positionKey === position.key);

export const isPositionEdited = (position: StaffingPosition, state: WhatIfState) =>
  position.lines.some((l) => lineKey(l) in state.percents) ||
  state.added.some((a) => a.positionKey === position.key);

export function positionBalance(position: StaffingPosition, state: WhatIfState) {
  const percents = position.lines.map((l) => whatIfPercent(l, state));
  const sum =
    percents.reduce<number>((total, p) => total + (p ?? 0), 0) +
    addedLinesFor(position, state).reduce((total, a) => total + a.percent, 0);
  return { checkable: percents.every((p) => p !== null), sum };
}

export const isUnbalanced = (position: StaffingPosition, state: WhatIfState) => {
  const balance = positionBalance(position, state);
  return (
    isPositionEdited(position, state) &&
    balance.checkable &&
    Math.abs(balance.sum - 100) > BALANCE_TOLERANCE
  );
};

/** Sets a line's what-if percent; setting it back to the current percent clears the edit. */
export function setLinePercent(state: WhatIfState, line: StaffingLine, percent: number): WhatIfState {
  const key = lineKey(line);
  const current = lineSharePercent(line);
  const percents = Object.fromEntries(Object.entries(state.percents).filter(([k]) => k !== key));
  if (current === null || Math.abs(percent - current) >= 0.0001) {
    percents[key] = percent;
  }
  return { ...state, percents };
}

export const addWhatIfLine = (state: WhatIfState, line: AddedLine): WhatIfState => ({
  ...state,
  added: [...state.added, line],
});

export const removeWhatIfLine = (state: WhatIfState, id: string): WhatIfState => ({
  ...state,
  added: state.added.filter((a) => a.id !== id),
});

export function resetPosition(state: WhatIfState, position: StaffingPosition): WhatIfState {
  const keys = new Set(position.lines.map(lineKey));
  return {
    added: state.added.filter((a) => a.positionKey !== position.key),
    percents: Object.fromEntries(Object.entries(state.percents).filter(([k]) => !keys.has(k))),
  };
}

/** A person's funding on one fund: every 391 line on that fund, whatever the rest of the chart string. */
export interface FundLine {
  activities: string[];
  /** Department name when all lines share one department. */
  departmentDescription: string | null;
  departments: string[];
  fundCode: string;
  fundDescription: string | null;
  /** Some line is charged inside the picked departments. */
  inSelection: boolean;
  key: string;
  lines: StaffingLine[];
  /** Some line is charged outside the picked departments. */
  outside: boolean;
}

const distinct = (values: (string | null | undefined)[]) => [
  ...new Set(values.filter(Boolean) as string[]),
];

export function fundLines(
  position: StaffingPosition,
  includeOutside = true,
  filters = NO_FILTERS
): FundLine[] {
  const byFund = new Map<string, StaffingLine[]>();
  for (const line of position.lines.filter((l) => countsInView(l, includeOutside, filters))) {
    const code = line.fundCode ?? '';
    byFund.set(code, [...(byFund.get(code) ?? []), line]);
  }
  return [...byFund.entries()].map(([fundCode, lines]) => {
    const departments = distinct(lines.map((l) => l.financialDept));
    return {
      activities: distinct(lines.map((l) => l.activity)),
      departmentDescription: departments.length === 1 ? lines[0].financialDeptDescription : null,
      departments,
      fundCode,
      fundDescription: lines.find((l) => l.fundDescription)?.fundDescription ?? null,
      inSelection: lines.some((l) => l.inSelection),
      key: `${position.key}|${fundCode}`,
      lines,
      outside: lines.some((l) => !l.inSelection),
    };
  });
}

const sumPercents = (lines: StaffingLine[], pick: (line: StaffingLine) => number | null) => {
  const values = lines.map(pick);
  return values.includes(null) ? null : values.reduce<number>((t, v) => t + (v ?? 0), 0);
};

/** Current share of pay on the fund; null when any of its lines can't be costed. */
export const fundLineCurrent = (fund: FundLine) => sumPercents(fund.lines, lineSharePercent);

export const fundLineWhatIf = (fund: FundLine, state: WhatIfState) =>
  sumPercents(fund.lines, (l) => whatIfPercent(l, state));

/** Share of pay on lines the view hides, as one figure; null when there is none. */
export function hiddenShare(
  position: StaffingPosition,
  state: WhatIfState,
  includeOutside: boolean,
  filters: LineFilters
) {
  const lines = position.lines.filter((l) => !countsInView(l, includeOutside, filters));
  if (lines.length === 0) {
    return null;
  }
  return {
    current: sumPercents(lines, lineSharePercent),
    funds: distinct(lines.map((l) => l.fundCode)).length,
    whatIf: sumPercents(lines, (l) => whatIfPercent(l, state)),
  };
}

/** Sets a fund's what-if percent, spread across its lines in proportion to their current split. */
export function setFundPercent(state: WhatIfState, fund: FundLine, percent: number): WhatIfState {
  const current = fundLineCurrent(fund);
  if (current === null) {
    return state;
  }
  return fund.lines.reduce((next, line, index) => {
    const share = current > 0 ? (lineSharePercent(line) ?? 0) / current : Number(index === 0);
    return setLinePercent(next, line, percent * share);
  }, state);
}

/** Activity, fund and project codes to narrow lines to; an empty list matches everything. */
export interface LineFilters {
  activities: string[];
  funds: string[];
  projects: string[];
}

export const NO_FILTERS: LineFilters = { activities: [], funds: [], projects: [] };

export const hasFilters = (filters: LineFilters) =>
  filters.activities.length > 0 || filters.funds.length > 0 || filters.projects.length > 0;

const matchesAny = (values: string[], value: string | null) =>
  values.length === 0 || (value !== null && values.includes(value));

export const matchesFilters = (line: StaffingLine, filters: LineFilters) =>
  matchesAny(filters.activities, line.activity) &&
  matchesAny(filters.funds, line.fundCode) &&
  matchesAny(filters.projects, line.projectId || null);

/** Lines a view counts: in-selection only by default, everything with includeOutside; filters narrow both. */
export const countsInView = (
  line: StaffingLine,
  includeOutside: boolean,
  filters: LineFilters = NO_FILTERS
) => (includeOutside || line.inSelection) && matchesFilters(line, filters);

/** Positions with a line in view, or a what-if added line the filters match (added lines have no project). */
export const positionsInView = (
  positions: StaffingPosition[],
  includeOutside: boolean,
  filters: LineFilters,
  state: WhatIfState
) =>
  positions.filter(
    (p) =>
      p.lines.some((l) => countsInView(l, includeOutside, filters)) ||
      addedLinesFor(p, state).some(
        (a) =>
          matchesAny(filters.activities, a.activity) &&
          matchesAny(filters.funds, a.fundCode) &&
          matchesAny(filters.projects, null)
      )
  );

const codeOptions = (
  lines: StaffingLine[],
  pick: (line: StaffingLine) => { code: string | null; description: string | null },
  selected: string[]
): FilterOption[] => {
  const byCode = new Map<string, string>();
  for (const line of lines) {
    const { code, description } = pick(line);
    if (code && !byCode.has(code)) {
      byCode.set(code, description ? `${code} - ${description}` : code);
    }
  }
  for (const code of selected) {
    if (!byCode.has(code)) {
      byCode.set(code, code);
    }
  }
  return [...byCode.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([value, label]) => ({ label, value }));
};

/** Picker options from the loaded lines; picked codes not on them stay listed so their chips keep a label. */
export const lineFilterOptions = (lines: StaffingLine[], selected: LineFilters) => ({
  activities: codeOptions(
    lines,
    (l) => ({ code: l.activity, description: l.activityDescription }),
    selected.activities
  ),
  funds: codeOptions(
    lines,
    (l) => ({ code: l.fundCode, description: l.fundDescription }),
    selected.funds
  ),
  projects: codeOptions(
    lines,
    (l) => ({ code: l.projectId, description: l.projectDescription }),
    selected.projects
  ),
});

export function fundTotals(
  positions: StaffingPosition[],
  options: { filters?: LineFilters; includeOutside: boolean; state: WhatIfState }
): FundTotals {
  const { filters = NO_FILTERS, includeOutside, state } = options;
  const byFund = new Map<string, FundTotalRow>();
  const add = (fundCode: string | null, description: string | null, current: number, whatIf: number) => {
    const code = fundCode ?? '';
    const row = byFund.get(code) ?? {
      change: 0,
      current: 0,
      fundCode: code,
      fundDescription: description,
      whatIf: 0,
    };
    row.current += current;
    row.whatIf += whatIf;
    row.fundDescription ??= description;
    byFund.set(code, row);
  };

  for (const position of positions) {
    for (const line of position.lines) {
      const current = lineSharePercent(line);
      if (current === null || !countsInView(line, includeOutside, filters)) {
        continue;
      }
      const next = whatIfPercent(line, state) ?? current;
      add(
        line.fundCode,
        line.fundDescription,
        (position.totalCost * current) / 100,
        (position.totalCost * next) / 100
      );
    }
    for (const added of addedLinesFor(position, state)) {
      add(added.fundCode, added.fundDescription, 0, (position.totalCost * added.percent) / 100);
    }
  }

  const rows = [...byFund.values()]
    .map((row) => ({ ...row, change: row.whatIf - row.current }))
    .sort((a, b) => b.current - a.current || a.fundCode.localeCompare(b.fundCode));

  return {
    current: rows.reduce((total, r) => total + r.current, 0),
    missingRateCount: new Set(
      positions.filter((p) => p.cbr === null).map((p) => p.employeeId)
    ).size,
    rows,
    unbalancedCount: positions.filter((p) => isUnbalanced(p, state)).length,
    unknownSplitCount: positions.filter((p) =>
      p.lines.some(
        (l) => countsInView(l, includeOutside, filters) && lineSharePercent(l) === null
      )
    ).length,
    whatIf: rows.reduce((total, r) => total + r.whatIf, 0),
  };
}

export interface StaffingExportRow {
  activity: string | null;
  addedInWhatIf: boolean;
  annualBenefits: number | null;
  annualSalary: number;
  currentAmount: number | null;
  currentPercent: number | null;
  employeeId: string;
  financialDept: string | null;
  fte: number;
  fundCode: string;
  fundDescription: string | null;
  jobCode: string | null;
  name: string;
  positionDescription: string;
  positionNumber: string;
  totalCost: number;
  whatIfAmount: number | null;
  whatIfPercent: number | null;
}

const amountAt = (position: StaffingPosition, percent: number | null) =>
  percent === null ? null : (position.totalCost * percent) / 100;

export function staffingExportRows(
  positions: StaffingPosition[],
  state: WhatIfState,
  includeOutside: boolean,
  filters = NO_FILTERS
): StaffingExportRow[] {
  return positions.flatMap((position) => {
    const person = {
      annualBenefits: position.annualBenefits,
      annualSalary: position.annualSalary,
      employeeId: position.employeeId,
      fte: position.fte,
      jobCode: position.jobCode,
      name: position.name,
      positionDescription: position.positionDescription,
      positionNumber: position.positionNumber,
      totalCost: position.totalCost,
    };
    // Edited positions export every line, so their what-if percents add up.
    const edited = isPositionEdited(position, state);
    const lines = (edited ? fundLines(position) : fundLines(position, includeOutside, filters))
      .map((fund) => {
        const current = fundLineCurrent(fund);
        const next = fundLineWhatIf(fund, state);
        return {
          ...person,
          activity: fund.activities.join(', ') || null,
          addedInWhatIf: false,
          currentAmount: amountAt(position, current),
          currentPercent: current,
          financialDept: fund.departments.join(', ') || null,
          fundCode: fund.fundCode,
          fundDescription: fund.fundDescription,
          whatIfAmount: amountAt(position, next),
          whatIfPercent: next,
        };
      });
    const added = addedLinesFor(position, state).map((a) => ({
      ...person,
      activity: a.activity,
      addedInWhatIf: true,
      currentAmount: null,
      currentPercent: null,
      financialDept: null,
      fundCode: a.fundCode,
      fundDescription: a.fundDescription,
      whatIfAmount: amountAt(position, a.percent),
      whatIfPercent: a.percent,
    }));
    return [...lines, ...added];
  });
}

export const STAFFING_EXPORT_COLUMNS: CsvColumn<StaffingExportRow>[] = [
  { header: 'Name', key: 'name' },
  { header: 'Employee ID', key: 'employeeId' },
  { header: 'Position', key: 'positionNumber' },
  { header: 'Title', key: 'positionDescription' },
  { header: 'Job Code', key: 'jobCode' },
  { header: 'FTE', key: 'fte' },
  { format: 'currency', header: 'Annual Salary', key: 'annualSalary' },
  { format: 'currency', header: 'Annual Benefits', key: 'annualBenefits' },
  { format: 'currency', header: 'Total Cost', key: 'totalCost' },
  { header: 'Fund', key: 'fundCode' },
  { header: 'Fund Name', key: 'fundDescription' },
  { header: 'Activity', key: 'activity' },
  { header: 'Financial Department', key: 'financialDept' },
  { header: 'Current %', key: 'currentPercent' },
  { format: 'currency', header: 'Current $', key: 'currentAmount' },
  { header: 'What-if %', key: 'whatIfPercent' },
  { format: 'currency', header: 'What-if $', key: 'whatIfAmount' },
  { header: 'Added in What-if', key: 'addedInWhatIf' },
];
