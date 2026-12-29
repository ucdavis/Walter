import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type {
  AssistantClientTool,
  AssistantMessage,
} from '@ucdavis/caes-ai-assistant-react';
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
  draft: '',
  messages: [] as AssistantMessage[],
  reset: vi.fn(),
  send: vi.fn(() => Promise.resolve()),
  setDraft: vi.fn(),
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
    draft: library.draft,
    ensureSession: () => Promise.resolve({}),
    isLoading: false,
    messages: library.messages,
    reset: library.reset,
    send: library.send,
    session: {},
    setDraft: library.setDraft,
    stop: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  library.draft = '';
  library.messages = [];
  vi.clearAllMocks();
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

  it('shows replies below the proposal, next to the text box', async () => {
    library.messages = [
      {
        id: '1',
        parts: [{ content: 'Remove Alex', type: 'text' }],
        role: 'user',
      },
      {
        id: '2',
        parts: [
          {
            id: 'c',
            name: 'propose_changes',
            state: 'complete',
            type: 'tool-call',
          },
        ],
        role: 'assistant',
      },
      {
        id: '3',
        parts: [{ content: 'Ready to review', type: 'text' }],
        role: 'assistant',
      },
      {
        id: '4',
        parts: [{ content: 'Balance it', type: 'text' }],
        role: 'user',
      },
      {
        id: '5',
        parts: [{ content: 'By how much?', type: 'text' }],
        role: 'assistant',
      },
    ];
    setup();
    await call('propose_changes', removeAlex);
    const review = screen.getByRole('article', { name: 'Remove Alex Example' });
    const follows = (text: string) =>
      Boolean(
        review.compareDocumentPosition(screen.getByText(text)) &
          Node.DOCUMENT_POSITION_FOLLOWING
      );
    expect(follows('Remove Alex')).toBe(false);
    expect(follows('Ready to review')).toBe(true);
    expect(follows('Balance it')).toBe(true);
    expect(follows('By how much?')).toBe(true);
  });

  it('says so when a message cannot be sent, and keeps its text', async () => {
    library.draft = 'Balance it';
    library.send.mockRejectedValueOnce(new Error('pending interrupts'));
    setup();
    await userEvent.click(button('Send'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This conversation cannot continue.'
    );
    await userEvent.click(button('New change'));
    expect(library.reset).toHaveBeenCalledTimes(1);
    expect(library.setDraft).toHaveBeenLastCalledWith('Balance it');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox')).toHaveFocus();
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
