import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import type {
  SourceFundingBalance,
  SourceFundingBalances,
} from '@/lib/projectionFundingBalances.ts';
import {
  allocationPercentText,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import {
  eligibleShares,
  totalShare,
  isBalanced,
  sourceName,
  type Dates,
  type SourceId,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

// Open time has no allocation. A null source is coverage paid outside this plan.
export type Fund = SourceId | 'open';
export type FundingBalanceScope = 'personnel' | 'nonPersonnel';

export function fundingBalancesForScope(
  balances: SourceFundingBalances,
  scope: FundingBalanceScope
): SourceFundingBalances {
  return new Map(
    [...balances].map(([id, balance]) => {
      // Shared pools cannot be divided into independent personnel and non-personnel budgets.
      if (balance.basis !== 'categories') {
        return [id, balance];
      }
      const unassigned = balance.categories
        .filter((category) => category.isBalanceAdjustment)
        .reduce((sum, category) => sum + category.revisedAvailable, 0);
      return [
        id,
        {
          ...balance,
          months: new Map(
            [...balance.months].map(([month, entry]) => {
              const personnel = entry.salaryRemaining + entry.fringeRemaining;
              return [
                month,
                {
                  ...entry,
                  personnelDeficits:
                    scope === 'personnel' ? entry.personnelDeficits : [],
                  remaining:
                    scope === 'personnel'
                      ? personnel
                      : entry.remaining - personnel - unassigned,
                },
              ];
            })
          ),
        },
      ];
    })
  );
}

export const fundName = (sources: Sources, id: Fund) =>
  id === 'open' ? 'Open time' : sourceName(sources, id);

/** Merge matching outside/open splits only when no in-plan source is active. */
export function distributionBands(periods: FundingPeriod[], sources: Sources) {
  const bands: { open: number; period: FundingPeriod }[] = [];
  let previousOutside: string | undefined;
  for (const period of periods) {
    const shares = eligibleShares(period, sources);
    const total = totalShare(shares);
    const funded = isBalanced(total) ? 1 : total;
    // With only outside funding, its percentage also determines the open share.
    const outside =
      funded <= 1 && shares.every((share) => share.fundingSourceId === null)
        ? allocationPercentText(funded)
        : undefined;
    if (outside !== undefined && outside === previousOutside) {
      bands.at(-1)!.period.endDate = period.endDate;
      continue;
    }
    bands.push({
      open: Math.max(0, 1 - funded),
      period: {
        ...period,
        shares:
          outside !== undefined && funded > 0
            ? [{ fundingSourceId: null, percent: funded }]
            : shares,
      },
    });
    previousOutside = outside;
  }
  return bands;
}

export function assessment(balance: SourceFundingBalance, period?: Dates) {
  const entries = [...balance.months].filter(
    ([month]) =>
      !period ||
      (month >= period.startDate.slice(0, 7) &&
        month <= period.endDate.slice(0, 7))
  );
  const end = entries.at(-1);
  if (!end) {
    return period
      ? 'No balance for this period'
      : 'No balance in this forecast';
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
