import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AssistantProvider,
  useAssistant,
  type AssistantClientTool,
  type AssistantSession,
} from '@ucdavis/caes-ai-assistant-react';
import { format } from 'date-fns';
import { AppliedChanges } from '@/components/projections/AppliedChanges.tsx';
import {
  PlanAssistantConversation,
  toConversation,
} from '@/components/projections/PlanAssistantConversation.tsx';
import { useProjectionSession } from '@/components/projections/ProjectionSession.tsx';
import { ProposedChanges } from '@/components/projections/ProposedChanges.tsx';
import {
  usePlanProposal,
  type PlanProposal,
} from '@/components/projections/usePlanProposal.ts';
import { fetchJson } from '@/lib/api.ts';
import { buildPlanView, runProposeChanges } from '@/lib/planAssistantTools.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  projectionLookupsQueryOptions,
  type ProjectionLookups,
} from '@/queries/projections.ts';

const createSession = () =>
  fetchJson<AssistantSession>('/api/assistant/plan-session', {
    method: 'POST',
  });

function Thread({
  lookups,
  proposal,
  session,
}: {
  lookups: ProjectionLookups;
  proposal: PlanProposal;
  session: ProjectionSession;
}) {
  const assistant = useAssistant();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const newChangeRef = useRef<HTMLButtonElement>(null);
  // The library refuses every message after a tool call it could not finish; this holds the refused one.
  const [unsent, setUnsent] = useState<string | null>(null);
  const lastSent = useRef('');
  const { messages } = assistant;
  const problem = assistant.sessionError
    ? 'unavailable'
    : unsent !== null
      ? 'stuck'
      : assistant.error && !proposal.applied
        ? 'failed'
        : null;
  const proposedAt = messages.findLastIndex(({ parts }) =>
    parts.some(
      (part) => part.type === 'tool-call' && part.name === 'propose_changes'
    )
  );

  return (
    <PlanAssistantConversation
      busy={assistant.isLoading}
      childrenAt={toConversation(messages.slice(0, proposedAt + 1)).length}
      draft={assistant.draft}
      inputRef={inputRef}
      lines={toConversation(messages)}
      newChangeRef={newChangeRef}
      onDraftChange={assistant.setDraft}
      onNewChange={
        proposal.applied || unsent !== null || problem === 'failed'
          ? () => {
              // An applied request must not come back, or it could be applied twice.
              const retry = proposal.applied
                ? ''
                : assistant.draft || lastSent.current;
              // The text box must be back on screen before it can take focus.
              flushSync(() => {
                assistant.reset();
                assistant.setDraft(unsent ?? retry);
                setUnsent(null);
                proposal.cancel();
              });
              inputRef.current?.focus();
            }
          : undefined
      }
      onRetry={() =>
        void assistant
          .ensureSession()
          .then(() => inputRef.current?.focus())
          .catch(() => undefined)
      }
      onSend={() => {
        const message = assistant.draft;
        lastSent.current = message;
        assistant.setDraft('');
        assistant.send(message).catch(() => setUnsent(message));
      }}
      onStop={() => {
        assistant.stop();
        inputRef.current?.focus();
      }}
      problem={problem}
      ready={Boolean(assistant.session) && !assistant.sessionError}
    >
      {(proposal.edits || proposal.applied) && (
        <>
          {proposal.edits && (
            <div className="mt-4 rounded-lg border border-main-border p-4">
              <ProposedChanges
                blockedReason={
                  proposal.blockedReason ??
                  // Applying a proposal it is revising could apply both versions.
                  (assistant.isLoading
                    ? 'You can apply this when the assistant finishes.'
                    : null)
                }
                edits={proposal.edits}
                lookups={lookups}
                onApply={() => {
                  flushSync(() => proposal.apply());
                  newChangeRef.current?.focus();
                }}
                onCancel={() => {
                  proposal.cancel();
                  inputRef.current?.focus();
                }}
                session={session}
              />
            </div>
          )}
          <div role="status">
            {proposal.applied && <AppliedChanges changes={proposal.applied} />}
            {proposal.refusal && (
              <p className="mt-3 font-medium">{proposal.refusal}</p>
            )}
          </div>
        </>
      )}
    </PlanAssistantConversation>
  );
}

function LoadedPanel({
  hasOpenEdit,
  lookups,
}: {
  hasOpenEdit: () => boolean;
  lookups: ProjectionLookups;
}) {
  const { applyProposalOperation, refreshing, reloading, saving, session } =
    useProjectionSession();
  const proposal = usePlanProposal({
    applyProposalOperation,
    hasOpenEdit,
    lookups,
    refreshing,
    reloading,
    saving,
    session,
  });
  // The tools outlive a render, so they read the draft as it is when the model calls them.
  const current = useRef({ lookups, proposal, session });
  useLayoutEffect(() => {
    current.current = { lookups, proposal, session };
  });
  const [tools] = useState<AssistantClientTool[]>(() => [
    {
      execute: () =>
        buildPlanView(
          current.current.session.draft,
          current.current.lookups,
          format(new Date(), 'yyyy-MM-dd')
        ),
      name: 'read_plan',
    },
    {
      execute: (args) => {
        const { edits, result } = runProposeChanges(
          current.current.session,
          args,
          current.current.lookups
        );
        current.current.proposal.propose(edits);
        return result;
      },
      name: 'propose_changes',
    },
  ]);

  return (
    <AssistantProvider clientTools={tools} createSession={createSession} eager>
      <Thread lookups={lookups} proposal={proposal} session={session} />
    </AssistantProvider>
  );
}

/** Loaded on first open; the chat runtime is a large bundle. */
export default function PlanAssistantPanel({
  hasOpenEdit,
}: {
  hasOpenEdit: () => boolean;
}) {
  const { data: lookups, isError } = useQuery(projectionLookupsQueryOptions());
  if (lookups) {
    return <LoadedPanel hasOpenEdit={hasOpenEdit} lookups={lookups} />;
  }
  return (
    <p role={isError ? 'alert' : 'status'}>
      {isError
        ? 'The assistant is not available right now. You can still edit the plan by hand.'
        : 'Loading'}
    </p>
  );
}
