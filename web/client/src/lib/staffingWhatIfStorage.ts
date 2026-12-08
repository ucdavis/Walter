import {
  lineKey,
  lineSharePercent,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';

const positionOf = (key: string) => key.split('|').slice(0, 2).join('|');

/** Drops edits on shown positions whose line is gone or can't be costed. Edits for other positions are kept, since one saved what-if covers every selection. */
export function pruneStale(
  state: WhatIfState,
  positions: StaffingPosition[]
): { dropped: number; state: WhatIfState } {
  const positionKeys = new Set(positions.map((p) => p.key));
  const lineKeys = new Set(
    positions.flatMap((p) => p.lines.filter((l) => lineSharePercent(l) !== null).map(lineKey))
  );
  const kept = Object.entries(state.percents).filter(
    ([key]) => !positionKeys.has(positionOf(key)) || lineKeys.has(key)
  );
  const dropped = Object.keys(state.percents).length - kept.length;
  return dropped === 0
    ? { dropped, state }
    : { dropped, state: { ...state, percents: Object.fromEntries(kept) } };
}
