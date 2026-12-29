import { useState } from 'react';
import type { ProposalOperation } from '@/components/projections/ProjectionSession.tsx';
import {
  applyProjectionEdits,
  type ProjectionEdit,
} from '@/lib/projectionEdits.ts';
import {
  buildProposalReview,
  type EditReview,
} from '@/lib/projectionEditReview.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type { ProjectionLookups } from '@/queries/projections.ts';

export interface ProjectionProposal {
  /** What the last apply changed, until the next proposal or cancel. */
  applied: EditReview[] | null;
  /** True when the draft changed. */
  apply: () => boolean;
  blockedReason: string | null;
  cancel: () => void;
  edits: ProjectionEdit[] | null;
  propose: (edits: ProjectionEdit[] | null) => void;
  /** Why the last apply was refused. */
  refusal: string | null;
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
  const [applied, setApplied] = useState<EditReview[] | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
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
    setApplied(null);
    setRefusal(null);
  };

  return {
    applied,
    apply: () => {
      if (!edits || blockedReason) {
        return false;
      }
      if (hasOpenEdit()) {
        setRefusal('Apply or cancel the edit you have open, then try again.');
        return false;
      }
      let changes: EditReview[] = [];
      const { ok } = applyProposalOperation((current) => {
        const result = applyProjectionEdits(current, edits, lookups);
        if (result.ok) {
          const { drafts, outcomes } = result;
          changes = buildProposalReview(
            current.draft,
            drafts,
            edits,
            outcomes
          ).edits;
        }
        return result;
      });
      if (ok) {
        propose(null);
        setApplied(changes);
      }
      return ok;
    },
    blockedReason,
    cancel: () => propose(null),
    edits,
    propose,
    refusal,
  };
}
