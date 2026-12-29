import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type {
  AssistantClientTool,
  AssistantMessage,
} from '@ucdavis/caes-ai-assistant-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PlanAssistantPanel from '@/components/projections/PlanAssistantPanel.tsx';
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
  ensureSession: vi.fn(() => Promise.resolve({})),
  error: undefined as Error | undefined,
  isLoading: false,
  messages: [] as AssistantMessage[],
  reset: vi.fn(),
  send: vi.fn(() => Promise.resolve()),
  sessionError: undefined as Error | undefined,
  setDraft: vi.fn(),
  stop: vi.fn(),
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
    ensureSession: library.ensureSession,
    error: library.error,
    isLoading: library.isLoading,
    messages: library.messages,
    reset: library.reset,
    send: library.send,
    session: {},
    sessionError: library.sessionError,
    setDraft: library.setDraft,
    stop: library.stop,
  }),
}));

afterEach(() => {
  cleanup();
  library.draft = '';
  library.error = undefined;
  library.isLoading = false;
  library.messages = [];
  library.sessionError = undefined;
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
        <PlanAssistantPanel hasOpenEdit={() => hasOpenEdit} />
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

describe('PlanAssistantPanel', () => {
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

  it('offers a fresh start after a failure, and keeps the request', async () => {
    library.draft = 'Balance it';
    setup();
    await userEvent.click(button('Send'));
    library.draft = '';
    library.error = new Error('invalid_chat_request');
    await call('propose_changes', removeAlex);
    expect(screen.getByRole('alert')).toHaveTextContent('Send it again');
    screen.getByRole('textbox');

    await userEvent.click(button('New change'));
    expect(library.reset).toHaveBeenCalledTimes(1);
    expect(library.setDraft).toHaveBeenLastCalledWith('Balance it');
  });

  it('does not bring back a request that was applied', async () => {
    library.draft = 'Remove Alex';
    setup();
    await userEvent.click(button('Send'));
    library.draft = '';
    library.error = new Error('dropped');
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply'));
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(button('New change'));
    expect(library.setDraft).toHaveBeenLastCalledWith('');
  });

  it('holds Apply while the assistant is working', async () => {
    library.isLoading = true;
    setup();
    await call('propose_changes', removeAlex);
    expect(button('Apply')).toBeDisabled();
    screen.getByText('You can apply this when the assistant finishes.');
  });

  it('returns to the text box after Stop', async () => {
    library.isLoading = true;
    setup();
    await userEvent.click(button('Stop'));
    expect(library.stop).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('returns to the text box once Try again works', async () => {
    library.sessionError = new Error('down');
    library.ensureSession.mockRejectedValueOnce(new Error('down'));
    setup();
    await userEvent.click(button('Try again'));
    expect(button('Try again')).toHaveFocus();
    await userEvent.click(button('Try again'));
    expect(screen.getByRole('textbox')).toHaveFocus();
  });

  it('lets the assistant read the draft as it is after an apply', async () => {
    setup();
    await call('propose_changes', removeAlex);
    await userEvent.click(button('Apply'));
    const view = await call('read_plan');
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
