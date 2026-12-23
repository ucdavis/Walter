import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useCallback, useRef, useState } from 'react';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import {
  allocationPeriodLabel,
  changePercent,
  type buildFundingDifferences,
  type StaffingChange,
} from '@/lib/projectionChanges.ts';
import type {
  AppointmentOperation,
  AppointmentOperationResult,
} from '@/lib/projectionAppointments.ts';
import {
  restoreSourceValue,
  sourceSplit,
  SPLIT_OUTSIDE_PLAN,
} from '@/lib/projectionSourceValues.ts';
import type { ProjectionDraft } from '@/queries/projections.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';

function FundingDifferences({
  change,
  sourceNames,
}: {
  change: StaffingChange;
  sourceNames: Map<number, string>;
}) {
  return (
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
                : UCPath {changePercent(share.original!)}, Your plan{' '}
                {changePercent(share.planned)}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Marks a person whose funding split differs from UCPath and offers the UCPath split. */
export function FundingDifferenceBadge({
  appointmentId,
  content,
  differences: { people, sourceNames },
  focusAfterUseId,
  onOperation,
}: {
  appointmentId: number;
  content: ProjectionDraft['content'];
  differences: ReturnType<typeof buildFundingDifferences>;
  /** Receives focus once the UCPath split is used, because this badge is then gone. */
  focusAfterUseId: string;
  onOperation: (operation: AppointmentOperation) => AppointmentOperationResult;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const used = useRef(false);
  const returnFocusTo = useCallback(
    () => (used.current ? document.getElementById(focusAfterUseId) : null),
    [focusAfterUseId]
  );
  const change = people.find(
    ({ appointment }) => appointment.id === appointmentId
  );
  if (!change) {
    return null;
  }
  const splitFits =
    sourceSplit(content, change.appointment.allocations!) !== null;
  function restore() {
    const result = onOperation((current) =>
      restoreSourceValue(current, { appointmentId, kind: 'allocations' })
    );
    used.current = result.ok;
    if (result.ok) {
      setOpen(false);
    } else {
      setError(result.error);
    }
  }
  const details = (
    <FundingDifferences change={change} sourceNames={sourceNames} />
  );
  return (
    <>
      <TooltipLabel
        asChild
        label={
          <button
            aria-haspopup="dialog"
            className="badge badge-soft badge-warning gap-1 text-base-content"
            onClick={() => {
              used.current = false;
              setError(null);
              setOpen(true);
            }}
            type="button"
          >
            <ExclamationTriangleIcon aria-hidden="true" className="size-3.5" />
            Funding differs from UCPath
          </button>
        }
        tooltip={details}
        variant="card"
      />
      {open && (
        <ProjectionDialog
          onClose={() => setOpen(false)}
          returnFocusTo={returnFocusTo}
          title="Funding differs from UCPath"
        >
          <h3 className="mb-3 text-lg font-semibold">
            {change.appointment.name}
          </h3>
          {details}
          {!splitFits && (
            <p className="mt-4">
              {SPLIT_OUTSIDE_PLAN} To use the split, add the project in Funding
              first.
            </p>
          )}
          {error && (
            <p className="mt-4 text-error" role="alert">
              {error}
            </p>
          )}
          <div className="modal-action">
            <button
              className="btn btn-ghost"
              onClick={() => setOpen(false)}
              type="button"
            >
              Keep plan
            </button>
            {splitFits && (
              <button
                className="btn btn-primary"
                onClick={restore}
                type="button"
              >
                Use UCPath
              </button>
            )}
          </div>
        </ProjectionDialog>
      )}
    </>
  );
}
