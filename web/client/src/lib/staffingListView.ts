import {
  addedLinesFor,
  isPositionEdited,
  lineKey,
  positionBalance,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';

export type PillFilter = 'all' | 'changed' | 'split' | 'unbalanced';
export type SortKey = 'changed' | 'cost' | 'lines' | 'name';

export const PILLS: { key: PillFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'changed', label: 'Changed' },
  { key: 'split', label: 'Split across 3+ funds' },
  { key: 'unbalanced', label: 'Not at 100%' },
];

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'name', label: 'Name A to Z' },
  { key: 'cost', label: 'Total cost, high to low' },
  { key: 'lines', label: 'Most funding lines' },
  { key: 'changed', label: 'Changed first' },
];

const BALANCE_TOLERANCE = 0.005;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Distinct fund codes on a position, its lines first, then funds added in the what-if. */
export function positionFunds(position: StaffingPosition, state: WhatIfState): string[] {
  const codes = [
    ...position.lines.map((l) => l.fundCode ?? ''),
    ...addedLinesFor(position, state).map((a) => a.fundCode),
  ];
  return [...new Set(codes.filter(Boolean))];
}

export const isOffHundred = (position: StaffingPosition, state: WhatIfState) => {
  const { checkable, sum } = positionBalance(position, state);
  return checkable && Math.abs(sum - 100) > BALANCE_TOLERANCE;
};

export function applyPill(
  positions: StaffingPosition[],
  pill: PillFilter,
  state: WhatIfState
): StaffingPosition[] {
  switch (pill) {
    case 'changed': {
      return positions.filter((p) => isPositionEdited(p, state));
    }
    case 'split': {
      return positions.filter((p) => positionFunds(p, state).length >= 3);
    }
    case 'unbalanced': {
      return positions.filter((p) => isOffHundred(p, state));
    }
    default: {
      return positions;
    }
  }
}

const byName = (a: StaffingPosition, b: StaffingPosition) =>
  a.name.localeCompare(b.name) ||
  a.positionNumber.localeCompare(b.positionNumber, undefined, { numeric: true });

export function sortPositions(
  positions: StaffingPosition[],
  key: SortKey,
  state: WhatIfState
): StaffingPosition[] {
  const list = [...positions];
  switch (key) {
    case 'changed': {
      return list.sort(
        (a, b) =>
          Number(isPositionEdited(b, state)) - Number(isPositionEdited(a, state)) || byName(a, b)
      );
    }
    case 'cost': {
      return list.sort((a, b) => b.totalCost - a.totalCost || byName(a, b));
    }
    case 'lines': {
      return list.sort(
        (a, b) =>
          b.lines.length +
            addedLinesFor(b, state).length -
            (a.lines.length + addedLinesFor(a, state).length) || byName(a, b)
      );
    }
    default: {
      return list.sort(byName);
    }
  }
}

/** Unsaved what-if changes: edited lines plus added lines, and the positions they touch. */
export function whatIfChangeCount(positions: StaffingPosition[], state: WhatIfState) {
  const keys = new Set(positions.flatMap((p) => p.lines.map(lineKey)));
  const edited = Object.keys(state.percents).filter((k) => keys.has(k)).length;
  return {
    changes: edited + state.added.length,
    positions: positions.filter((p) => isPositionEdited(p, state)).length,
  };
}

export function summarizePositions(positions: StaffingPosition[]) {
  const sum = (pick: (p: StaffingPosition) => number) =>
    positions.reduce((total, p) => total + pick(p), 0);
  return {
    annualBenefits: sum((p) => p.annualBenefits ?? 0),
    annualSalary: sum((p) => p.annualSalary),
    fte: sum((p) => p.fte),
    missingRateCount: new Set(positions.filter((p) => p.cbr === null).map((p) => p.employeeId))
      .size,
    people: new Set(positions.map((p) => p.employeeId)).size,
    positions: positions.length,
    totalCost: sum((p) => p.totalCost),
  };
}

export const setAddedPercent = (state: WhatIfState, id: string, percent: number): WhatIfState => ({
  ...state,
  added: state.added.map((a) => (a.id === id ? { ...a, percent } : a)),
});
