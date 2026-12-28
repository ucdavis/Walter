import { useState } from 'react';
import type { ProposalOperation } from '@/components/projections/ProjectionSession.tsx';
import {
  applyProjectionEdits,
  type ProjectionEdit,
} from '@/lib/projectionEdits.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type { ProjectionLookups } from '@/queries/projections.ts';

export interface ProjectionProposal {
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
    setRefusal(null);
  };

  return {
    apply: () => {
      if (!edits || blockedReason) {
        return false;
      }
      if (hasOpenEdit()) {
        setRefusal('Apply or cancel the edit you have open, then try again.');
        return false;
      }
      const { ok } = applyProposalOperation((current) =>
        applyProjectionEdits(current, edits, lookups)
      );
      if (ok) {
        propose(null);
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
