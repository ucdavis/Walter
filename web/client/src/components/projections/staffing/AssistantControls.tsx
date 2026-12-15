import { useState } from 'react';
import { ArrowUpIcon, SparklesIcon } from '@heroicons/react/24/outline';
import type { Suggestion } from '@/components/projections/staffing/staffingGuide.ts';
export function Composer({
  initial,
  placeholder,
  send,
}: {
  initial: boolean;
  placeholder?: string;
  send: (text: string) => void;
}) {
  const [text, setText] = useState('');
  return (
    <form
      className="flex min-w-0 items-center gap-2 rounded-lg border border-primary/45 bg-base-100 p-1.5 pl-3 shadow-sm focus-within:ring-2 focus-within:ring-primary"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) {
          send(text.trim());
          setText('');
        }
      }}
    >
      <SparklesIcon
        aria-hidden="true"
        className="size-5 shrink-0 text-primary"
      />
      <input
        aria-label="Ask Walter"
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent py-1.5 text-sm outline-none placeholder:text-slate-600"
        onChange={(e) => setText(e.target.value)}
        placeholder={
          placeholder ??
          (initial
            ? 'Ask about funding or describe a change…'
            : 'Ask a follow-up…')
        }
        type="text"
        value={text}
      />
      <button
        aria-label="Send message"
        className="btn btn-sm btn-primary btn-square"
        disabled={!text.trim()}
        type="submit"
      >
        <ArrowUpIcon aria-hidden="true" className="size-4" />
      </button>
    </form>
  );
}

export function Choices({
  ask,
  choices,
}: {
  ask: (suggestion: Suggestion) => void;
  choices: Suggestion[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {choices.map((c, i) => (
        <button
          className="min-h-8 max-w-full rounded-full border border-primary/25 bg-base-100 px-3 py-1 text-left text-xs font-semibold wrap-anywhere text-primary hover:border-primary hover:bg-blue-50"
          key={i}
          onClick={() => ask(c)}
          type="button"
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
