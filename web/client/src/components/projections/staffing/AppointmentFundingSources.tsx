import { useId, useMemo } from 'react';
import { ArrowRightIcon } from '@heroicons/react/24/outline';
import { color, dayLabel } from '@/components/projections/staffing/staffing.ts';
import {
  fundName,
  fundingBalancesForScope,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  BalanceLabel,
  BalanceTrend,
  FundWarning,
} from '@/components/projections/staffing/TeamTools.tsx';
import type {
  SourceFundingBalance,
  SourceFundingBalances,
} from '@/lib/projectionFundingBalances.ts';
import type {
  ProjectionAppointment,
  ProjectionFundingSource,
} from '@/queries/projections.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { projectionFundingSourceNameTooltip } from '@/shared/tooltips.ts';

function SourceName({
  name,
  onView,
  swatch,
}: {
  name: string;
  onView?: () => void;
  swatch: string;
}) {
  return (
    <div className="flex items-start gap-2 font-semibold wrap-anywhere">
      <span
        aria-hidden="true"
        className="mt-1 size-3 shrink-0 rounded-sm"
        style={{ backgroundColor: swatch }}
      />
      <TooltipLabel
        asChild
        label={
          onView ? (
            <button
              className="flex cursor-pointer items-center gap-1.5 text-left hover:text-primary focus-visible:outline-2 focus-visible:outline-primary"
              onClick={onView}
              type="button"
            >
              {name}
              <ArrowRightIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-neutral"
              />
            </button>
          ) : (
            <span tabIndex={0}>{name}</span>
          )
        }
        tooltip={projectionFundingSourceNameTooltip(name)}
      />
    </div>
  );
}

function BalanceCell({
  balance,
  label,
}: {
  balance?: SourceFundingBalance;
  label: string;
}) {
  return (
    <td className="pl-5 text-left @xs:pl-0 @xs:text-right @max-3xl:wrap-anywhere @3xl:px-2 @3xl:whitespace-nowrap">
      <span
        aria-hidden="true"
        className="mb-0.5 block text-xs text-base-content/75 @3xl:hidden"
      >
        {label}
      </span>
      <BalanceLabel after={balance} />
    </td>
  );
}

export function AppointmentFundingSources({
  appointment,
  chartMonths,
  endDate,
  name,
  onViewSource,
  sourceBalances,
  sources,
}: {
  appointment: ProjectionAppointment;
  chartMonths: string[];
  endDate: string;
  name: string;
  onViewSource?: (id: number) => void;
  sourceBalances: SourceFundingBalances;
  sources: ProjectionFundingSource[];
}) {
  const headingId = useId();
  const personnelBalances = useMemo(
    () => fundingBalancesForScope(sourceBalances, 'personnel'),
    [sourceBalances]
  );
  const associatedSources = sources.filter((source) =>
    appointment.allocations.some(
      (allocation) =>
        allocation.fundingSourceId === source.id && allocation.percent > 0
    )
  );
  return (
    <section aria-label={name + ' funding source balances'} className="mt-5">
      {associatedSources.length ? (
        <div aria-label="Funding source graphs" role="region">
          <h4
            className="border-b border-main-border pb-3 text-lg font-semibold @3xl:border-0"
            id={headingId}
          >
            Funding sources
          </h4>
          <table
            aria-labelledby={headingId}
            className="w-full text-sm @max-3xl:block"
          >
            <thead className="walter-table-header @max-3xl:sr-only">
              <tr>
                <th className="w-1/2 text-left" scope="col">
                  Source
                </th>
                <th className="w-1/5 min-w-40 text-center" scope="col">
                  Project balance trend
                </th>
                <th className="text-right" scope="col">
                  Project total
                </th>
                <th className="text-right" scope="col">
                  Personnel total
                </th>
              </tr>
            </thead>
            <tbody className="@max-3xl:block">
              {associatedSources.map((source) => {
                const sourceColor = color(sources, source.id);
                const personnel = personnelBalances.get(source.id);
                return (
                  <tr
                    className="grid grid-cols-2 items-center gap-2 border-b border-main-border py-4 @xs:grid-cols-[minmax(4rem,1fr)_auto_auto] @xs:gap-x-5 @xs:gap-y-3 @3xl:table-row @3xl:*:py-3"
                    key={source.id}
                  >
                    <th
                      className="col-span-full text-left font-normal @3xl:px-2"
                      scope="row"
                    >
                      <SourceName
                        name={fundName(sources, source.id)}
                        onView={onViewSource && (() => onViewSource(source.id))}
                        swatch={sourceColor}
                      />
                      <div className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-1 pl-5 text-xs text-base-content/75 empty:hidden">
                        {source.endDate && source.endDate < endDate && (
                          <span>Ends {dayLabel(source.endDate)}</span>
                        )}
                        <FundWarning balance={personnel} />
                      </div>
                    </th>
                    <td className="min-w-0 @max-xs:col-span-full @max-xs:ml-4 @max-xs:max-w-3/4 @3xl:px-5">
                      <BalanceTrend
                        after={sourceBalances}
                        before={sourceBalances}
                        compact
                        id={source.id}
                        label={source.name}
                        months={chartMonths}
                        stroke={sourceColor}
                      />
                    </td>
                    <BalanceCell
                      balance={sourceBalances.get(source.id)}
                      label="Project total"
                    />
                    <BalanceCell balance={personnel} label="Personnel total" />
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="rounded-md bg-base-200 p-4 text-sm">
          No in-plan funding sources are assigned to this appointment. Outside
          funding adds no cost to this plan.
        </p>
      )}
    </section>
  );
}
