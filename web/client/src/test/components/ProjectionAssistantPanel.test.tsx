import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { AssistantClientTool } from '@ucdavis/caes-ai-assistant-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProjectionAssistantPanel from '@/components/projections/ProjectionAssistantPanel.tsx';
import {
  ProjectionSessionProvider,
  useProjectionSession,
} from '@/components/projections/ProjectionSession.tsx';
import { EQUIPMENT_CATEGORY } from '@/lib/piProjection.ts';
import { projectionLookupsQueryOptions } from '@/queries/projections.ts';
import {
  createAppointmentLookupsExample,
  createSalaryExample,
} from '@/test/fixtures/projections.ts';

// Only the library is replaced: tools run as the model would call them, with no service behind them.
const library = vi.hoisted(() => ({
  tools: [] as readonly AssistantClientTool[],
}));
vi.mock('@ucdavis/caes-ai-assistant-react', () => ({
  AssistantProvider: ({
    children,
    clientTools,
  }: {
    children: ReactNode;
    clientTools: readonly AssistantClientTool[];
  }) => {
    library.tools = clientTools;
    return children;
  },
  useAssistant: () => ({
    draft: '',
    ensureSession: () => Promise.resolve({}),
    isLoading: false,
    messages: [],
    send: vi.fn(),
    session: {},
    setDraft: vi.fn(),
    stop: vi.fn(),
  }),
}));

afterEach(cleanup);

function People() {
  const { session } = useProjectionSession();
  return <output>{session.draft.content.appointments.length} people</output>;
}

function setup(hasOpenEdit = false) {
  const client = new QueryClient();
  client.setQueryData(
    projectionLookupsQueryOptions().queryKey,
    createAppointmentLookupsExample()
  );
  render(
    <QueryClientProvider client={client}>
      <ProjectionSessionProvider initialPlan={createSalaryExample()}>
        <People />
        <ProjectionAssistantPanel hasOpenEdit={() => hasOpenEdit} />
      </ProjectionSessionProvider>
    </QueryClientProvider>
  );
}
const call = (name: string, args: unknown = {}) =>
  act(async () =>
    library.tools.find((tool) => tool.name === name)!.execute(args)
  );
const removeAlex = {
  edits: [{ appointmentId: 101, type: 'removeAppointment' }],
};
const button = (name: string) => screen.getByRole('button', { name });

describe('ProjectionAssistantPanel', () => {
  it('shows a proposal for review, applies it, and undoes it', async () => {
    setup();
    await call('propose_changes', removeAlex);
    screen.getByRole('article', { name: 'Remove Alex Example' });
    screen.getByText('1 people');

    await userEvent.click(button('Apply to draft'));
    screen.getByText('0 people');
    screen.getByText('Applied to draft. Not saved yet.');
    expect(button('Undo')).toHaveFocus();

    await userEvent.click(button('Undo'));
    screen.getByText('1 people');
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('lets the assistant read the draft as it is after an apply', async () => {
    setup();
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply to draft'));
    const view = await call('read_projection');
    expect(view).toMatchObject({ appointments: [] });
  });

  it('clears the earlier proposal when a new one is rejected', async () => {
    setup();
    await call('propose_changes', removeAlex);
    const result = await call('propose_changes', {
      edits: [{ appointmentId: 999, type: 'removeAppointment' }],
    });
    expect(result).toMatchObject({ readyForReview: false });
    expect(screen.queryByText('Proposed changes (not applied)')).toBeNull();
  });

  it('moves to Undo after a second apply', async () => {
    setup();
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply to draft'));
    await call('propose_changes', {
      edits: [
        {
          amount: 500,
          description: 'Lab supplies',
          endMonth: null,
          expenditureCategory: EQUIPMENT_CATEGORY,
          fundingSourceId: 1,
          kind: 'OneTime',
          startMonth: '2026-04-01',
          type: 'addExpense',
        },
      ],
    });
    button('Undo');
    await userEvent.click(button('Apply to draft'));
    expect(button('Undo')).toHaveFocus();
    // Only the latest apply is undone.
    await userEvent.click(button('Undo'));
    screen.getByText('0 people');
  });

  it('does not apply over an editor with unapplied changes', async () => {
    setup(true);
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply to draft'));
    screen.getByText('1 people');
    screen.getByText('Apply or cancel the edit you have open, then try again.');
  });

  it('discards a proposal', async () => {
    setup();
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Discard'));
    expect(screen.queryByText('Proposed changes (not applied)')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveFocus();
  });
});
