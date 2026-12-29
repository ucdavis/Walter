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
import { projectionLookupsQueryOptions } from '@/queries/projections.ts';
import {
  createAppointmentLookupsExample,
  createSalaryExample,
} from '@/test/fixtures/projections.ts';

// Only the library is replaced: tools run as the model would call them, with no service behind them.
const library = vi.hoisted(() => ({
  reset: vi.fn(),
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
    reset: library.reset,
    send: vi.fn(),
    session: {},
    setDraft: vi.fn(),
    stop: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  library.reset.mockClear();
});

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
  it('shows a proposal for review and applies it', async () => {
    setup();
    await call('propose_changes', removeAlex);
    screen.getByRole('article', { name: 'Remove Alex Example' });
    screen.getByText('1 people');

    await userEvent.click(button('Apply'));
    screen.getByText('0 people');
    expect(screen.queryByText('Proposed changes (not applied)')).toBeNull();
  });

  it('sums up what was applied and offers a new change', async () => {
    setup();
    await call('propose_changes', removeAlex);
    expect(screen.queryByRole('button', { name: 'New change' })).toBeNull();
    await userEvent.click(button('Apply'));
    const summary = screen.getByText('Changes applied').closest('div')!;
    expect(summary).toHaveTextContent('Remove Alex Example');
    expect(summary).toHaveTextContent('Select Save plan to save them.');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(button('New change')).toHaveFocus();

    await userEvent.click(button('New change'));
    expect(library.reset).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Changes applied')).toBeNull();
    screen.getByText('0 people');
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('replaces the summary when another proposal arrives', async () => {
    setup();
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply'));
    await call('propose_changes', {
      edits: [
        {
          amount: 500,
          expenditureCategory: 'Fringe Benefits',
          fundingSourceId: 1,
          type: 'adjustBudget',
        },
      ],
    });
    expect(screen.queryByText('Changes applied')).toBeNull();
    screen.getByRole('textbox');
  });

  it('lets the assistant read the draft as it is after an apply', async () => {
    setup();
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply'));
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

  it('does not apply over an editor with unapplied changes', async () => {
    setup(true);
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply'));
    screen.getByText('1 people');
    screen.getByText('Apply or cancel the edit you have open, then try again.');
  });

  it('cancels a proposal', async () => {
    setup();
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Cancel'));
    expect(screen.queryByText('Proposed changes (not applied)')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveFocus();
  });
});
