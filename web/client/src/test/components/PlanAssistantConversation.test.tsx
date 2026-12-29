import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PlanAssistantConversation,
  toConversation,
  type PlanAssistantConversationProps,
} from '@/components/projections/PlanAssistantConversation.tsx';

afterEach(cleanup);

function setup(props: Partial<PlanAssistantConversationProps> = {}) {
  const handlers = {
    onDraftChange: vi.fn(),
    onRetry: vi.fn(),
    onSend: vi.fn(),
    onStop: vi.fn(),
  };
  render(
    <PlanAssistantConversation
      busy={false}
      draft=""
      lines={[]}
      problem={null}
      ready
      {...handlers}
      {...props}
    />
  );
  return handlers;
}
const input = () =>
  screen.getByRole('textbox', { name: 'What would you like to change?' });
const send = () => screen.getByRole('button', { name: 'Send' });

describe('toConversation', () => {
  it('keeps what was said and drops tool calls and empty messages', () => {
    expect(
      toConversation([
        { id: '1', parts: [{ content: 'Hi', type: 'text' }], role: 'user' },
        {
          id: '2',
          parts: [
            {
              id: 'c',
              name: 'read_plan',
              state: 'done',
              type: 'tool-call',
            },
          ],
          role: 'assistant',
        },
        {
          id: '3',
          parts: [
            { content: 'Which source', type: 'text' },
            {
              id: 'd',
              name: 'propose_changes',
              state: 'done',
              type: 'tool-call',
            },
            { content: ' pays?', type: 'text' },
          ],
          role: 'assistant',
        },
        { id: '4', parts: [{ content: '{}', type: 'text' }], role: 'tool' },
      ])
    ).toEqual([
      { id: '1', role: 'user', text: 'Hi' },
      { id: '3', role: 'assistant', text: 'Which source pays?' },
    ]);
  });
});

describe('PlanAssistantConversation', () => {
  it('shows each line with its speaker', () => {
    setup({
      lines: [
        { id: '1', role: 'user', text: 'Add a postdoc' },
        { id: '2', role: 'assistant', text: 'Which source pays?' },
      ],
    });
    const lines = screen.getByRole('log').querySelectorAll('li');
    expect(lines[0]).toHaveTextContent('You Add a postdoc');
    expect(lines[1]).toHaveTextContent('Assistant Which source pays?');
  });

  it('keeps a proposal where it was made, with later lines below it', () => {
    setup({
      children: <p>Review</p>,
      childrenAt: 1,
      lines: [
        { id: '1', role: 'user', text: 'Add a postdoc' },
        { id: '2', role: 'assistant', text: 'Ready to review' },
      ],
    });
    const items = [...screen.getByRole('log').querySelectorAll('li')];
    expect(items.map((item) => item.textContent)).toEqual([
      'You Add a postdoc',
      'Review',
      'Assistant Ready to review',
    ]);
  });

  it('says when the conversation cannot continue', () => {
    setup({ onNewChange: vi.fn(), problem: 'stuck' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This conversation cannot continue. Select New change to start again.'
    );
    screen.getByRole('button', { name: 'New change' });
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('suggests a request', () => {
    setup();
    expect(input()).toHaveAttribute(
      'placeholder',
      'Create a new GSR position funded on award SP012345'
    );
  });

  it('sends only when there is text and the assistant is ready', () => {
    setup({ draft: '   ' });
    expect(send()).toBeDisabled();
    cleanup();
    setup({ draft: 'Add a postdoc', ready: false });
    expect(send()).toBeDisabled();
    cleanup();
    setup({ draft: 'Add a postdoc' });
    expect(send()).toBeEnabled();
  });

  it('says when it is still starting', () => {
    setup({ ready: false });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Starting the assistant'
    );
  });

  it('sends on Enter but not on Shift+Enter, or before it is ready', async () => {
    const { onSend } = setup({ draft: 'Add a postdoc' });
    await userEvent.type(input(), '{Shift>}{Enter}{/Shift}');
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.type(input(), '{Enter}');
    expect(onSend).toHaveBeenCalledTimes(1);
    cleanup();
    const notReady = setup({ draft: 'Add a postdoc', ready: false });
    await userEvent.type(input(), '{Enter}');
    expect(notReady.onSend).not.toHaveBeenCalled();
  });

  it('offers Stop while working and holds back another message', async () => {
    const { onSend, onStop } = setup({ busy: true, draft: 'And another' });
    expect(screen.getByRole('status')).toHaveTextContent('Working on it');
    expect(send()).toBeDisabled();
    await userEvent.type(input(), '{Enter}');
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('says when the assistant is unavailable and offers another try', async () => {
    const { onRetry } = setup({ problem: 'unavailable', ready: false });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The assistant is not available right now. You can still edit the plan by hand.'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the form usable after one message fails', () => {
    setup({
      draft: 'Add a postdoc',
      onNewChange: vi.fn(),
      problem: 'failed',
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'That did not go through. Send it again, or select New change to start over.'
    );
    screen.getByRole('button', { name: 'New change' });
    expect(send()).toBeEnabled();
  });
});
