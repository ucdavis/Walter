import {
  ExclamationTriangleIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { FundingWarningDetails } from '@/components/projections/AppointmentBudgetWarnings.tsx';
import {
  getAppointmentFundingShortfalls,
  type SourceFundingBalances,
} from '@/lib/projectionFundingBalances.ts';
import type { AppointmentFundingMonth } from '@/lib/piProjection.ts';
import type {
  AllocationShare,
  FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import {
  color,
  covers,
  coverageText,
  dayLabel,
  eligibleShares,
  isBalanced,
  pct,
  sourceName,
  totalShare,
  variesByDate,
  type Dates,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

export function SplitBar({
  shares,
  sources,
}: {
  shares: AllocationShare[];
  sources: Sources;
}) {
  const total = totalShare(shares);
  return (
    <span
      aria-hidden="true"
      className="flex h-2 overflow-hidden rounded-sm bg-base-300"
    >
      {shares.map((share, index) => (
        <span
          className="border-r border-base-100 last:border-0"
          key={index}
          style={{
            backgroundColor: color(sources, share.fundingSourceId),
            width: String((share.percent / Math.max(1, total)) * 100) + '%',
          }}
        />
      ))}
    </span>
  );
}

export function ShareList({
  shares,
  sources,
}: {
  shares: AllocationShare[];
  sources: Sources;
}) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      {shares.map(({ fundingSourceId, percent }, index) => (
        <li
          className="flex min-w-0 items-center gap-1.5 wrap-anywhere"
          key={index}
        >
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-sm"
            style={{ backgroundColor: color(sources, fundingSourceId) }}
          />
          <strong className="tabular-nums">{pct(percent)}</strong>{' '}
          {sourceName(sources, fundingSourceId)}
        </li>
      ))}
      {!shares.length && <li>No source assigned</li>}
    </ul>
  );
}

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

export function BudgetNotes({
  expanded,
  months,
  onViewSource,
  sourceBalances,
  sources,
}: {
  expanded?: boolean;
  months: AppointmentFundingMonth[];
  onViewSource?: (id: number) => void;
  sourceBalances: SourceFundingBalances;
  sources: Sources;
}) {
  const warnings = getAppointmentFundingShortfalls(months, sourceBalances);
  const unknown = sources.filter(
    (s) =>
      sourceBalances.get(s.id)?.basis === 'unknown' &&
      months.some((m) =>
        m.shares.some(
          (share) => share.fundingSourceId === s.id && share.percent > 0
        )
      )
  );
  return (
    <>
      {[...new Set(warnings.map((w) => w.fundingSourceId))].map((id) => {
        const matching = warnings.filter((w) => w.fundingSourceId === id);
        const missing = [
          ...new Set(
            matching.flatMap((w) =>
              w.personnelDeficits
                .filter((d) => d.missingBudget)
                .map((d) => d.category)
            )
          ),
        ];
        const first = matching[0];
        return (
          <details
            className="rounded-md bg-warning/10 px-3 py-2 text-sm"
            key={id}
            open={expanded}
          >
            <summary className="cursor-pointer font-semibold">
              <ExclamationTriangleIcon
                aria-hidden="true"
                className="mr-1 inline size-4 align-text-bottom"
              />
              {missing.length
                ? 'Missing ' + missing.join(' and ') + ' budget'
                : 'Budget shortfall'}{' '}
              · {sourceName(sources, first.fundingSourceId)} · from{' '}
              {fundingMonthLabel(first.month)}
              <span className="ml-2 font-medium text-primary underline underline-offset-2">
                What does this mean?
              </span>
            </summary>
            <div className="mt-3 max-w-3xl space-y-2 leading-relaxed">
              <p>
                {missing.length
                  ? 'Walter found costs with no recorded budget. Confirm the category amounts under Funding with your project manager.'
                  : first.basis === 'categories'
                    ? 'Projected costs exceed a category budget. Check the balance or move the affected share to a different source.'
                    : 'This shared pool falls below zero after planned costs. Review all spending on the source or move the affected share.'}
              </p>
              {first.basis === 'categories' && (
                <p>
                  Fringe includes benefits and vacation accrual. A surplus
                  elsewhere won’t automatically cover salary or fringe.
                </p>
              )}
              <p>
                Even a 100% split can exceed a budget. Walter keeps the costs in
                the forecast and lets you save.
              </p>
              <FundingWarningDetails
                onViewSource={onViewSource}
                sources={sources}
                warnings={matching}
              />
            </div>
          </details>
        );
      })}
      {unknown.map((source) => (
        <details
          className="rounded-md bg-base-200 px-3 py-2 text-sm"
          key={source.id}
          open={expanded}
        >
          <summary className="cursor-pointer font-semibold">
            <InformationCircleIcon
              aria-hidden="true"
              className="mr-1 inline size-4"
            />
            Budget rules unknown · {sourceName(sources, source.id)}
          </summary>
          <p className="mt-2">
            The project type doesn’t tell Walter whether salary and benefits
            have separate limits. Check the total balance in Overview and
            confirm the restrictions with your project manager.
          </p>
          {onViewSource && (
            <button
              className="btn btn-link btn-sm px-0"
              onClick={() => onViewSource(source.id)}
              type="button"
            >
              View source balance
            </button>
          )}
        </details>
      ))}
    </>
  );
}
