import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import type { SourceFundingBalance } from '@/lib/projectionFundingBalances.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import {
  eligibleShares,
  totalShare,
  isBalanced,
  sourceName,
  pct,
  type SourceId,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

// Open time has no allocation. A null source is coverage paid outside this plan.
export type Fund = SourceId | 'open';
export type Piece = { amount: number; fund: Fund };
export const fundName = (sources: Sources, id: Fund) =>
  id === 'open' ? 'Open time' : sourceName(sources, id);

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
export function describeSplit(period: FundingPeriod, sources: Sources) {
  return pieces(period, sources)
    .map((p) => pct(p.amount) + ' ' + fundName(sources, p.fund))
    .join(', ');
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
