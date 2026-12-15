import type { ReactNode } from 'react';
import { ArrowRightIcon } from '@heroicons/react/24/outline';
import { ExpandableAlert } from '@/components/projections/ExpandableAlert.tsx';
import { budgetShortfallLabel } from '@/components/projections/AppointmentBudgetWarnings.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import { CoverageNote } from '@/components/projections/staffing/FundingHelp.tsx';
import {
  dayLabel,
  eligibleShares,
  isBalanced,
  periodLabel,
  sourceName,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
import type { LiveProps } from '@/components/projections/staffing/TimelinePaint.tsx';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import { getAppointmentFundingShortfalls } from '@/lib/projectionFundingBalances.ts';
import type { ProjectionAppointment } from '@/queries/projections.ts';

type FundingAlert = {
  action?: string;
  content: ReactNode;
  key: string;
  sourceId?: number;
  title: string;
  tone: 'error' | 'info' | 'warning';
};

export function AppointmentAlerts({
  appointment,
  months,
  name,
  onViewSource,
  periods,
  sourceBalances,
  sources,
  window,
}: Pick<LiveProps, 'months' | 'onViewSource' | 'sourceBalances' | 'window'> & {
  appointment: ProjectionAppointment;
  name: string;
  periods: FundingPeriod[];
  sources: LiveProps['plan']['content']['fundingSources'];
}) {
  const alerts: FundingAlert[] = [];
  const funding = months.filter(
    (month) => month.appointmentId === appointment.id
  );
  if (appointment.monthlySalary === null) {
    alerts.push({
      content:
        'Use Edit appointment to enter a salary and include pay in the forecast.',
      key: 'salary',
      title: 'Salary needed',
      tone: 'error',
    });
  }
  if (appointment.hasUnmatchedFunding) {
    alerts.push({
      content:
        'An imported funding task could not be matched; review unallocated funding.',
      key: 'unmatched',
      title: 'Unmatched funding',
      tone: 'warning',
    });
  }
  if (!periods.length) {
    alerts.push({
      content:
        appointment.startDate && appointment.startDate > window.endDate
          ? `Appointment starts ${dayLabel(appointment.startDate)}, after the forecast ends ${dayLabel(window.endDate)}.`
          : `This appointment has no active dates in the forecast (${periodLabel(window)}).`,
      key: 'inactive',
      title: 'Outside forecast',
      tone: 'info',
    });
  } else if (!appointment.allocations.length) {
    alerts.push({
      content: 'No funding assigned. Select a monthly card to assign funding.',
      key: 'unassigned',
      title: 'Not fully funded',
      tone: 'warning',
    });
  } else {
    for (const [index, period] of periods.entries()) {
      const active = eligibleShares(period, sources);
      const total = totalShare(active);
      const unavailable = period.shares.some(
        (share) => share.percent > 0 && !active.includes(share)
      );
      if (isBalanced(total) && !unavailable) {
        continue;
      }
      alerts.push({
        content: (
          <CoverageNote
            period={period}
            previous={periods[index - 1]}
            sources={sources}
          />
        ),
        key: 'coverage-' + period.startDate,
        title:
          (total > 1 && !isBalanced(total)
            ? 'Overallocated funding'
            : isBalanced(total)
              ? 'Funding source unavailable'
              : 'Not fully funded') +
          ' · ' +
          periodLabel(period),
        tone: total > 1 ? 'error' : 'warning',
      });
    }
  }
  const shortfalls = getAppointmentFundingShortfalls(funding, sourceBalances);
  for (const source of sources) {
    const matching = shortfalls
      .filter((warning) => warning.fundingSourceId === source.id)
      .sort((a, b) => a.month.localeCompare(b.month));
    if (matching.length) {
      const first = matching[0];
      const missing = [
        ...new Set(
          matching.flatMap((warning) =>
            warning.personnelDeficits
              .filter((deficit) => deficit.missingBudget)
              .map((deficit) => deficit.category)
          )
        ),
      ];
      alerts.push({
        action:
          first.basis === 'categories'
            ? 'View shortfalls'
            : 'View funding outlook',
        content: (
          <>
            {missing.length > 0 && (
              <p>No recorded {missing.join(' or ')} budget.</p>
            )}
            <p>
              {first.basis === 'categories'
                ? `Salary or fringe budget warnings begin ${fundingMonthLabel(first.month)}. Review category balances for the monthly amounts.`
                : `Projected balance is ${money(first.remaining)} in ${fundingMonthLabel(first.month)}. Review spending on this shared source.`}
            </p>
          </>
        ),
        key: 'budget-' + source.id,
        sourceId: source.id,
        title:
          (missing.length
            ? 'Missing ' + missing.join(' and ') + ' budget'
            : budgetShortfallLabel(matching)) +
          ' · ' +
          sourceName(sources, source.id),
        tone: 'error',
      });
    }
    if (
      sourceBalances.get(source.id)?.basis === 'unknown' &&
      funding.some((month) =>
        month.shares.some(
          (share) => share.fundingSourceId === source.id && share.percent > 0
        )
      )
    ) {
      alerts.push({
        action: 'View source balance',
        content:
          'Confirm whether salary and fringe have separate limits. The source’s total balance is available in its outlook.',
        key: 'unknown-' + source.id,
        sourceId: source.id,
        title: 'Budget rules unknown · ' + sourceName(sources, source.id),
        tone: 'info',
      });
    }
  }
  if (!alerts.length) {
    return null;
  }
  return (
    <section aria-label={name + ' alerts'} className="space-y-2">
      <h4 className="font-semibold">Alerts</h4>
      {alerts.map((alert) => (
        <ExpandableAlert
          key={appointment.id + ':' + alert.key}
          label={alert.title}
          title={<h5 className="truncate">{alert.title}</h5>}
          tone={alert.tone}
        >
          <div className="mt-1 space-y-1">{alert.content}</div>
          {onViewSource && alert.sourceId !== undefined && (
            <button
              className="btn mt-3"
              onClick={() => onViewSource(alert.sourceId!)}
              type="button"
            >
              {alert.action}
              <ArrowRightIcon aria-hidden="true" className="size-4" />
            </button>
          )}
        </ExpandableAlert>
      ))}
    </section>
  );
}
