import { useId, type ReactNode, type Ref } from 'react';
import type { AssistantMessage } from '@ucdavis/caes-ai-assistant-react';

export interface ConversationLine {
  id: string;
  role: 'assistant' | 'user';
  text: string;
}

export interface PlanAssistantConversationProps {
  busy: boolean;
  /** The review area and its messages. */
  children?: ReactNode;
  /** How many lines come before the review area, so newer lines stay beside the text box. */
  childrenAt?: number;
  draft: string;
  inputRef?: Ref<HTMLTextAreaElement>;
  lines: ConversationLine[];
  newChangeRef?: Ref<HTMLButtonElement>;
  onDraftChange: (text: string) => void;
  /** Set once a proposal is applied or a message fails. It replaces the text box unless sending again may work. */
  onNewChange?: () => void;
  onRetry: () => void;
  onSend: () => void;
  onStop: () => void;
  problem: 'failed' | 'stuck' | 'unavailable' | null;
  ready: boolean;
}

/** Text only: a tool call carries plan data and must not reach the screen. */
export function toConversation(messages: AssistantMessage[]) {
  return messages.flatMap(({ id, parts, role }): ConversationLine[] => {
    if (role !== 'assistant' && role !== 'user') {
      return [];
    }
    const text = parts
      .map((part) => (part.type === 'text' ? part.content : ''))
      .join('')
      .trim();
    return text ? [{ id, role, text }] : [];
  });
}

const PROBLEMS = {
  failed:
    'That did not go through. Send it again, or select New change to start over.',
  stuck: 'This conversation cannot continue. Select New change to start again.',
  unavailable:
    'The assistant is not available right now. You can still edit the plan by hand.',
};

export function PlanAssistantConversation({
  busy,
  children,
  childrenAt,
  draft,
  inputRef,
  lines,
  newChangeRef,
  onDraftChange,
  onNewChange,
  onRetry,
  onSend,
  onStop,
  problem,
  ready,
}: PlanAssistantConversationProps) {
  const headingId = useId();
  const inputId = useId();
  const items = lines.map(({ id, role, text }) => (
    <li key={id}>
      <span className="block text-sm font-semibold">
        {role === 'user' ? 'You' : 'Assistant'}
      </span>{' '}
      <span className="wrap-anywhere whitespace-pre-wrap">{text}</span>
    </li>
  ));
  if (children) {
    // Not read out in full when it appears; the assistant's reply says it is ready.
    items.splice(
      childrenAt ?? items.length,
      0,
      <li aria-live="off" key="review">
        {children}
      </li>
    );
  }
  const canSend = ready && !busy && draft.trim() !== '';

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-lg border border-main-border bg-base-100 p-4 sm:p-6"
    >
      <h2 className="text-xl font-bold" id={headingId}>
        Describe a change
      </h2>
      <p className="mt-1 text-sm text-base-content/80">
        Describe a change to this plan in your own words. Nothing changes until
        you select Apply.
      </p>
      <div aria-label="Conversation" className="mt-4" role="log">
        <ul className="space-y-3">{items}</ul>
      </div>
      <p className="mt-3 text-sm text-base-content/80" role="status">
        {busy
          ? 'Working on it'
          : !ready && problem !== 'unavailable' && 'Starting the assistant'}
      </p>
      {problem && (
        <div className="mt-4 text-sm text-error" role="alert">
          <p>{PROBLEMS[problem]}</p>
        </div>
      )}
      {problem === 'unavailable' && (
        <button
          className="btn btn-outline btn-sm mt-2"
          onClick={onRetry}
          type="button"
        >
          Try again
        </button>
      )}
      {onNewChange && (
        <button
          className={`btn mt-4 ${problem === 'failed' ? 'btn-outline' : 'btn-primary'}`}
          onClick={onNewChange}
          ref={newChangeRef}
          type="button"
        >
          New change
        </button>
      )}
      <form
        className="mt-4"
        hidden={Boolean(onNewChange) && problem !== 'failed'}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSend) {
            onSend();
          }
        }}
      >
        <label className="font-medium" htmlFor={inputId}>
          What would you like to change?
        </label>
        <textarea
          className="textarea mt-1 w-full"
          id={inputId}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              if (canSend) {
                onSend();
              }
            }
          }}
          placeholder="Create a new GSR position funded on award SP012345"
          ref={inputRef}
          rows={2}
          value={draft}
        />
        <div className="mt-2 flex justify-end gap-2">
          {busy && (
            <button className="btn btn-ghost" onClick={onStop} type="button">
              Stop
            </button>
          )}
          <button className="btn btn-primary" disabled={!canSend} type="submit">
            Send
          </button>
        </div>
      </form>
    </section>
  );
}
