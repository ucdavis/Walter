import { useState } from 'react';
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { FundingTimeline } from '@/components/projections/FundingTimeline.tsx';
import {
  fundingMonthLabel,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import { appointmentName } from '@/components/projections/staffing/directFunding.ts';
import { type LiveProps } from '@/components/projections/staffing/TimelinePaint.tsx';
import { AppointmentAlerts } from '@/components/projections/staffing/AppointmentAlerts.tsx';
import {
  BalanceLabel,
  BalanceTrend,
  FundLabel,
  FundWarning,
} from '@/components/projections/staffing/TeamTools.tsx';
import {
  color,
  coverageText,
  dayLabel,
  eligibleShares,
  isBalanced,
  pct,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
import { staffingPeriods } from '@/lib/projectionAllocations.ts';
import { getAppointmentFundingShortfalls } from '@/lib/projectionFundingBalances.ts';
import { formatDate } from '@/lib/date.ts';
import { AppointmentsSidebar } from '@/components/projections/staffing/AppointmentsSidebar.tsx';

export function AppointmentWorkspace({
  months,
  onAdd,
  onEdit,
  onEditFunding,
  onViewSource,
  plan,
  sourceBalances,
  window,
}: Pick<
  LiveProps,
  'months' | 'onEdit' | 'onViewSource' | 'plan' | 'sourceBalances' | 'window'
> & { onAdd: () => void; onEditFunding: (id: number, month: string) => void }) {
  const { appointments, fundingSources: sources } = plan.content;
  const [selectedId, select] = useState(appointments[0]?.id);
  const [selectedMonth, selectMonth] = useState<string>();
  const forecastWindow = {
    endMonth: window.endDate.slice(0, 7),
    startMonth: window.startDate.slice(0, 7),
  };
  const people = appointments.map((item) => {
    const periods = staffingPeriods(item, sources, window);
    const issue = periods.find(
      (p) => !isBalanced(totalShare(eligibleShares(p, sources)))
    );
    const funding = months.filter((m) => m.appointmentId === item.id);
    const shortfalls = getAppointmentFundingShortfalls(funding, sourceBalances);
    const unknown = funding.some((month) =>
      month.shares.some(
        (share) =>
          share.percent > 0 &&
          share.fundingSourceId !== null &&
          sourceBalances.get(share.fundingSourceId)?.basis === 'unknown'
      )
    );
    const warning =
      !!issue ||
      !!shortfalls.length ||
      unknown ||
      item.monthlySalary === null ||
      item.hasUnmatchedFunding;
    const label =
      item.monthlySalary === null
        ? 'Salary needed'
        : item.hasUnmatchedFunding
          ? 'Unmatched funding'
          : issue
            ? coverageText(totalShare(eligibleShares(issue, sources)))
            : shortfalls.length
              ? 'Budget shortfall'
              : unknown
                ? 'Check budget'
                : periods.length
                  ? null
                  : 'Outside forecast';
    return { item, label, name: appointmentName(plan, item), periods, warning };
  });
  const selected = people.find((p) => p.item.id === selectedId) ?? people[0];
  if (!selected) {
    return (
      <div className="flex min-w-0 flex-col overflow-clip rounded-xl border border-main-border bg-base-100 @3xl:flex-row">
        <AppointmentsSidebar
          onAdd={onAdd}
          onSelect={select}
          people={people}
          selectedId={selectedId}
        />
        <p className="min-w-0 flex-1 p-4 text-sm sm:p-5">
          Add an appointment to start planning its funding.
        </p>
      </div>
    );
  }
  const { item, periods } = selected;
  const name = appointmentName(plan, item);
  const associatedSources = sources.filter((source) =>
    item.allocations.some(
      (allocation) =>
        allocation.fundingSourceId === source.id && allocation.percent > 0
    )
  );
  const chartMonths = fundingMonths(forecastWindow);
  const columns = 'grid grid-cols-[9rem_minmax(0,1fr)_8rem] items-center';
  return (
    <div className="flex min-w-0 flex-col overflow-clip rounded-xl border border-main-border bg-base-100 @3xl:flex-row">
      <AppointmentsSidebar
        onAdd={onAdd}
        onSelect={(id) => {
          select(id);
          selectMonth(undefined);
        }}
        people={people}
        selectedId={item.id}
      />
      <section
        aria-label={name + ' funding details'}
        className="min-w-0 flex-1 space-y-5 p-4 sm:p-5"
      >
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold wrap-anywhere">{name}</h3>
              {item.title && (
                <p className="mt-1 text-sm text-base-content/70">
                  {item.title}
                </p>
              )}
            </div>
            <button
              aria-haspopup="dialog"
              aria-label={'Edit appointment for ' + name}
              className="btn btn-sm"
              id={'edit-appointment-' + item.id}
              onClick={() => onEdit(item.id)}
              type="button"
            >
              <PencilSquareIcon aria-hidden="true" className="size-4" />
              Edit appointment
            </button>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            {[
              [
                'Annual salary',
                item.monthlySalary === null
                  ? 'Needs input'
                  : money(item.monthlySalary * 12),
              ],
              ['CBR', pct(item.cbrRate)],
              ['FTE', item.fte],
              ['Appointment end', formatDate(item.endDate, 'Not set')],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-base-content/70">{label}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <AppointmentAlerts
          appointment={item}
          months={months}
          name={name}
          onViewSource={onViewSource}
          periods={periods}
          sourceBalances={sourceBalances}
          sources={sources}
          window={window}
        />
        <div>
          <div className="-mx-4 border-b border-main-border px-4 py-3 sm:-mx-5 sm:px-5">
            <FundingTimeline
              appointment={item}
              forecastWindow={forecastWindow}
              key={item.id}
              months={months}
              onEdit={(month) => {
                selectMonth(month);
                onEditFunding(item.id, month);
              }}
              selectedMonth={selectedMonth}
              sourceBalances={sourceBalances}
              sources={sources}
              unframed
            />
          </div>
          <section
            aria-label={name + ' funding source balances'}
            className="mt-4 min-w-0 space-y-2"
          >
            {associatedSources.length ? (
              <>
                <div
                  aria-label="Funding source graphs"
                  className="-mx-4 overflow-x-auto border-b border-main-border sm:-mx-5"
                  role="region"
                  tabIndex={0}
                >
                  <div
                    style={{
                      minWidth: Math.max(480, 272 + chartMonths.length * 32),
                    }}
                  >
                    <div
                      className={
                        columns +
                        ' border-b border-main-border py-2 text-sm font-semibold'
                      }
                    >
                      <span className="px-3">Funding source</span>
                      <div className="flex text-xs">
                        {chartMonths.map((month) => (
                          <span className="flex-1 text-center" key={month}>
                            <span className="block">
                              {fundingMonthLabel(month).split(' ')[0]}
                            </span>
                            <span className="text-base-content/70">
                              {month.slice(2, 4)}
                            </span>
                          </span>
                        ))}
                      </div>
                      <span className="px-3">Ending balance</span>
                    </div>
                    {associatedSources.map((source) => (
                      <div
                        className={
                          columns +
                          ' border-b border-main-border py-2 text-sm last:border-0'
                        }
                        key={source.id}
                      >
                        <div className="min-w-0 px-3 font-semibold">
                          {onViewSource ? (
                            <button
                              className="text-left hover:underline"
                              onClick={() => onViewSource(source.id)}
                              type="button"
                            >
                              <FundLabel fund={source.id} sources={sources} />
                            </button>
                          ) : (
                            <FundLabel fund={source.id} sources={sources} />
                          )}
                          {source.endDate &&
                            source.endDate < window.endDate && (
                              <span className="block text-xs font-normal">
                                Ends {dayLabel(source.endDate)}
                              </span>
                            )}
                        </div>
                        <BalanceTrend
                          after={sourceBalances}
                          before={sourceBalances}
                          id={source.id}
                          label={source.name}
                          months={chartMonths}
                          stroke={color(sources, source.id)}
                        />
                        <div className="px-3">
                          <BalanceLabel after={sourceBalances.get(source.id)} />
                          <FundWarning
                            balance={sourceBalances.get(source.id)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-base-content/70">
                  Balances include all plan costs for each source. Each chart
                  uses its own scale.
                </p>
              </>
            ) : (
              <p className="rounded-md bg-base-200 p-4 text-sm">
                No in-plan funding sources are assigned to this appointment.
                Outside funding adds no cost to this plan.
              </p>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}
