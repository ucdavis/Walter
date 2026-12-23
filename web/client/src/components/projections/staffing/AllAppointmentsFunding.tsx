import { useId, useState } from 'react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { AppointmentFundingCharts } from '@/components/projections/staffing/AppointmentFundingCharts.tsx';
import type { EditDistribution } from '@/components/projections/staffing/staffing.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import type { SourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import type {
  ProjectionAppointment,
  ProjectionFundingSource,
} from '@/queries/projections.ts';

export function AllAppointmentsFunding({
  chartMonths,
  endDate,
  onEditDistribution,
  people,
  sourceBalances,
  sources,
}: {
  chartMonths: string[];
  endDate: string;
  onEditDistribution: EditDistribution;
  people: {
    item: ProjectionAppointment;
    label: string | null;
    name: string;
    periods: FundingPeriod[];
    warning: boolean;
  }[];
  sourceBalances: SourceFundingBalances;
  sources: ProjectionFundingSource[];
}) {
  const panelId = useId();
  const [expanded, setExpanded] = useState(
    () => new Set(people.map(({ item }) => item.id))
  );
  const allExpanded = people.every(({ item }) => expanded.has(item.id));
  return (
    <section aria-label="All appointment funding" className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-main-border p-4 sm:p-5">
        <div>
          <h3 className="text-lg font-semibold">All appointments</h3>
          <p className="mt-1 text-sm text-base-content/70">
            {people.length}{' '}
            {people.length === 1 ? 'appointment' : 'appointments'}
          </p>
        </div>
        <button
          className="btn btn-sm"
          onClick={() =>
            setExpanded(
              allExpanded
                ? new Set()
                : new Set(people.map(({ item }) => item.id))
            )
          }
          type="button"
        >
          {allExpanded ? 'Collapse all' : 'Expand all'}
        </button>
      </div>
      {people.map((person) => {
        const { item, name, periods } = person;
        const open = expanded.has(item.id);
        const id = `${panelId}-${item.id}`;
        return (
          <article
            className="min-w-0 border-b border-main-border last:border-b-0"
            key={item.id}
          >
            <h4>
              <button
                aria-controls={id}
                aria-expanded={open}
                aria-label={'Funding distribution for ' + name}
                className="flex w-full items-center gap-3 p-4 text-left hover:bg-base-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-5"
                onClick={() =>
                  setExpanded((current) => {
                    const next = new Set(current);
                    if (next.has(item.id)) {
                      next.delete(item.id);
                    } else {
                      next.add(item.id);
                    }
                    return next;
                  })
                }
                type="button"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold wrap-anywhere">
                    {name}
                  </span>
                  {item.title && (
                    <span className="mt-1 block text-sm text-base-content/70">
                      {item.title}
                    </span>
                  )}
                </span>
                {person.label && (
                  <span
                    className={
                      'hidden text-sm sm:block ' +
                      (person.warning
                        ? 'badge badge-warning badge-soft h-auto py-0.5 text-base-content'
                        : 'text-base-content/70')
                    }
                  >
                    {person.label}
                  </span>
                )}
                <ChevronDownIcon
                  aria-hidden="true"
                  className={
                    'size-5 shrink-0 transition-transform ' +
                    (open ? 'rotate-180' : '')
                  }
                />
              </button>
            </h4>
            <div hidden={!open} id={id}>
              {open && (
                <div className="px-4 pb-4 sm:px-5 sm:pb-5">
                  <AppointmentFundingCharts
                    appointment={item}
                    chartMonths={chartMonths}
                    endDate={endDate}
                    name={name}
                    onEditDistribution={onEditDistribution}
                    periods={periods}
                    showSources={false}
                    sourceBalances={sourceBalances}
                    sources={sources}
                  />
                </div>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
