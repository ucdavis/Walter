import {
  EMPTY_WHAT_IF,
  lineKey,
  lineSharePercent,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import type { StaffingSelection } from '@/queries/staffingList.ts';

/** One saved draft per user and selection; selection order does not matter. */
export function whatIfStorageKey(userId: string, selection: StaffingSelection): string {
  const values = selection.kind === 'departments' ? selection.codes : selection.ids;
  return `walter:staffing-list:${userId}:${selection.kind}:${[...values].sort().join(',')}`;
}

const isWhatIfState = (value: unknown): value is WhatIfState =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Array.isArray((value as WhatIfState).added) &&
  typeof (value as WhatIfState).percents === 'object' &&
  (value as WhatIfState).percents !== null;

export function loadWhatIf(key: string): WhatIfState {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return isWhatIfState(parsed) ? parsed : EMPTY_WHAT_IF;
  } catch {
    return EMPTY_WHAT_IF;
  }
}

export function saveWhatIf(key: string, state: WhatIfState): void {
  if (state.added.length === 0 && Object.keys(state.percents).length === 0) {
    localStorage.removeItem(key);
    return;
  }
  localStorage.setItem(key, JSON.stringify(state));
}

/** Drops edits whose line, or added lines whose position, is not in the current data, so a saved edit never lands on a different line. */
export function pruneStale(
  state: WhatIfState,
  positions: StaffingPosition[]
): { dropped: number; state: WhatIfState } {
  const lineKeys = new Set(
    positions.flatMap((p) => p.lines.filter((l) => lineSharePercent(l) !== null).map(lineKey))
  );
  const positionKeys = new Set(positions.map((p) => p.key));
  const percents = Object.fromEntries(
    Object.entries(state.percents).filter(([key]) => lineKeys.has(key))
  );
  const added = state.added.filter((a) => positionKeys.has(a.positionKey));
  const dropped =
    Object.keys(state.percents).length -
    Object.keys(percents).length +
    state.added.length -
    added.length;
  return { dropped, state: { added, percents } };
}
