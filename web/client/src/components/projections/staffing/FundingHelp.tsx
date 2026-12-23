import type {
  AllocationShare,
  FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import {
  covers,
  coverageText,
  dayLabel,
  eligibleShares,
  isBalanced,
  pct,
  periodLabel,
  sourceName,
  totalShare,
  variesByDate,
  type Dates,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

export function SourceLimits({
  dates,
  shares,
  sources,
}: {
  dates: Dates;
  shares: AllocationShare[];
  sources: Sources;
}) {
  return sources
    .filter(
      (s) =>
        !covers(s, dates) &&
        shares.some(
          (share) => share.fundingSourceId === s.id && share.percent > 0
        )
    )
    .map((s) => (
      <p className="mt-1 text-sm text-error" key={s.id}>
        {sourceName(sources, s.id)}{' '}
        {s.startDate &&
        s.startDate > dates.startDate &&
        s.endDate &&
        s.endDate < dates.endDate
          ? 'only runs from ' +
            dayLabel(s.startDate) +
            ' to ' +
            dayLabel(s.endDate)
          : s.startDate && s.startDate > dates.startDate
            ? 'starts ' + dayLabel(s.startDate)
            : 'ends ' + dayLabel(s.endDate!)}
        . Its{' '}
        {pct(
          totalShare(shares.filter((share) => share.fundingSourceId === s.id))
        )}{' '}
        share is unfunded outside those dates. Choose another source or adjust
        the dates.
      </p>
    ));
}

export function CoverageNote({
  period,
  previous,
  showTotal = true,
  sources,
}: {
  period: FundingPeriod;
  previous?: FundingPeriod;
  showTotal?: boolean;
  sources: Sources;
}) {
  const active = eligibleShares(period, sources);
  const total = totalShare(active);
  const missing = new Map<number, number>();
  for (const { fundingSourceId: id, percent } of period.shares) {
    if (
      id !== null &&
      percent > 0 &&
      !sources.some((source) => source.id === id)
    ) {
      missing.set(id, (missing.get(id) ?? 0) + percent);
    }
  }
  const ended = previous
    ? sources.filter(
        (source) =>
          source.endDate === previous.endDate &&
          eligibleShares(previous, sources).some(
            (s) => s.fundingSourceId === source.id
          ) &&
          !period.shares.some((s) => s.fundingSourceId === source.id)
      )
    : [];
  return (
    <>
      <SourceLimits dates={period} shares={period.shares} sources={sources} />
      {[...missing].map(([id, share]) => (
        <p className="mt-1 text-sm text-error" key={id}>
          Source {id} is missing from this plan. Its {pct(share)} share is
          unfunded for {periodLabel(period)}.
        </p>
      ))}
      {!isBalanced(total) && !variesByDate(period, sources) && (
        <p className="mt-1 text-sm">
          {showTotal && <strong>{coverageText(total)}. </strong>}
          {total < 1 &&
            ended.map((s) => (
              <span key={s.id}>
                {sourceName(sources, s.id)} ends {dayLabel(s.endDate!)}.{' '}
              </span>
            ))}
          {total < 1
            ? 'The forecast leaves out the cost of unassigned time. Choose a source or mark that share as paid outside the plan.'
            : 'Some time is counted twice. Reduce the shares to a total of 100%.'}
        </p>
      )}
    </>
  );
}
