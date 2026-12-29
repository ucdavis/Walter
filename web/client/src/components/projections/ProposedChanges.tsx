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
  type ProposalReview,
  type SourceEffect,
} from '@/lib/projectionEditReview.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type { ProjectionLookups } from '@/queries/projections.ts';

export interface ProposedChangesProps {
  /** Shown beside a disabled Apply, such as an open editor with unapplied changes. */
  blockedReason?: string | null;
  edits: ProjectionEdit[];
  lookups: ProjectionLookups;
  onApply: () => void;
  onCancel: () => void;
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

const isNegative = (value: string | null) => value?.startsWith('-') ?? false;
const flagNegative = (row: ChangeRow): ChangeRow => ({
  ...row,
  afterBad: isNegative(row.after),
  beforeBad: isNegative(row.before),
});

function effectRows(effect: SourceEffect): ChangeRow[] {
  const { firstShortfallMonth } = effect;
  const amounts: ChangeRow[] = [
    {
      after: money(effect.endBalance.after),
      before: money(effect.endBalance.before),
      label: 'Balance at end of plan',
    },
    ...effect.categories.map(({ endRemaining, expenditureCategory }) => ({
      after: money(endRemaining.after),
      before: money(endRemaining.before),
      label: `${expenditureCategory} at end of plan`,
    })),
  ];
  return [
    {
      after: runsShort(firstShortfallMonth.after),
      afterBad: firstShortfallMonth.after !== null,
      before: runsShort(firstShortfallMonth.before),
      beforeBad: firstShortfallMonth.before !== null,
      label: 'Runs short',
    },
    ...amounts.map(flagNegative),
  ];
}

/** What the proposal would leave wrong with funding: when money runs out, and months nobody pays for. */
function fundingProblems({ sources, warnings }: ProposalReview) {
  return [
    ...sources.flatMap(({ firstShortfallMonth: { after }, label }) =>
      after === null
        ? []
        : [`${label}: Runs short from ${fundingMonthLabel(after)}`]
    ),
    ...warnings.flatMap(({ change, text }) =>
      change === 'added' ? [text] : []
    ),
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
            rows={edit.rows.map(flagNegative)}
          />
        </div>
      )}
    </article>
  );
}

/** Shows what a proposal would change. The caller applies the edits to the session current at that moment. */
export function ProposedChanges({
  blockedReason,
  edits,
  lookups,
  onApply,
  onCancel,
  session,
}: ProposedChangesProps) {
  const headingId = useId();
  const effectId = useId();
  const problemsId = useId();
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
  const problems = review ? fundingProblems(review) : [];
  const cleared =
    review?.warnings.filter(({ change }) => change === 'cleared') ?? [];
  const nothingToReview = review?.edits.length === 0;
  const canApply = trial.ok && !nothingToReview && !blockedReason;

  return (
    <section aria-labelledby={headingId}>
      <h2 className="text-lg font-semibold" id={headingId}>
        Proposed changes (not applied)
      </h2>
      {problems.length > 0 && (
        <div className="mt-4 rounded-lg border border-error/30 bg-error/10 p-4 text-error">
          <h3 className="font-semibold" id={problemsId}>
            Funding problems to check
          </h3>
          <ul
            aria-labelledby={problemsId}
            className="mt-1 list-disc space-y-1 pl-5 text-sm"
          >
            {problems.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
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
          {cleared.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {cleared.map(({ text }) => (
                <li key={text}>
                  <span className="font-semibold">Cleared:</span> {text}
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
        <button className="btn btn-ghost" onClick={onCancel} type="button">
          Cancel
        </button>
        <button
          aria-describedby={canApply ? undefined : reasonId}
          className="btn btn-primary"
          disabled={!canApply}
          onClick={onApply}
          type="button"
        >
          Apply
        </button>
      </div>
    </section>
  );
}
