import { useState } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ProposalOperation } from '@/components/projections/ProjectionSession.tsx';
import { useProjectionProposal } from '@/components/projections/useProjectionProposal.ts';
import type { ProjectionEdit } from '@/lib/projectionEdits.ts';
import {
  createProjectionSession,
  type ProjectionSession,
} from '@/lib/projectionWorkspace.ts';
import {
  createAppointmentLookupsExample,
  createSalaryExample,
} from '@/test/fixtures/projections.ts';

afterEach(cleanup);

const lookups = createAppointmentLookupsExample();
const removeAlex: ProjectionEdit = {
  appointmentId: 101,
  type: 'removeAppointment',
};

function setup(
  options: {
    hasOpenEdit?: boolean;
    refreshing?: boolean;
    reloading?: boolean;
    saving?: boolean;
  } = {}
) {
  const hook = renderHook(() => {
    const [session, setSession] = useState<ProjectionSession>(() =>
      createProjectionSession(createSalaryExample())
    );
    const applyProposalOperation = (operation: ProposalOperation) => {
      const result = operation(session);
      if (result.ok) {
        setSession(result.session);
      }
      return result;
    };
    const proposal = useProjectionProposal({
      applyProposalOperation,
      hasOpenEdit: () => options.hasOpenEdit ?? false,
      lookups,
      refreshing: options.refreshing ?? false,
      reloading: options.reloading ?? false,
      saving: options.saving ?? false,
      session,
    });
    return { proposal, session, setSession };
  });
  const people = () =>
    hook.result.current.session.draft.content.appointments.length;
  const proposal = () => hook.result.current.proposal;
  const renamePlan = () =>
    act(() =>
      hook.result.current.setSession((current) => ({
        ...current,
        draft: { ...current.draft, name: 'Edited by hand' },
        revision: current.revision + 1,
      }))
    );
  return { hook, people, proposal, renamePlan };
}

describe('useProjectionProposal', () => {
  it('applies a proposal to the draft and offers Undo', () => {
    const { people, proposal } = setup();
    act(() => proposal().propose([removeAlex]));
    expect(proposal().edits).toEqual([removeAlex]);
    expect(people()).toBe(1);
    act(() => proposal().apply());
    expect(people()).toBe(0);
    expect(proposal().edits).toBeNull();
    expect(proposal().canUndo).toBe(true);
    expect(proposal().notice).toBe('Applied to draft. Not saved yet.');
  });

  it('puts the earlier draft back on Undo, as a new revision', () => {
    const { hook, proposal } = setup();
    const before = hook.result.current.session;
    act(() => proposal().propose([removeAlex]));
    act(() => proposal().apply());
    act(() => proposal().undo());
    expect(hook.result.current.session.draft).toBe(before.draft);
    expect(hook.result.current.session.revision).toBe(before.revision + 2);
    expect(proposal().canUndo).toBe(false);
    expect(proposal().notice).toBe('Undone. The draft is back to how it was.');
  });

  it('withdraws Undo and its message after another change to the draft', () => {
    const { people, proposal, renamePlan } = setup();
    act(() => proposal().propose([removeAlex]));
    act(() => proposal().apply());
    renamePlan();
    expect(proposal().canUndo).toBe(false);
    expect(proposal().notice).toBeNull();
    act(() => proposal().undo());
    expect(people()).toBe(0);
  });

  it('keeps Undo while the draft is unchanged, whatever is proposed next', () => {
    const { people, proposal } = setup();
    act(() => proposal().propose([removeAlex]));
    act(() => proposal().apply());
    // A rejected proposal, then one that is discarded.
    act(() => proposal().propose(null));
    expect(proposal().canUndo).toBe(true);
    act(() => proposal().propose([removeAlex]));
    act(() => proposal().discard());
    expect(proposal().canUndo).toBe(true);
    act(() => proposal().undo());
    expect(people()).toBe(1);
  });

  it('keeps a hand edit made while the proposal was pending', () => {
    const { hook, people, proposal, renamePlan } = setup();
    act(() => proposal().propose([removeAlex]));
    renamePlan();
    act(() => proposal().apply());
    expect(people()).toBe(0);
    expect(hook.result.current.session.draft.name).toBe('Edited by hand');
  });

  it('refuses to apply while an editor has unapplied changes', () => {
    const { people, proposal } = setup({ hasOpenEdit: true });
    act(() => proposal().propose([removeAlex]));
    act(() => proposal().apply());
    expect(people()).toBe(1);
    expect(proposal().edits).toEqual([removeAlex]);
    expect(proposal().notice).toBe(
      'Apply or cancel the edit you have open, then try again.'
    );
  });

  it('leaves the draft alone when the proposal no longer applies', () => {
    const { hook, proposal } = setup();
    const { draft } = hook.result.current.session;
    act(() => proposal().propose([{ ...removeAlex, appointmentId: 999 }]));
    act(() => proposal().apply());
    expect(hook.result.current.session.draft).toBe(draft);
    expect(proposal().canUndo).toBe(false);
    expect(proposal().edits).not.toBeNull();
  });

  it.each([
    ['saving', 'The plan is saving. Try again in a moment.'],
    ['reloading', 'The plan is reloading. Try again in a moment.'],
    ['refreshing', 'The plan is refreshing. Try again in a moment.'],
  ] as const)('blocks apply while %s', (state, reason) => {
    const { people, proposal } = setup({ [state]: true });
    act(() => proposal().propose([removeAlex]));
    expect(proposal().blockedReason).toBe(reason);
    act(() => proposal().apply());
    expect(people()).toBe(1);
  });

  it('forgets a discarded proposal', () => {
    const { people, proposal } = setup();
    act(() => proposal().propose([removeAlex]));
    act(() => proposal().discard());
    expect(proposal().edits).toBeNull();
    expect(proposal().notice).toBeNull();
    expect(people()).toBe(1);
  });
});
