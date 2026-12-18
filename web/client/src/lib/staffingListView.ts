import {
  addedLinesFor,
  countsInView,
  isPositionEdited,
  lineKey,
  NO_FILTERS,
  positionBalance,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';

const BALANCE_TOLERANCE = 0.005;

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Distinct fund codes on a position, its lines first, then funds added in the what-if. */
export function positionFunds(
  position: StaffingPosition,
  state: WhatIfState,
  includeOutside = true,
  filters = NO_FILTERS
): string[] {
  const codes = [
    ...position.lines
      .filter((l) => countsInView(l, includeOutside, filters))
      .map((l) => l.fundCode ?? ''),
    ...addedLinesFor(position, state).map((a) => a.fundCode),
  ];
  return [...new Set(codes.filter(Boolean))];
}

export const isOffHundred = (position: StaffingPosition, state: WhatIfState) => {
  const { checkable, sum } = positionBalance(position, state);
  return checkable && Math.abs(sum - 100) > BALANCE_TOLERANCE;
};

/** What-if changes on these positions: edited lines plus added lines, and the positions they touch. */
export function whatIfChangeCount(positions: StaffingPosition[], state: WhatIfState) {
  const keys = new Set(positions.flatMap((p) => p.lines.map(lineKey)));
  const positionKeys = new Set(positions.map((p) => p.key));
  const edited = Object.keys(state.percents).filter((k) => keys.has(k)).length;
  const added = state.added.filter((a) => positionKeys.has(a.positionKey)).length;
  return {
    changes: edited + added,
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
