import { useMemo } from 'react';
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import {
  fundingMonthLabel,
  fundingMonthRange,
} from '@/components/projections/fundingTimelineDates.ts';
import { FundingDistributionBars } from '@/components/projections/staffing/FundingDistributionBars.tsx';
import {
  distributionBands,
  fundName,
  fundingBalancesForScope,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  BalanceLabel,
  BalanceTrend,
  FundLabel,
  FundWarning,
} from '@/components/projections/staffing/TeamTools.tsx';
import {
  color,
  dayLabel,
  type EditDistribution,
  periodLabel,
} from '@/components/projections/staffing/staffing.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import type { SourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import type {
  ProjectionAppointment,
  ProjectionFundingSource,
} from '@/queries/projections.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { projectionFundingSourceNameTooltip } from '@/shared/tooltips.ts';

// Each month has the same width. Date boundaries inside a month use its actual day count.
function axis(date: string, months: string[], inclusiveEnd = false) {
  const month = date.slice(0, 7);
  const days = Number(fundingMonthRange(month).endDate.slice(-2));
  return (
    (100 *
      (months.indexOf(month) +
        (Number(date.slice(-2)) - (inclusiveEnd ? 0 : 1)) / days)) /
    months.length
  );
}

function MonthLabels({ months }: { months: string[] }) {
  return (
    <div className="flex text-xs font-semibold">
      {months.map((month) => (
        <span className="flex-1 text-center" key={month}>
          <span className="block">
            {fundingMonthLabel(month).split(' ')[0]}
          </span>
          <span className="text-base-content/70">{month.slice(2, 4)}</span>
        </span>
      ))}
    </div>
  );
}

export function AppointmentFundingCharts({
  appointment: item,
  chartMonths,
  endDate,
  name,
  onEditDistribution,
  onViewSource,
  periods,
  showSources = true,
  sourceBalances,
  sources,
}: {
  appointment: ProjectionAppointment;
  chartMonths: string[];
  endDate: string;
  name: string;
  onEditDistribution: EditDistribution;
  onViewSource?: (id: number) => void;
  periods: FundingPeriod[];
  showSources?: boolean;
  sourceBalances: SourceFundingBalances;
  sources: ProjectionFundingSource[];
}) {
  const personnelBalances = useMemo(
    () => fundingBalancesForScope(sourceBalances, 'personnel'),
    [sourceBalances]
  );
  const bands = distributionBands(periods, sources);
  const associatedSources = showSources
    ? sources.filter((source) =>
        item.allocations.some(
          (allocation) =>
            allocation.fundingSourceId === source.id && allocation.percent > 0
        )
      )
    : [];
  return (
    <div>
      <h4 className="mb-3 text-lg font-semibold">Funding distribution</h4>
      <div className="-mx-4 border-b border-main-border sm:-mx-5">
        <div
          aria-label={name + ' funding timeline'}
          className="@container overflow-x-auto focus-visible:outline-2 focus-visible:outline-primary"
          id={'funding-' + item.id}
          role="region"
          tabIndex={0}
        >
          <div style={{ minWidth: chartMonths.length * 64 }}>
            <section aria-label={name + ' monthly funding'}>
              <div className="mb-2">
                <MonthLabels months={chartMonths} />
              </div>
              <div
                className="relative overflow-hidden rounded-md bg-base-200"
                style={{
                  height: Math.max(
                    160,
                    ...bands.map(
                      ({ open, period }) =>
                        (period.shares.length + Number(open > 0)) * 46 + 16
                    )
                  ),
                }}
              >
                {bands.map(({ open, period }) => {
                  const left = axis(period.startDate, chartMonths);
                  const width = axis(period.endDate, chartMonths, true) - left;
                  return (
                    <div
                      className="absolute inset-y-2 min-w-[3px]"
                      key={period.startDate}
                      style={{ left: left + '%', width: width + '%' }}
                    >
                      <FundingDistributionBars
                        name={name}
                        onEdit={() => onEditDistribution(item.id, period)}
                        open={open}
                        period={period}
                        sourceBalances={sourceBalances}
                        sources={sources}
                      />
                    </div>
                  );
                })}
                {!periods.length && (
                  <p className="flex h-full items-center justify-center px-3 text-sm text-base-content/70">
                    Appointment is outside the forecast period.
                  </p>
                )}
              </div>
              {bands.length > 0 && (
                <div className="relative h-9">
                  {bands.map(({ period }) => {
                    const left = axis(period.startDate, chartMonths);
                    const width =
                      axis(period.endDate, chartMonths, true) - left;
                    return (
                      <div
                        className="absolute top-2 flex min-w-[3px] justify-center"
                        key={period.startDate}
                        style={{ left: left + '%', width: width + '%' }}
                      >
                        <button
                          aria-haspopup="dialog"
                          aria-label={`Edit distribution for ${name}, ${periodLabel(period)}`}
                          className="flex items-center gap-1 text-xs font-medium text-base-content/85 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
                          id={`edit-funding-${item.id}-${period.startDate}-${period.endDate}`}
                          onClick={() => onEditDistribution(item.id, period)}
                          type="button"
                        >
                          <PencilSquareIcon
                            aria-hidden="true"
                            className="size-3.5 shrink-0"
                          />
                          <span className="underline underline-offset-2">
                            Edit
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
        {showSources && (
          <section
            aria-label={name + ' funding source balances'}
            className="mt-5 min-w-0 px-4 sm:px-5"
          >
            {associatedSources.length ? (
              <div aria-label="Funding source graphs" role="region">
                <h4 className="mb-3 text-lg font-semibold">Funding sources</h4>
                <div className="divide-y divide-main-border border-y border-main-border">
                  {associatedSources.map((source) => (
                    <div
                      aria-label={
                        fundName(sources, source.id) + ' funding source'
                      }
                      className="grid grid-cols-2 gap-x-5 gap-y-3 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                      key={source.id}
                      role="group"
                    >
                      <div className="col-span-2 min-w-0 sm:col-span-1">
                        <div className="min-w-0 font-semibold">
                          <TooltipLabel
                            asChild
                            label={
                              onViewSource ? (
                                <button
                                  className="block w-full min-w-0 text-left"
                                  onClick={() => onViewSource(source.id)}
                                  type="button"
                                >
                                  <FundLabel
                                    fund={source.id}
                                    sources={sources}
                                    truncate
                                  />
                                </button>
                              ) : (
                                <span className="block min-w-0" tabIndex={0}>
                                  <FundLabel
                                    fund={source.id}
                                    sources={sources}
                                    truncate
                                  />
                                </span>
                              )
                            }
                            tooltip={projectionFundingSourceNameTooltip(
                              fundName(sources, source.id)
                            )}
                          />
                        </div>
                        <div className="max-w-xs">
                          <BalanceTrend
                            after={sourceBalances}
                            before={sourceBalances}
                            compact
                            id={source.id}
                            label={source.name}
                            months={chartMonths}
                            stroke={color(sources, source.id)}
                          />
                        </div>
                        {source.endDate && source.endDate < endDate && (
                          <span className="block text-xs text-base-content/70">
                            Ends {dayLabel(source.endDate)}
                          </span>
                        )}
                      </div>
                      <div className="col-span-2 self-center text-center sm:col-span-1">
                        <FundWarning
                          balance={personnelBalances.get(source.id)}
                        />
                      </div>
                      <div className="col-span-2 grid grid-cols-2 gap-x-5 text-right tabular-nums sm:col-span-1">
                        <dl>
                          <dt className="text-xs text-base-content/70">
                            Project total
                          </dt>
                          <dd>
                            <BalanceLabel
                              after={sourceBalances.get(source.id)}
                            />
                          </dd>
                        </dl>
                        <dl>
                          <dt className="text-xs text-base-content/70">
                            Personnel total
                          </dt>
                          <dd>
                            <BalanceLabel
                              after={personnelBalances.get(source.id)}
                            />
                          </dd>
                        </dl>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="rounded-md bg-base-200 p-4 text-sm">
                No in-plan funding sources are assigned to this appointment.
                Outside funding adds no cost to this plan.
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
