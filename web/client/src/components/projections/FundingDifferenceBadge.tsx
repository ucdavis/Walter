import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import {
  allocationPeriodLabel,
  changePercent,
  type StaffingChange,
} from '@/lib/projectionChanges.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';

/** Marks a person whose funding split differs from the source, with the affected dates. */
export function FundingDifferenceBadge({
  change,
  sourceNames,
}: {
  change: StaffingChange | undefined;
  sourceNames: Map<number, string>;
}) {
  if (!change) {
    return null;
  }
  return (
    <TooltipLabel
      asChild
      clickToOpen
      label={
        <button
          className="badge badge-soft badge-warning gap-1 text-base-content"
          type="button"
        >
          <ExclamationTriangleIcon aria-hidden="true" className="size-3.5" />
          Funding differs from source
        </button>
      }
      tooltip={
        <div className="space-y-3">
          {change.allocations.map((period) => (
            <div key={period.startDate ?? 'start'}>
              <p className="font-semibold">{allocationPeriodLabel(period)}</p>
              <ul className="mt-1 space-y-1">
                {period.shares.map((share) => (
                  <li key={share.fundingSourceId ?? 'outside'}>
                    {share.fundingSourceId === null
                      ? 'Outside this plan'
                      : sourceNames.get(share.fundingSourceId)}
                    : Source {changePercent(share.original!)}, Your plan{' '}
                    {changePercent(share.planned)}
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p>To use the source split, go to Plan changes.</p>
        </div>
      }
      variant="card"
    />
  );
}
