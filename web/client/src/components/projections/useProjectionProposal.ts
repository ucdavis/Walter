import { useState } from 'react';
import type { ProposalOperation } from '@/components/projections/ProjectionSession.tsx';
import {
  applyProjectionEdits,
  type ProjectionEdit,
} from '@/lib/projectionEdits.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type { Projection, ProjectionLookups } from '@/queries/projections.ts';

export interface ProjectionProposal {
  /** The draft that Undo would replace; null when there is nothing to undo. */
  appliedDraft: Projection | null;
  apply: () => void;
  blockedReason: string | null;
  canUndo: boolean;
  discard: () => void;
  edits: ProjectionEdit[] | null;
  /** The result of the last apply or undo, or why an apply was refused. */
  notice: string | null;
  propose: (edits: ProjectionEdit[] | null) => void;
  undo: () => void;
}

/** Holds the one pending proposal. The edits are kept, not a resulting draft, so hand edits survive. */
export function useProjectionProposal({
  applyProposalOperation,
  hasOpenEdit,
  lookups,
  refreshing,
  reloading,
  saving,
  session,
}: {
  applyProposalOperation: (
    operation: ProposalOperation
  ) => ReturnType<ProposalOperation>;
  hasOpenEdit: () => boolean;
  lookups: ProjectionLookups;
  refreshing: boolean;
  reloading: boolean;
  saving: boolean;
  session: ProjectionSession;
}): ProjectionProposal {
  const [edits, setEdits] = useState<ProjectionEdit[] | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [applied, setApplied] = useState<{
    after: Projection;
    before: Projection;
  } | null>(null);
  const [restored, setRestored] = useState<Projection | null>(null);
  // Any later change to the draft, including a save, replaces it and withdraws Undo.
  const canUndo = applied?.after === session.draft;
  const busy = saving
    ? 'saving'
    : reloading
      ? 'reloading'
      : refreshing
        ? 'refreshing'
        : null;
  const blockedReason = busy && `The plan is ${busy}. Try again in a moment.`;

  const propose = (next: ProjectionEdit[] | null) => {
    setEdits(next);
    setRefusal(null);
    setRestored(null);
  };

  return {
    appliedDraft: canUndo ? session.draft : null,
    apply: () => {
      if (!edits || blockedReason) {
        return;
      }
      if (hasOpenEdit()) {
        setRefusal('Apply or cancel the edit you have open, then try again.');
        return;
      }
      let before = session.draft;
      const result = applyProposalOperation((current) => {
        before = current.draft;
        return applyProjectionEdits(current, edits, lookups);
      });
      if (result.ok) {
        propose(null);
        setApplied({ after: result.session.draft, before });
      }
    },
    blockedReason,
    canUndo,
    discard: () => propose(null),
    edits,
    notice:
      refusal ??
      (canUndo
        ? 'Applied to draft. Not saved yet.'
        : restored === session.draft
          ? 'Undone. The draft is back to how it was.'
          : null),
    propose,
    undo: () => {
      if (!applied || !canUndo) {
        return;
      }
      const { after, before } = applied;
      const result = applyProposalOperation((current) =>
        current.draft === after
          ? {
              ok: true,
              session: {
                ...current,
                draft: before,
                revision: current.revision + 1,
              },
            }
          : { ok: false }
      );
      if (result.ok) {
        setApplied(null);
        setRestored(before);
      }
    },
  };
}
