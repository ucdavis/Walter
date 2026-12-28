import { useId, useMemo } from 'react';
import {
  ChangeTable,
  type ChangeRow,
} from '@/components/projections/ChangeTable.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatCurrency } from '@/lib/currency.ts';
import {
  applyProjectionEdits,
  type ProjectionEdit,
} from '@/lib/projectionEdits.ts';
import {
  buildProposalReview,
  type EditReview,
  type SourceEffect,
} from '@/lib/projectionEditReview.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type { ProjectionLookups } from '@/queries/projections.ts';

export interface ProposedChangesProps {
  /** Shown beside a disabled Apply, such as an open editor with unapplied changes. */
  blockedReason?: string | null;
  edits: ProjectionEdit[];
  lookups: ProjectionLookups;
  onApply: (next: ProjectionSession) => void;
  onDiscard: () => void;
  session: ProjectionSession;
}

const BADGE: Record<EditReview['kind'], string> = {
  added: 'badge-primary',
  changed: 'badge-neutral',
  removed: 'badge-error',
};

const money = (amount: number | null) =>
  amount === null ? null : formatCurrency(amount);
const runsShort = (month: string | null) =>
  month === null ? 'Never' : fundingMonthLabel(month);

function effectRows(effect: SourceEffect): ChangeRow[] {
  return [
    {
      after: money(effect.endBalance.after),
      before: money(effect.endBalance.before),
      label: 'Balance at end of plan',
    },
    {
      after: runsShort(effect.firstShortfallMonth.after),
      before: runsShort(effect.firstShortfallMonth.before),
      label: 'Runs short',
    },
    ...effect.categories.map(({ endRemaining, expenditureCategory }) => ({
      after: money(endRemaining.after),
      before: money(endRemaining.before),
      label: `${expenditureCategory} at end of plan`,
    })),
  ];
}

function EditEntry({ edit }: { edit: EditReview }) {
  const headingId = useId();
  return (
    <article
      aria-labelledby={headingId}
      className="min-w-0 py-4 first:pt-0 last:pb-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold wrap-anywhere" id={headingId}>
          {edit.title}
        </h3>
        <span
          className={`badge badge-soft badge-sm capitalize ${BADGE[edit.kind]}`}
        >
          {edit.kind}
        </span>
      </div>
      {edit.rows.length > 0 && (
        <div className="mt-3">
          <ChangeTable
            afterHeading="Proposed"
            beforeHeading={edit.kind === 'added' ? undefined : 'Now'}
            label={edit.title}
            rowHeading="Detail"
            rows={edit.rows}
          />
        </div>
      )}
    </article>
  );
}

/** Shows what a proposal would change; the draft is untouched until Apply hands back the trial session. */
export function ProposedChanges({
  blockedReason,
  edits,
  lookups,
  onApply,
  onDiscard,
  session,
}: ProposedChangesProps) {
  const headingId = useId();
  const effectId = useId();
  const reasonId = useId();
  // Derived on every session change, so a pending proposal never outlives the draft it was checked against.
  const trial = useMemo(() => {
    const result = applyProjectionEdits(session, edits, lookups);
    return result.ok
      ? {
          ...result,
          review: buildProposalReview(
            session.draft,
            result.drafts,
            edits,
            result.outcomes
          ),
        }
      : result;
  }, [edits, lookups, session]);
  const review = trial.ok ? trial.review : null;
  const nothingToReview = review?.edits.length === 0;
  const canApply = trial.ok && !nothingToReview && !blockedReason;

  return (
    <section aria-labelledby={headingId}>
      <h2 className="text-lg font-semibold" id={headingId}>
        Proposed changes (not applied)
      </h2>
      {review && review.edits.length > 0 && (
        <div className="mt-4 divide-y divide-main-border">
          {review.edits.map((edit, index) => (
            <EditEntry edit={edit} key={index} />
          ))}
        </div>
      )}
      {review && review.edits.length > 0 && (
        <section aria-labelledby={effectId} className="mt-6">
          <h3 className="font-semibold" id={effectId}>
            Effect, calculated by Walter
          </h3>
          {review.sources.length + review.warnings.length === 0 && (
            <p className="mt-2 text-sm text-base-content/80">
              No change to end-of-plan balances or warnings.
            </p>
          )}
          {review.sources.map((effect) => (
            <div className="mt-3" key={effect.fundingSourceId}>
              <ChangeTable
                afterHeading="Proposed"
                beforeHeading="Now"
                label={`Effect on ${effect.label}`}
                rowHeading={effect.label}
                rows={effectRows(effect)}
              />
            </div>
          ))}
          {review.warnings.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {review.warnings.map(({ change, text }) => (
                <li key={change + text}>
                  <span className="font-semibold">
                    {change === 'added' ? 'New warning:' : 'Cleared:'}
                  </span>{' '}
                  {text}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <div className="mt-4 space-y-2 text-sm" id={reasonId}>
        {!trial.ok && (
          <div className="text-error" role="alert">
            <p>These changes can no longer be applied:</p>
            <ul className="mt-1 list-disc pl-5">
              {[...new Set(trial.errors.map(({ message }) => message))].map(
                (message) => (
                  <li key={message}>{message}</li>
                )
              )}
            </ul>
          </div>
        )}
        {nothingToReview && (
          <p className="text-base-content/80">No changes to review.</p>
        )}
        {blockedReason && (
          <p className="text-base-content/80">{blockedReason}</p>
        )}
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className="btn btn-ghost" onClick={onDiscard} type="button">
          Discard
        </button>
        <button
          aria-describedby={canApply ? undefined : reasonId}
          className="btn btn-primary"
          disabled={!canApply}
          onClick={() => {
            if (trial.ok) {
              onApply(trial.session);
            }
          }}
          type="button"
        >
          Apply to draft
        </button>
      </div>
    </section>
  );
}
