import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { fundingMonths } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import { appointmentName } from '@/components/projections/staffing/staffing.ts';
import {
  AppointmentAlerts,
  getAppointmentAlerts,
} from '@/components/projections/staffing/AppointmentAlerts.tsx';
import {
  coverageText,
  type EditDistribution,
  eligibleShares,
  isBalanced,
  pct,
  type StaffingProps,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
import { staffingPeriods } from '@/lib/projectionAllocations.ts';
import { getAppointmentFundingShortfalls } from '@/lib/projectionFundingBalances.ts';
import { formatDate } from '@/lib/date.ts';
import {
  AppointmentsSidebar,
  type AppointmentSelection,
} from '@/components/projections/staffing/AppointmentsSidebar.tsx';
import { AppointmentFundingCharts } from '@/components/projections/staffing/AppointmentFundingCharts.tsx';
import { AllAppointmentsFunding } from '@/components/projections/staffing/AllAppointmentsFunding.tsx';

export function AppointmentWorkspace({
  months,
  onAdd,
  onEdit,
  onEditDistribution,
  onSelect: select,
  onViewSource,
  plan,
  selectedId,
  sourceBalances,
  window,
}: Pick<
  StaffingProps,
  'months' | 'onEdit' | 'onViewSource' | 'plan' | 'sourceBalances' | 'window'
> & {
  onAdd: () => void;
  onEditDistribution: EditDistribution;
  onSelect: (id: AppointmentSelection) => void;
  selectedId?: AppointmentSelection;
}) {
  const { appointments, fundingSources: sources } = plan.content;
  const forecastWindow = {
    endMonth: window.endDate.slice(0, 7),
    startMonth: window.startDate.slice(0, 7),
  };
  const people = appointments.map((item) => {
    const periods = staffingPeriods(item, sources, window);
    const alertCount = getAppointmentAlerts({
      appointment: item,
      months,
      periods,
      sourceBalances,
      sources,
      window,
    }).length;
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
    return {
      alertCount,
      item,
      label,
      name: appointmentName(plan, item),
      periods,
      warning,
    };
  });
  const selected = people.find((p) => p.item.id === selectedId) ?? people[0];
  const chartMonths = fundingMonths(forecastWindow);
  if (selectedId === 'all' && people.length) {
    return (
      <div className="flex min-w-0 flex-col overflow-clip rounded-xl border border-main-border bg-base-100 @3xl:flex-row">
        <AppointmentsSidebar
          onAdd={onAdd}
          onSelect={select}
          people={people}
          selectedId="all"
        />
        <AllAppointmentsFunding
          chartMonths={chartMonths}
          endDate={window.endDate}
          onEditDistribution={onEditDistribution}
          people={people}
          sourceBalances={sourceBalances}
          sources={sources}
        />
      </div>
    );
  }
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
  return (
    <div className="flex min-w-0 flex-col overflow-clip rounded-xl border border-main-border bg-base-100 @3xl:flex-row">
      <AppointmentsSidebar
        onAdd={onAdd}
        onSelect={select}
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
            <div className="flex flex-wrap items-center gap-2">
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
        <AppointmentFundingCharts
          appointment={item}
          chartMonths={chartMonths}
          endDate={window.endDate}
          name={name}
          onEditDistribution={onEditDistribution}
          onViewSource={onViewSource}
          periods={periods}
          sourceBalances={sourceBalances}
          sources={sources}
        />
      </section>
    </div>
  );
}
