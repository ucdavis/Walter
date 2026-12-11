import type { Ref } from 'react';
import { SourceCategoryShortfallWarning } from '@/components/projections/SourceCategoryShortfallWarning.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import type { SourceOutlook } from '@/lib/projectionOutlook.ts';
import type { ProjectionNavigation } from '@/lib/projectionWorkspace.ts';

const dateLabel = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    year: 'numeric',
  });

export function SourceOutlookHeader({
  headingRef,
  onNavigate,
  onViewCategoryBalances,
  outlook,
  planStartDate,
}: {
  headingRef?: Ref<HTMLHeadingElement>;
  onNavigate: (location: ProjectionNavigation) => void;
  onViewCategoryBalances: (id: number) => void;
  outlook: SourceOutlook;
  planStartDate: string;
}) {
  const { source } = outlook;
  const dates = [
    source.startDate && source.startDate > planStartDate
      ? `Funding starts ${dateLabel(source.startDate)}`
      : null,
    source.endDate ? `Funding ends ${dateLabel(source.endDate)}` : null,
  ].filter(Boolean);
  return (
    <div className="space-y-2">
      <h3
        className="scroll-mt-24 text-lg font-semibold break-words"
        ref={headingRef}
        tabIndex={-1}
      >
        {outlook.label}
      </h3>
      {dates.length > 0 && (
        <p className="text-sm text-base-content/85">{dates.join(' · ')}</p>
      )}
      {(outlook.firstShortfallMonth ||
        outlook.categoryShortfalls.length === 0) && (
        <p
          className={`text-sm ${outlook.firstShortfallMonth ? 'text-error' : 'text-base-content/85'}`}
        >
          {outlook.firstShortfallMonth
            ? `First below zero in ${fundingMonthLabel(outlook.firstShortfallMonth)}`
            : outlook.outside
              ? 'Outside forecast period. Its entered funding and allocations remain saved.'
              : outlook.endBalance === null
                ? 'No forecast data in this period'
                : outlook.fundingBasis === 'unknown'
                  ? 'Overall balance stays within funding; category budgets unverified'
                  : 'Stays within funding throughout this plan'}
        </p>
      )}
      <SourceCategoryShortfallWarning
        onView={onViewCategoryBalances}
        outlook={outlook}
      />
      <div className="flex flex-wrap gap-2 pt-1">
        <button
          className="btn btn-sm"
          onClick={() => onNavigate({ section: 'funding', source: source.id })}
          type="button"
        >
          Edit funding source
        </button>
        <button
          className="btn btn-sm"
          onClick={() => onNavigate({ section: 'expenses', source: source.id })}
          type="button"
        >
          Edit other expenses
        </button>
      </div>
    </div>
  );
}
