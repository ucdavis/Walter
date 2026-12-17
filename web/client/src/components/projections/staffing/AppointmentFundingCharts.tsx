import { EyeIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import {
  fundingMonthLabel,
  fundingMonthRange,
} from '@/components/projections/fundingTimelineDates.ts';
import { BlockLayers } from '@/components/projections/staffing/FundingDistributionBars.tsx';
import {
  assessment,
  describeSplit,
  fundName,
  pieces,
  type Fund,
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

function band(
  dates: Pick<FundingPeriod, 'startDate' | 'endDate'>,
  months: string[]
) {
  const left = axis(dates.startDate, months);
  return {
    left: left + '%',
    width: axis(dates.endDate, months, true) - left + '%',
  };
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
  distributionEditor,
  editingDistribution = false,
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
  distributionEditor?: ReactNode;
  editingDistribution?: boolean;
  endDate: string;
  name: string;
  onEditDistribution?: (id: number) => void;
  onViewSource?: (id: number) => void;
  periods: FundingPeriod[];
  showSources?: boolean;
  sourceBalances: SourceFundingBalances;
  sources: ProjectionFundingSource[];
}) {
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
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-lg font-semibold">Funding distribution</h4>
        {onEditDistribution && (
          <button
            aria-controls={
              editingDistribution ? 'distribution-editor-' + item.id : undefined
            }
            aria-expanded={editingDistribution}
            aria-label={
              (editingDistribution ? 'View' : 'Edit') +
              ' distribution for ' +
              name
            }
            className="btn btn-sm"
            id={'edit-funding-' + item.id}
            onClick={() => onEditDistribution(item.id)}
            type="button"
          >
            {editingDistribution ? (
              <EyeIcon aria-hidden="true" className="size-4" />
            ) : (
              <PencilSquareIcon aria-hidden="true" className="size-4" />
            )}
            {editingDistribution ? 'View distribution' : 'Edit distribution'}
          </button>
        )}
      </div>
      {distributionEditor}
      <div
        aria-label={
          name +
          (showSources ? ' funding timeline and balances' : ' funding timeline')
        }
        className="@container -mx-4 overflow-x-auto border-b border-main-border focus-visible:outline-2 focus-visible:outline-primary sm:-mx-5"
        role="region"
        tabIndex={0}
      >
        <div style={{ minWidth: chartMonths.length * 64 }}>
          {!distributionEditor && (
            <section aria-label={name + ' monthly funding'}>
              <div className="mb-2">
                <MonthLabels months={chartMonths} />
              </div>
              <div
                className="relative overflow-hidden rounded-md bg-base-200"
                style={{
                  height: Math.max(
                    160,
                    ...periods.map((p) => pieces(p, sources).length * 46 + 16)
                  ),
                }}
              >
                {periods.map((period) => {
                  const warnings = new Map<Fund, string>();
                  for (const { fund } of pieces(period, sources)) {
                    const balance =
                      typeof fund === 'number' && sourceBalances.get(fund);
                    if (!balance) {
                      continue;
                    }
                    const warning = assessment({
                      ...balance,
                      months: new Map(
                        [...balance.months].filter(
                          ([month]) =>
                            month >= period.startDate.slice(0, 7) &&
                            month <= period.endDate.slice(0, 7)
                        )
                      ),
                    });
                    if (warning) {
                      warnings.set(fund, warning);
                    }
                  }
                  const warningDescription = [...warnings]
                    .map(
                      ([fund, warning]) =>
                        `${fundName(sources, fund)}: ${warning}`
                    )
                    .join('. ');
                  return (
                    <div
                      aria-label={`${name}, ${periodLabel(period)}: ${describeSplit(period, sources)}${warningDescription ? `. Warning. ${warningDescription}` : ''}`}
                      className="absolute inset-y-2 flex min-w-[3px] flex-col justify-center gap-1.5 overflow-hidden px-1"
                      key={period.startDate}
                      role="group"
                      style={band(period, chartMonths)}
                    >
                      <BlockLayers
                        period={period}
                        solid
                        sources={sources}
                        warnings={warnings}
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
            </section>
          )}
          {showSources && (
            <section
              aria-label={name + ' funding source balances'}
              className="mt-5 min-w-0"
            >
              {associatedSources.length ? (
                <div aria-label="Funding source graphs" role="region">
                  <h4 className="sticky left-0 mb-3 w-[100cqw] px-3 text-lg font-semibold">
                    Funding sources
                  </h4>
                  <div className="border-b border-main-border pb-2">
                    <MonthLabels months={chartMonths} />
                  </div>
                  {associatedSources.map((source) => (
                    <div
                      className="space-y-2 border-b border-main-border py-3 text-sm last:border-0"
                      key={source.id}
                    >
                      <div className="sticky left-0 grid w-[100cqw] grid-cols-[minmax(0,1fr)_auto] items-start gap-4 bg-base-100 px-3">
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
                          {source.endDate && source.endDate < endDate && (
                            <span className="block text-xs font-normal">
                              Ends {dayLabel(source.endDate)}
                            </span>
                          )}
                        </div>
                        <div className="max-w-48 text-right">
                          <span className="block text-xs text-base-content/70">
                            Ending balance
                          </span>
                          <BalanceLabel after={sourceBalances.get(source.id)} />
                          <FundWarning
                            balance={sourceBalances.get(source.id)}
                          />
                        </div>
                      </div>
                      <BalanceTrend
                        after={sourceBalances}
                        before={sourceBalances}
                        id={source.id}
                        label={source.name}
                        months={chartMonths}
                        stroke={color(sources, source.id)}
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <p className="sticky left-0 w-[100cqw] rounded-md bg-base-200 p-4 text-sm">
                  No in-plan funding sources are assigned to this appointment.
                  Outside funding adds no cost to this plan.
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      {showSources && !!associatedSources.length && (
        <p className="mt-2 text-xs text-base-content/70">
          Balances include all plan costs for each source. Each chart uses its
          own scale.
        </p>
      )}
    </div>
  );
}
