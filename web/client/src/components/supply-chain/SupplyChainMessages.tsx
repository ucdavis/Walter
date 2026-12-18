import {
  type AssistantMessage,
  type AssistantMessagePart,
  useAssistant,
} from '@ucdavis/caes-ai-assistant-react';
import { toolOutputEnvelopeSchema } from '@ucdavis/caes-ai-protocol';
import { Fragment, type ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

type Turn = { question: AssistantMessage; replies: AssistantMessage[] };

function groupByQuestion(messages: AssistantMessage[]) {
  const turns: Turn[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      turns.push({ question: message, replies: [] });
    }
    if (message.role === 'assistant') {
      turns.at(-1)?.replies.push(message);
    }
  }
  return turns;
}

function stepStatus(state: string, working: boolean) {
  if (state === 'error') {
    return 'Failed';
  }
  if (state === 'complete') {
    return 'Done';
  }
  return working ? 'Working…' : 'Stopped';
}

const markdownComponents: Components = {
  a({ children: linkText, href }) {
    if (!href || !/^(https?:\/\/|\/|#)/i.test(href)) {
      return <>{linkText}</>;
    }
    const external = /^https?:\/\//i.test(href);
    return (
      <a
        href={href}
        rel={external ? 'noreferrer noopener' : undefined}
        target={external ? '_blank' : undefined}
      >
        {linkText}
      </a>
    );
  },
};

function ChatMarkdown({ children }: { children: string }) {
  return (
    <Markdown components={markdownComponents} remarkPlugins={[remarkGfm]}>
      {children}
    </Markdown>
  );
}

type ToolCall = Extract<AssistantMessagePart, { type: 'tool-call' }>;

function ToolStep({
  call,
  label,
  output,
  working,
}: {
  call: ToolCall;
  label: string;
  output?: unknown;
  working: boolean;
}) {
  const heading = (
    <>
      {label} <span>{stepStatus(call.state, working)}</span>
    </>
  );
  if (output === undefined) {
    return <p className="supply-chat-step">{heading}</p>;
  }
  return (
    <details className="supply-chat-step">
      <summary>{heading}</summary>
      <pre>{JSON.stringify(output, null, 2)}</pre>
    </details>
  );
}

function Answer({
  replies,
  working,
}: {
  replies: AssistantMessage[];
  working: boolean;
}) {
  const { renderers, session } = useAssistant();
  const entries: { node: ReactNode; step: boolean }[] = [];
  const parts = replies.flatMap((message) =>
    message.parts.map((part, index) => ({
      key: part.type === 'tool-call' ? part.id : message.id + '-' + index,
      part,
    }))
  );
  const lastTool = parts.findLastIndex(({ part }) => part.type === 'tool-call');
  const lastCalculation = parts.findLastIndex(
    ({ part }) =>
      part.type === 'tool-call' && part.name === 'calculate_purchases'
  );
  const hasFinalText = parts
    .slice(lastTool + 1)
    .some(({ part }) => part.type === 'text' && part.content.trim());
  let proseFirst = false;
  let suppressSummary = false;
  for (const [index, { key, part }] of parts.entries()) {
    if (part.type === 'text' && part.content.trim() && !suppressSummary) {
      entries.push({
        node: <ChatMarkdown key={key}>{part.content}</ChatMarkdown>,
        step: index < lastTool,
      });
    }
    if (part.type !== 'tool-call') {
      continue;
    }
    const parsed = toolOutputEnvelopeSchema.safeParse(part.output);
    const display = parsed.success ? parsed.data.display : undefined;
    const Renderer =
      display?.visibility === 'inline' ? renderers[display.kind] : undefined;
    const label =
      session?.tools.find((tool) => tool.name === part.name)?.presentation
        ?.label ??
      (part.name === 'inspect_product_evidence'
        ? 'Check purchase descriptions'
        : part.name.replaceAll('_', ' '));
    if (Renderer && display && parsed.success && part.state !== 'error') {
      suppressSummary = Boolean(display.suppressAssistantText);
      if (index === lastTool && display.kind === 'purchase-calculation') {
        proseFirst = display.suppressAssistantText === false && hasFinalText;
      }
      entries.push({
        node: (
          <section
            aria-label={label}
            className="caes-ai-assistant__presentation"
            data-caes-ai-slot="presentation"
            key={key}
          >
            {display.kind !== 'reviewed-products' && (
              <div className="caes-ai-assistant__presentation-heading">
                {label}
              </div>
            )}
            <div className="caes-ai-assistant__presentation-content">
              <Renderer data={parsed.data.data} props={display.props} />
            </div>
          </section>
        ),
        // A lookup can establish the scope before the requested calculation.
        step: index < lastCalculation || proseFirst,
      });
    } else {
      if (part.name === 'calculate_purchases') {
        suppressSummary = false;
      }
      // Evidence stays private. Only the tool label and status belong in the transcript.
      const hidden =
        display?.visibility === 'hidden' ||
        part.name === 'inspect_product_evidence';
      entries.push({
        node: (
          <ToolStep
            call={part}
            key={key}
            label={label}
            output={hidden ? undefined : display ? display.props : part.output}
            working={working}
          />
        ),
        step: true,
      });
    }
  }
  if (!entries.length && !working) {
    return null;
  }
  const collapse = !working && entries.some((entry) => !entry.step);
  const history = collapse ? entries.filter((entry) => entry.step) : [];
  const visible = collapse ? entries.filter((entry) => !entry.step) : entries;
  return (
    <article
      className="caes-ai-assistant__message"
      data-caes-ai-slot="message"
      data-role="assistant"
    >
      <span className="caes-ai-assistant__role">Assistant</span>
      {visible.length ? (
        visible.map((entry) => entry.node)
      ) : (
        <p className="supply-chat-step">Working…</p>
      )}
      {history.length > 0 && (
        <details className="supply-chat-history">
          <summary>
            {proseFirst ? 'View supporting figures' : 'Search steps'}
          </summary>
          {history.map((entry) => entry.node)}
        </details>
      )}
    </article>
  );
}

export function SupplyChainMessages({ emptyState }: { emptyState: ReactNode }) {
  const { isLoading, messages } = useAssistant();
  const turns = groupByQuestion(messages);
  if (!turns.length) {
    return (
      <div
        className="caes-ai-assistant__welcome"
        data-caes-ai-slot="empty-state"
      >
        {emptyState}
      </div>
    );
  }
  return (
    <div
      aria-live="polite"
      className="caes-ai-assistant__messages"
      data-caes-ai-slot="messages"
    >
      {turns.map(({ question, replies }, index) => (
        <Fragment key={question.id}>
          <article
            className="caes-ai-assistant__message caes-ai-assistant__message--user"
            data-caes-ai-slot="message"
            data-role="user"
          >
            <span className="caes-ai-assistant__role">You</span>
            <ChatMarkdown>
              {question.parts
                .flatMap((part) => (part.type === 'text' ? [part.content] : []))
                .join('')}
            </ChatMarkdown>
          </article>
          <Answer
            replies={replies}
            working={index === turns.length - 1 && isLoading}
          />
        </Fragment>
      ))}
    </div>
  );
}
