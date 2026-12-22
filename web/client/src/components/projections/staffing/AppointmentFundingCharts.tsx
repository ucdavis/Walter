import { useId } from 'react';
import {
  PencilSquareIcon,
  RectangleStackIcon,
} from '@heroicons/react/24/outline';
import {
  fundingMonthLabel,
  fundingMonthRange,
} from '@/components/projections/fundingTimelineDates.ts';
import { AppointmentFundingSources } from '@/components/projections/staffing/AppointmentFundingSources.tsx';
import { FundingDistributionBars } from '@/components/projections/staffing/FundingDistributionBars.tsx';
import { distributionBands } from '@/components/projections/staffing/teamFunding.ts';
import {
  type EditDistribution,
  periodLabel,
} from '@/components/projections/staffing/staffing.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import type { SourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import type {
  ProjectionAppointment,
  ProjectionFundingSource,
} from '@/queries/projections.ts';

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
  const hintId = useId();
  const bands = distributionBands(periods, sources);
  const minWidth = chartMonths.length * 64;
  const height = Math.max(
    160,
    ...bands.map(
      ({ open, period }) => (period.shares.length + Number(open > 0)) * 46 + 16
    )
  );
  return (
    <div className="group/distribution @container">
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <h4 className="text-lg font-semibold">Funding distribution</h4>
        {bands.length > 0 && (
          <p
            className="flex items-center gap-1.5 text-sm text-primary motion-safe:transition-[visibility] @3xl:pointer-fine:invisible group-has-[[aria-haspopup=dialog]:is(:hover,:focus-visible)]/distribution:visible"
            id={hintId}
          >
            <RectangleStackIcon
              aria-hidden="true"
              className="size-4 shrink-0"
            />
            Select any bar to open the editor with all funds for that date
            range.
          </p>
        )}
      </div>
      <div className="-mx-4 border-main-border last:border-b sm:-mx-5">
        <div
          aria-describedby={bands.length ? hintId : undefined}
          aria-label={name + ' funding timeline'}
          className="@container overflow-x-auto focus-visible:outline-2 focus-visible:outline-primary"
          id={'funding-' + item.id}
          role="region"
          tabIndex={0}
        >
          <div style={{ minWidth }}>
            <section aria-label={name + ' monthly funding'}>
              <div className="mb-2">
                <MonthLabels months={chartMonths} />
              </div>
              <div
                className="funding-ranges relative grid"
                style={{
                  gridTemplateColumns: `repeat(${chartMonths.length}, minmax(0, 1fr))`,
                }}
              >
                <div
                  className={
                    bands.length ? 'col-span-full mb-9' : 'col-span-full'
                  }
                  style={{ height }}
                >
                  {!bands.length && (
                    <p className="flex h-full items-center justify-center rounded-md bg-base-200 px-3 text-sm text-base-content/70">
                      Appointment is outside the forecast period.
                    </p>
                  )}
                </div>
                {bands.map(({ open, period }) => {
                  const left = axis(period.startDate, chartMonths);
                  const width = axis(period.endDate, chartMonths, true) - left;
                  const position = { left: left + '%', width: width + '%' };
                  // Keep narrow bars on the day axis. Grid auto-placement stacks their controls near the same month.
                  const narrow = (width * minWidth) / 100 < 56;
                  const month = chartMonths.indexOf(
                    period.startDate.slice(0, 7)
                  );
                  const onEdit = () => onEditDistribution(item.id, period);
                  return (
                    <div
                      className={`funding-range flex rounded-md text-base-content/85 ${narrow ? 'flex-wrap items-center justify-center gap-1 p-1' : 'absolute inset-y-0 flex-col gap-2 pt-2 motion-safe:transition'}`}
                      key={period.startDate}
                      style={
                        narrow
                          ? {
                              gridColumn: `${Math.max(1, month)} / ${Math.min(chartMonths.length + 1, month + 3)}`,
                            }
                          : { ...position, gridRow: '1 / 2' }
                      }
                    >
                      <FundingDistributionBars
                        barPosition={
                          narrow ? { ...position, height } : undefined
                        }
                        name={name}
                        onEdit={onEdit}
                        open={open}
                        period={period}
                        sourceBalances={sourceBalances}
                        sources={sources}
                      />
                      <button
                        aria-haspopup="dialog"
                        aria-label={`Edit distribution for ${name}, ${periodLabel(period)}`}
                        className="flex min-h-9 cursor-pointer items-center gap-1 self-center text-xs font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                        id={`edit-funding-${item.id}-${period.startDate}-${period.endDate}`}
                        onClick={onEdit}
                        type="button"
                      >
                        <PencilSquareIcon
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        <span className="underline underline-offset-2">
                          {narrow ? periodLabel(period) : 'Edit'}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      </div>
      {showSources && (
        <AppointmentFundingSources
          appointment={item}
          chartMonths={chartMonths}
          endDate={endDate}
          name={name}
          onViewSource={onViewSource}
          sourceBalances={sourceBalances}
          sources={sources}
        />
      )}
    </div>
  );
}
