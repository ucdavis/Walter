import {
  allocationPercentText,
  replaceAppointmentFunding,
  type AllocationShare,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import type { AppointmentOperation } from '@/lib/projectionAppointments.ts';
import type { ProjectionFundingSource } from '@/queries/projections.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import { isPlanningDate } from '@/lib/date.ts';
import { projectionSeriesColor } from '@/components/projections/projectionFormatting.ts';

export const assistantViews = {
  ask: { label: 'I · Timeline', manual: 'blocks', title: 'Team timeline' },
  cards: { label: 'L · Cards', manual: 'blocks', title: 'Team timeline' },
  desk: {
    label: 'J · Worksheet',
    manual: 'worksheet',
    title: 'Funding by appointment',
  },
  review: {
    label: 'K · Walkthrough',
    manual: undefined,
    title: 'Staffing review',
  },
} as const;
export type WarningReview = {
  onChange: (open: boolean) => void;
  open: boolean;
};
export type AssistantView = keyof typeof assistantViews;
export function isAssistantView(view?: unknown): view is AssistantView {
  return typeof view === 'string' && Object.hasOwn(assistantViews, view);
}

export type StaffingView =
  | AssistantView
  | 'option1'
  | 'guided'
  | 'calendar'
  | 'worksheet'
  | 'paint'
  | 'choices'
  | 'blocks'
  | 'board'
  | 'scenario';
export type Dates = Pick<FundingPeriod, 'startDate' | 'endDate'>;
export type Sources = ProjectionFundingSource[];
export type SourceId = number | null;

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
  return isBalanced(total)
    ? '100% assigned'
    : total < 1
      ? pct(1 - total) + ' unassigned'
      : pct(total) + ' assigned';
}

export function dateError(dates: Dates, limit: Dates) {
  if (!isPlanningDate(dates.startDate) || !isPlanningDate(dates.endDate)) {
    return 'Enter a start date and an end date.';
  }
  if (dates.startDate > dates.endDate) {
    return 'The end date must be on or after the start date.';
  }
  if (dates.startDate < limit.startDate || dates.endDate > limit.endDate) {
    return 'Choose dates within ' + periodLabel(limit) + '.';
  }
  return null;
}

export function parsePercent(text: string, original?: number) {
  if (original !== undefined && text === allocationPercentText(original)) {
    return original;
  }
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(text.trim())) {
    return Number.NaN;
  }
  return Number(text) / 100;
}

/** Apply all periods to a temporary session first so a failed row cannot leave a partial edit. */
export function changeFunding(
  appointmentId: number,
  changes: FundingPeriod[]
): AppointmentOperation {
  return (session) => {
    let next = session;
    for (const { endDate, shares, startDate } of changes) {
      const result = replaceAppointmentFunding(
        next,
        appointmentId,
        { endDate, startDate },
        shares
      );
      if (!result.ok) {
        return result;
      }
      next = result.session;
    }
    return { ok: true, session: next };
  };
}
