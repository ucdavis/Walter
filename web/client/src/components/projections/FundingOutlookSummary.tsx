import { displayTaskNumber } from '@/lib/projectionSources.ts';
import {
  ArrowRightIcon,
  BanknotesIcon,
  CalculatorIcon,
  ExclamationTriangleIcon,
  ArrowsPointingInIcon,
  ScaleIcon,
} from '@heroicons/react/24/outline';
import type { Ref } from 'react';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as formatCurrency } from '@/components/projections/projectionFormatting.ts';
import { FRINGE_CATEGORY, SALARY_CATEGORY } from '@/lib/piProjection.ts';
import type {
  ProjectionOutlook,
  SourceOutlook,
} from '@/lib/projectionOutlook.ts';
import type { ProjectionNavigation } from '@/lib/projectionWorkspace.ts';

export function FundingOutlookNotice({
  minimizeRef,
  minimizeTooltipEnabled = true,
  onMinimize,
  onNavigate,
  onViewCategoryBalances,
  outlook,
  ref,
  summaryId,
}: {
  minimizeRef?: Ref<HTMLButtonElement>;
  minimizeTooltipEnabled?: boolean;
  onMinimize?: () => void;
  onNavigate: (location: ProjectionNavigation) => void;
  onViewCategoryBalances?: (id: number) => void;
  outlook: ProjectionOutlook;
  ref?: Ref<HTMLElement>;
  summaryId?: string;
}) {
  const firstOverall = outlook.shortfallSources.find(
    (source) => source.firstShortfallMonth === outlook.firstShortfallMonth
  );
  const firstCategory = outlook.categoryShortfallSources.find((source) =>
    source.categoryShortfalls.some(
      ({ firstMonth }) => firstMonth === outlook.firstCategoryShortfallMonth
    )
  );
  const categoryFirst = Boolean(
    firstCategory &&
      (!outlook.firstShortfallMonth ||
        outlook.firstCategoryShortfallMonth! <= outlook.firstShortfallMonth)
  );
  const first = categoryFirst ? firstCategory : firstOverall;
  const firstMonth = categoryFirst
    ? outlook.firstCategoryShortfallMonth
    : outlook.firstShortfallMonth;
  const gaps = outlook.gapAppointmentIds.length;
  const overlaps = outlook.overlapAppointmentIds.length;
  if (!first && !gaps && !overlaps) {
    return null;
  }
  const hasPositionIssues = gaps > 0 || overlaps > 0;
  const minimize = onMinimize && (
    <TooltipLabel
      asChild
      focusEnabled={minimizeTooltipEnabled}
      hoverEnabled={minimizeTooltipEnabled}
      label={
        <button
          aria-controls={summaryId}
          aria-expanded="true"
          aria-label="Minimize funding summary"
          className="btn btn-ghost btn-sm col-start-3 row-start-1 shrink-0"
          onClick={onMinimize}
          ref={minimizeRef}
          type="button"
        >
          <ArrowsPointingInIcon aria-hidden="true" className="size-4" />
          Minimize
        </button>
      }
      open={minimizeTooltipEnabled ? undefined : false}
      tooltip={tooltipDefinitions.minimizeFundingSummary}
    />
  );
  const alertClass =
    'alert alert-soft grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 text-sm text-base-content';
  return (
    <section aria-label="Funding summary" className="mb-6 grid gap-3" ref={ref}>
      {first && (
        <div className={`${alertClass} alert-error`}>
          <ExclamationTriangleIcon
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-error"
            data-funding-summary-icon
          />
          <div className="col-start-2 row-start-1 min-w-0 space-y-2">
            <p className="font-semibold">
              {categoryFirst
                ? 'First budget shortfall'
                : 'First funding shortfall'}
              : {fundingMonthLabel(firstMonth!)}
            </p>
            <p className="font-medium break-words">
              {first.source.name}
              {displayTaskNumber(first.source)
                ? ` · Task ${first.source.taskNumber}`
                : ''}
              {displayTaskNumber(first.source) &&
              first.source.taskName &&
              first.source.taskName !== first.source.taskNumber &&
              first.source.taskName !== first.source.name
                ? ` · ${first.source.taskName}`
                : ''}
            </p>
            {categoryFirst && (
              <ul
                aria-label="Categories with a shortfall"
                className="list-disc space-y-1 pl-5 text-base-content"
              >
                {first.categoryShortfalls
                  .filter((shortfall) => shortfall.firstMonth === firstMonth)
                  .map(({ expenditureCategory }) => (
                    <li className="text-sm" key={expenditureCategory}>
                      {expenditureCategory.replace(/^\d+\s*-\s*/, '')}
                    </li>
                  ))}
              </ul>
            )}
            <div className="space-y-1 text-base-content">
              {outlook.categoryShortfallSources.length > 0 && (
                <p>
                  {outlook.categoryShortfallSources.length}{' '}
                  {outlook.categoryShortfallSources.length === 1
                    ? 'source has'
                    : 'sources have'}{' '}
                  category budget shortfalls. An overall surplus does not cover
                  these categories.
                  {outlook.categoryShortfallSources.every((source) =>
                    source.categoryShortfalls.every(
                      ({ recoveredMonth }) => recoveredMonth !== null
                    )
                  ) && ' These category balances recover by plan end.'}
                </p>
              )}
              {outlook.shortfallSources.length > 0 && (
                <p>
                  {outlook.shortfallSources.length}{' '}
                  {outlook.shortfallSources.length === 1
                    ? 'source falls'
                    : 'sources fall'}{' '}
                  below zero.
                </p>
              )}
            </div>
            <div className="pt-1">
              <button
                aria-label={
                  categoryFirst
                    ? `View category balances for ${first.label}`
                    : `Explore funding source ${first.label}`
                }
                className="btn btn-sm"
                onClick={() =>
                  categoryFirst && onViewCategoryBalances
                    ? onViewCategoryBalances(first.source.id)
                    : onNavigate({
                        section: 'overview',
                        source: first.source.id,
                      })
                }
                type="button"
              >
                {categoryFirst
                  ? 'View category balances'
                  : 'Explore funding source'}
                <ArrowRightIcon aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>
          {minimize}
        </div>
      )}
      {hasPositionIssues && (
        <div className={`${alertClass} alert-error`}>
          <ExclamationTriangleIcon
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-error"
            data-funding-summary-icon
          />
          <div className="col-start-2 row-start-1 min-w-0 space-y-2">
            <p className="font-semibold">
              {gaps > 0 &&
                `${gaps} ${gaps === 1 ? "position isn't" : "positions aren't"} fully funded`}
              {gaps > 0 && overlaps > 0 && '; '}
              {overlaps > 0 &&
                `${overlaps} ${overlaps === 1 ? 'position is' : 'positions are'} funded over 100%`}
              .
            </p>
            {gaps > 0 && (
              <p className="text-base-content">
                Costs for the unfunded time aren&apos;t included in these
                balances.
              </p>
            )}
            <div className="pt-1">
              <button
                className="btn btn-sm"
                onClick={() => onNavigate({ section: 'staffing' })}
                type="button"
              >
                Review staffing
              </button>
            </div>
          </div>
          {!first && minimize}
        </div>
      )}
    </section>
  );
}

export function FundingOutlookTotals({
  endMonth,
  outlook,
  selected,
}: {
  endMonth: string;
  outlook: ProjectionOutlook;
  selected: SourceOutlook | undefined;
}) {
  const scope = selected ?? outlook;
  const sources = selected ? [selected] : outlook.sources;
  const salary = sources.reduce(
    (sum, { categories }) =>
      sum +
      (categories.find(
        ({ expenditureCategory }) => expenditureCategory === SALARY_CATEGORY
      )?.forecast ?? 0),
    0
  );
  const fringe = sources.reduce(
    (sum, { categories }) =>
      sum +
      (categories.find(
        ({ expenditureCategory }) => expenditureCategory === FRINGE_CATEGORY
      )?.forecast ?? 0),
    0
  );
  const staffFees = sources.reduce((sum, source) => sum + source.staffFees, 0);
  const spending = [
    { amount: salary, label: 'Salary' },
    { amount: fringe, label: 'Fringe' },
    ...(staffFees !== 0 ? [{ amount: staffFees, label: 'Staff fees' }] : []),
    { amount: scope.forecast - salary - fringe - staffFees, label: 'Other' },
  ];
  return (
    <dl
      aria-label="Outlook totals"
      className="fancy-data my-0 grid gap-4 bg-base-200 sm:grid-cols-3 sm:gap-6"
    >
      <div className="flex min-w-0 flex-col">
        <dt className="stat-label-lg">
          <BanknotesIcon
            aria-hidden="true"
            className="size-4 text-base-content"
          />
          Opening planning balance
        </dt>
        <dd className="stat-value-lg break-words tabular-nums">
          {formatCurrency(scope.planningBalance)}
        </dd>
      </div>
      <div className="flex min-w-0 flex-col">
        <dt className="stat-label-lg">
          <CalculatorIcon
            aria-hidden="true"
            className="size-4 text-base-content"
          />
          Planned spending
        </dt>
        <dd className="stat-value-lg break-words tabular-nums">
          {formatCurrency(scope.forecast)}
        </dd>
        <dd
          aria-label="Planned spending breakdown"
          className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-sm text-base-content/85"
        >
          {spending.map(({ amount, label }, index) => (
            <span className="inline-flex gap-2" key={label}>
              {index > 0 && <span aria-hidden="true">·</span>}
              <span className="whitespace-nowrap">
                {label}{' '}
                <span className="tabular-nums">{formatCurrency(amount)}</span>
              </span>
            </span>
          ))}
        </dd>
      </div>
      <div className="flex min-w-0 flex-col">
        <dt className="stat-label-lg">
          <ScaleIcon aria-hidden="true" className="size-4 text-base-content" />
          {selected ? 'Ending balance' : 'Combined ending balance'} ·{' '}
          {fundingMonthLabel(endMonth)}
        </dt>
        <dd
          className={`stat-value-lg break-words tabular-nums ${scope.endBalance !== null && scope.endBalance < 0 ? 'text-error' : ''}`}
        >
          {scope.endBalance === null
            ? 'No contribution in this period'
            : formatCurrency(scope.endBalance)}
        </dd>
      </div>
    </dl>
  );
}
