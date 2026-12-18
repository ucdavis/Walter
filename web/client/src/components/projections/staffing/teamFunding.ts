import { computePiProjection } from '@/lib/piProjection.ts';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import {
  buildSourceFundingBalances,
  type SourceFundingBalance,
} from '@/lib/projectionFundingBalances.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  staffingPeriods,
  type AllocationShare,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import type { ProjectionDraft } from '@/queries/projections.ts';
import {
  addTo,
  appointmentName,
  changeTeam,
  clip,
  type FundingEdit,
} from '@/components/projections/staffing/directFunding.ts';
import {
  eligibleShares,
  totalShare,
  isBalanced,
  sourceName,
  pct,
  shareOf,
  type Dates,
  type SourceId,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

// Open time has no allocation. A null source, in contrast, is real coverage paid elsewhere.
export type Fund = SourceId | 'open';
export type Piece = { amount: number; fund: Fund };

export const fundName = (sources: Sources, id: Fund) =>
  id === 'open' ? 'Open time' : sourceName(sources, id);
export const allFunds = (sources: Sources): Fund[] => [
  'open',
  ...sources.map((s) => s.id),
  null,
];
export function team(plan: ProjectionDraft, window: Dates) {
  return plan.content.appointments.map((item) => ({
    item,
    name: appointmentName(plan, item),
    periods: staffingPeriods(item, plan.content.fundingSources, window),
  }));
}
export type Member = ReturnType<typeof team>[number];

function tomorrow(date: string) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}
export function teamDates(members: Member[], sources: Sources, window: Dates) {
  const periods = members.flatMap((m) => m.periods);
  const dates = [
    ...new Set([
      window.startDate,
      ...periods.flatMap((p) =>
        p.endDate < window.endDate
          ? [p.startDate, tomorrow(p.endDate)]
          : [p.startDate]
      ),
    ]),
  ].sort();
  // Start where the largest number of people can be seen together, preferring open time on a tie.
  const count = (date: string) =>
    periods.reduce(
      (n, p) =>
        date >= p.startDate && date <= p.endDate
          ? n +
            1 +
            (pieces(p, sources).some((s) => s.fund === 'open')
              ? 1 / (members.length + 1)
              : 0)
          : n,
      0
    );
  function busiest() {
    return dates
      .map((d) => ({ date: d, n: count(d) }))
      .sort((a, b) => b.n - a.n)[0].date;
  }
  return { busiest, dates };
}

export function pieces(period: FundingPeriod, sources: Sources): Piece[] {
  const active = eligibleShares(period, sources);
  const total = totalShare(active);
  const parts: Piece[] = active.map((s) => ({
    amount: s.percent,
    fund: s.fundingSourceId,
  }));
  if (total < 1 && !isBalanced(total)) {
    parts.push({ amount: 1 - total, fund: 'open' });
  }
  return parts;
}
export function asShares(parts: Piece[]): AllocationShare[] {
  return parts.flatMap(({ amount, fund }) =>
    fund === 'open' || amount <= 0
      ? []
      : [{ fundingSourceId: fund, percent: amount }]
  );
}
export function describeSplit(period: FundingPeriod, sources: Sources) {
  return pieces(period, sources)
    .map((p) => pct(p.amount) + ' ' + fundName(sources, p.fund))
    .join(', ');
}
export function transfer(
  parts: Piece[],
  index: number,
  amount: number,
  destination: Fund
) {
  const left = asShares(
    parts.map((p, i) => (i === index ? { ...p, amount: p.amount - amount } : p))
  );
  return destination === 'open' ? left : addTo(left, destination, amount);
}

export function previewTeam(plan: ProjectionDraft, edits: FundingEdit[]) {
  if (!edits.length) {
    return null;
  }
  const result = changeTeam(edits)(createProjectionSession(plan));
  if (!result.ok) {
    return { error: result.error };
  }
  const draft = result.session.draft;
  const projection = computePiProjection(draft);
  return {
    balances: buildSourceFundingBalances(
      draft.content.fundingSources,
      projection.rows
    ),
    draft,
    months: projection.appointmentFunding,
  };
}

export function scenarioFor(
  member: Member,
  sources: Sources,
  range: Dates,
  from: Fund,
  to: Fund,
  fraction: number
) {
  const target = sources.find((s) => s.id === to);
  const changes: FundingPeriod[] = [];
  const moves: { amount: number; dates: Dates }[] = [];
  let limited = false;
  if (from === to || fraction <= 0 || fraction > 1) {
    return { changes, limited, moves };
  }
  for (const period of member.periods) {
    const within = clip(period, range);
    if (within.startDate > within.endDate) {
      continue;
    }
    const active = eligibleShares(period, sources);
    const total = totalShare(active);
    const available =
      from === 'open'
        ? isBalanced(total)
          ? 0
          : 1 - total
        : shareOf(active, from);
    if (available <= 0) {
      continue;
    }
    const dates = clip(within, {
      endDate: target?.endDate ?? within.endDate,
      startDate: target?.startDate ?? within.startDate,
    });
    if (
      dates.startDate !== within.startDate ||
      dates.endDate !== within.endDate
    ) {
      limited = true;
    }
    if (dates.startDate > dates.endDate) {
      continue;
    }
    const amount = available * fraction;
    // A scenario applies the same fraction to every matching line without altering unrelated shares.
    const remaining = active.flatMap((s) =>
      s.fundingSourceId !== from
        ? [s]
        : fraction === 1
          ? []
          : [{ ...s, percent: s.percent * (1 - fraction) }]
    );
    let shares = remaining;
    if (to !== 'open') {
      let rest = amount;
      // Repeated lines and overlaps can give a source more than 100% in aggregate.
      while (rest > 0) {
        const chunk = Math.min(rest, 1);
        shares = addTo(shares, to, chunk);
        rest -= chunk;
      }
    }
    changes.push({ ...dates, shares });
    moves.push({ amount, dates });
  }
  return { changes, limited, moves };
}
export function assessment(balance: SourceFundingBalance) {
  const entries = [...balance.months];
  const end = entries.at(-1);
  if (!end) {
    return 'No balance in this forecast';
  }
  if (balance.basis === 'unknown') {
    return 'Budget rules unknown';
  }
  const missing = new Set(
    entries.flatMap(([, m]) =>
      m.personnelDeficits.filter((d) => d.missingBudget).map((d) => d.category)
    )
  );
  if (balance.basis === 'categories' && missing.size) {
    return 'Missing ' + [...missing].join(' and ') + ' budget';
  }
  for (const [month, m] of entries) {
    if (balance.basis === 'categories' && m.personnelDeficits.length) {
      return (
        m.personnelDeficits
          .map((d) => (d.category === 'salary' ? 'Salary' : 'Fringe'))
          .join(' + ') +
        ' short in ' +
        fundingMonthLabel(month)
      );
    }
    if (m.remaining < 0) {
      return 'Below zero in ' + fundingMonthLabel(month);
    }
  }
  return null;
}
