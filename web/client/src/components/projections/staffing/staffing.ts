import type {
  AllocationShare,
  FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import type {
  ProjectionAppointment,
  ProjectionDraft,
  ProjectionFundingSource,
} from '@/queries/projections.ts';
import type { AppointmentFundingMonth } from '@/lib/piProjection.ts';
import type { SourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import { projectionSeriesColor } from '@/components/projections/projectionFormatting.ts';

export type Dates = Pick<FundingPeriod, 'startDate' | 'endDate'>;
export type EditDistribution = (id: number, period: FundingPeriod) => void;
export type Sources = ProjectionFundingSource[];
export type SourceId = number | null;
export interface StaffingProps {
  months: AppointmentFundingMonth[];
  onEdit: (id: number) => void;
  onViewSource?: (id: number) => void;
  plan: ProjectionDraft;
  sourceBalances: SourceFundingBalances;
  window: Dates;
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
  year: 'numeric',
});
const percentFormat = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
  style: 'percent',
});
export const pct = (value: number) => percentFormat.format(value);
export const dayLabel = (date: string) =>
  dateFormat.format(new Date(date + 'T00:00:00Z'));
export const periodLabel = ({ endDate, startDate }: Dates) =>
  startDate === endDate
    ? dayLabel(startDate)
    : dateFormat.formatRange(
        new Date(startDate + 'T00:00:00Z'),
        new Date(endDate + 'T00:00:00Z')
      );

export const sourceName = (sources: Sources, id: SourceId) => {
  if (id === null) {
    return 'Outside this plan';
  }
  const source = sources.find((s) => s.id === id);
  if (!source) {
    return 'Missing source';
  }
  return sources.some((s) => s.id !== id && s.name === source.name)
    ? sourceLabel(source) +
        ' · ' +
        ([source.projectNumber, source.taskNumber]
          .filter(Boolean)
          .join(' / ') || 'Source ' + id)
    : source.name;
};
export const color = (sources: Sources, id: SourceId) =>
  id === null
    ? 'var(--color-neutral)'
    : projectionSeriesColor(sources.findIndex((source) => source.id === id));

export function covers(source: ProjectionFundingSource, dates: Dates) {
  return (
    (!source.startDate || source.startDate <= dates.startDate) &&
    (!source.endDate || source.endDate >= dates.endDate)
  );
}

// A newly selected source can start or expire inside a previously uniform period.
export function variesByDate(period: FundingPeriod, sources: Sources) {
  return sources.some(
    (s) =>
      !covers(s, period) &&
      (!s.startDate || s.startDate <= period.endDate) &&
      (!s.endDate || s.endDate >= period.startDate) &&
      shareOf(period.shares, s.id) > 0
  );
}

export function eligibleShares(period: FundingPeriod, sources: Sources) {
  return period.shares.filter(
    ({ fundingSourceId: id, percent }) =>
      percent > 0 &&
      (id === null || sources.some((s) => s.id === id && covers(s, period)))
  );
}
export const totalShare = (shares: AllocationShare[]) =>
  shares.reduce((total, s) => total + s.percent, 0);
export const shareOf = (shares: AllocationShare[], id: SourceId) =>
  totalShare(shares.filter((s) => s.fundingSourceId === id));
export const isBalanced = (total: number) => Math.abs(total - 1) <= 1e-9;
export function coverageText(total: number) {
  if (isBalanced(total)) {
    return '100% assigned';
  }
  if (total < 1) {
    const gap = pct(1 - total);
    return (gap === '0%' ? '<0.01%' : gap) + ' unassigned';
  }
  const assigned = pct(total);
  return (assigned === '100%' ? '>100%' : assigned) + ' assigned';
}

export function appointmentName(
  plan: ProjectionDraft,
  appointment: ProjectionAppointment
) {
  const sameName = plan.content.appointments.filter(
    (a) => a.id !== appointment.id && a.name === appointment.name
  );
  if (!sameName.length) {
    return appointment.name;
  }
  const detail = appointment.positionNumber || appointment.title;
  const needsId =
    !detail || sameName.some((a) => (a.positionNumber || a.title) === detail);
  return [appointment.name, detail, needsId && 'Appointment ' + appointment.id]
    .filter(Boolean)
    .join(' · ');
}
