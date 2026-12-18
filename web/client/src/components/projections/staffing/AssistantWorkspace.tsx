import {
  Choices,
  Composer,
} from '@/components/projections/staffing/AssistantControls.tsx';
import { useRef, useState, useEffect } from 'react';
import {
  ArrowPathIcon,
  ChatBubbleLeftRightIcon,
  ChevronRightIcon,
  ExclamationTriangleIcon,
  CalendarDaysIcon,
  BanknotesIcon,
  CheckIcon,
} from '@heroicons/react/24/outline';
import { useFundingHistory } from '@/components/projections/staffing/directFunding.ts';
import {
  HistoryBar,
  type LiveProps,
} from '@/components/projections/staffing/TimelinePaint.tsx';
import { Impact } from '@/components/projections/staffing/TeamTools.tsx';
import {
  dayLabel,
  periodLabel,
  type AssistantView,
} from '@/components/projections/staffing/staffing.ts';
import { describeSplit } from '@/components/projections/staffing/teamFunding.ts';
import {
  staffingGuide,
  type Answer,
  type Suggestion,
} from '@/components/projections/staffing/staffingGuide.ts';
import {
  peopleLabel,
  type Slot,
} from '@/components/projections/staffing/staffingTopics.ts';
import { respond } from '@/components/projections/staffing/staffingPrompts.ts';
import {
  AssistantSheet,
  AssistantWorksheet,
  AssistantTimeline,
} from '@/components/projections/staffing/AssistantReadouts.tsx';

interface Exchange {
  answer: Answer;
  question: string;
}
interface Conversation {
  exchanges: Exchange[];
  plan: LiveProps['plan'];
  topic?: number;
}

function Proposal({
  apply,
  before,
  compare,
  discard,
  original,
  reply,
}: {
  apply: () => void;
  before: LiveProps;
  compare: () => void;
  discard: () => void;
  original: boolean;
  reply: Answer;
}) {
  const { preview } = reply;
  if (!preview) {
    return null;
  }
  const { after, edits } = preview;
  const sources = before.plan.content.fundingSources;
  const changes = edits.flatMap((e) =>
    e.changes.map((c) => {
      const slot = reply.slots.find(
        (s) =>
          s.member.item.id === e.appointment.id &&
          s.period.startDate <= c.startDate &&
          s.period.endDate >= c.endDate
      )!;
      return { name: slot.member.name, period: c, previous: slot.period };
    })
  );
  return (
    <section
      aria-label="Proposed funding"
      className="space-y-2.5 rounded-lg border border-primary/30 bg-base-100 p-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          {original ? 'Current draft' : 'Proposed funding'}
        </h3>
        <button
          className="text-xs font-semibold text-primary underline underline-offset-2"
          onClick={compare}
          type="button"
        >
          {original ? 'Show proposal' : 'Compare with draft'}
        </button>
      </div>
      <div className="max-h-48 divide-y divide-main-border overflow-y-auto">
        {changes.map(({ name, period, previous }, i) => (
          <div className="py-1 text-xs leading-relaxed" key={i}>
            <strong>{name}</strong> · {periodLabel(period)}
            <p>{describeSplit(original ? previous : period, sources)}</p>
          </div>
        ))}
      </div>
      {!original && (
        <Impact
          after={after}
          before={before}
          edits={edits.map((e) => e.appointment.id)}
        />
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-main-border pt-2.5">
        <button
          className="btn btn-sm btn-primary"
          disabled={original}
          onClick={apply}
          type="button"
        >
          <CheckIcon aria-hidden="true" className="size-4" />
          Apply to draft
        </button>
        <button
          className="btn btn-sm btn-ghost"
          onClick={discard}
          type="button"
        >
          Discard
        </button>
        <span className="text-xs text-base-content/75">
          Save plan to keep changes.
        </span>
      </div>
    </section>
  );
}

function Earlier({ turns }: { turns: Exchange[] }) {
  return (
    <div className="space-y-3 text-sm">
      {turns.map(({ answer, question }, i) => (
        <div className="space-y-1.5" key={i}>
          <p className="ml-auto w-fit max-w-[95%] rounded-lg rounded-br-sm bg-blue-100 px-3 py-2 text-blue-950">
            {question}
          </p>
          <p className="text-base-content/80">{answer.text}</p>
        </div>
      ))}
    </div>
  );
}

export function AssistantWorkspace(props: LiveProps & { view: AssistantView }) {
  const { plan, view } = props;
  const guide = staffingGuide(props);
  const { topics } = guide;
  const history = useFundingHistory(props);
  const [session, update] = useState<Conversation>();
  const [original, compare] = useState(false);
  const chat = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLDivElement>(null);
  const scroll = useRef(false);
  const isDesk = view === 'desk';
  const review = view === 'review';
  // Each proposed edit comes from one version of the plan. Never apply an old
  // preview over a refreshed or independently edited draft.
  const current = session?.plan === plan ? session : undefined;
  const topic = review ? (current?.topic ?? (topics.length ? 0 : -1)) : -1;
  const active = topics[topic];
  const exchanges = current?.exchanges ?? [];
  const last = exchanges.at(-1);
  const prior = exchanges.slice(0, -1);
  const reply =
    last?.answer ?? (active ? guide.topic(active) : guide.welcome());
  const initial = !last && !active;
  const preview = reply.preview;
  function reset(index?: number) {
    update({ exchanges: [], plan, topic: index });
    compare(false);
  }
  function ask({ label, run }: Suggestion) {
    const answer = run();
    scroll.current = true;
    update({
      exchanges: [...exchanges, { answer, question: label }],
      plan,
      topic,
    });
    compare(false);
  }
  function select(slot: Slot) {
    ask({
      label: slot.member.name + ' · ' + periodLabel(slot.period),
      run: () => guide.person(slot),
    });
  }
  useEffect(() => {
    if (!scroll.current) {
      return;
    }
    scroll.current = false;
    latest.current?.focus({ preventScroll: true });
    if (isDesk && latest.current?.parentElement) {
      latest.current.parentElement.scrollTop = latest.current.offsetTop;
    }
    const target =
      isDesk &&
      latest.current?.parentElement &&
      latest.current.parentElement.scrollHeight ===
        latest.current.parentElement.clientHeight
        ? latest.current
        : chat.current;
    target?.scrollIntoView?.({
      block: isDesk ? 'nearest' : 'start',
      inline: 'nearest',
    });
  }, [isDesk, session]);
  const readout = { guide, original, reply, select };
  const composer = (
    <Composer
      initial={initial}
      key={exchanges.length}
      send={(input) =>
        ask({ label: input, run: () => respond(guide, input, reply) })
      }
    />
  );
  const choices = <Choices ask={ask} choices={reply.choices} />;
  const conversation = (
    <div
      className={
        'min-w-0 scroll-mt-24 scroll-mb-6 space-y-3 wrap-anywhere ' +
        (view === 'ask'
          ? ''
          : 'rounded-xl border border-main-border bg-slate-50 p-3 sm:p-4')
      }
      ref={chat}
    >
      {(view !== 'ask' || last) && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
            <ChatBubbleLeftRightIcon
              aria-hidden="true"
              className="size-5 text-primary"
            />
            {review && active
              ? 'Review ' + (topic + 1) + ' of ' + topics.length
              : 'Ask Walter'}
          </h3>
          {last && (
            <button
              className="btn btn-xs btn-ghost text-primary"
              onClick={() => reset(topic)}
              type="button"
            >
              <ArrowPathIcon aria-hidden="true" className="size-3.5" />
              Start over
            </button>
          )}
        </div>
      )}
      {view === 'ask' && initial ? (
        <div className="space-y-2">
          {composer}
          {choices}
        </div>
      ) : (
        <>
          <div
            className={
              isDesk
                ? 'relative @4xl:max-h-[min(63vh,43rem)] @4xl:overflow-y-auto pr-1 text-sm'
                : 'text-sm'
            }
          >
            {prior.length > 0 &&
              (isDesk ? (
                <Earlier turns={prior} />
              ) : (
                <details className="mb-2">
                  <summary className="cursor-pointer text-xs font-semibold text-primary">
                    Earlier messages ({prior.length})
                  </summary>
                  <Earlier turns={prior} />
                </details>
              ))}
            <div
              className={
                'space-y-3 ' +
                (view === 'ask' && preview
                  ? '@4xl:grid @4xl:grid-cols-2 @4xl:gap-5'
                  : '')
              }
              ref={latest}
              tabIndex={-1}
            >
              <div className="space-y-2.5">
                {last && (
                  <p
                    className={
                      'w-fit max-w-[96%] rounded-lg rounded-br-sm bg-blue-100 px-3 py-2 text-sm text-blue-950 ' +
                      (isDesk ? 'ml-auto' : '')
                    }
                  >
                    {last.question}
                  </p>
                )}
                <div
                  className={review && !last ? 'space-y-2' : 'leading-relaxed'}
                  role="status"
                >
                  {review && !last && active ? (
                    <>
                      <h4 className="text-lg leading-snug font-semibold">
                        {active.title}
                      </h4>
                      <p>{active.description}</p>
                    </>
                  ) : (
                    reply.text
                  )}
                </div>
                {reply.caution && (
                  <p className="rounded-md border-l-[3px] border-amber-600 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950">
                    {reply.caution}
                  </p>
                )}
                {review && !preview && reply.slots.length > 0 && (
                  <AssistantSheet {...readout} focusOnly />
                )}
                {view === 'ask' && choices}
              </div>
              {preview && (
                <Proposal
                  apply={() => {
                    if (
                      history.applyAll(
                        preview.edits,
                        'Updated ' + peopleLabel(reply.slots) + ' in the draft.'
                      )
                    ) {
                      reset();
                    }
                  }}
                  before={props}
                  compare={() => compare(!original)}
                  discard={() => reset(topic)}
                  original={original}
                  reply={reply}
                />
              )}
              {view !== 'ask' && choices}
            </div>
          </div>
          {composer}
        </>
      )}
    </div>
  );
  return (
    <div className="min-w-0 space-y-3">
      <HistoryBar history={history} onReset={() => reset()} />
      {view === 'ask' ? (
        <>
          {conversation}
          <AssistantTimeline {...readout} />
        </>
      ) : isDesk ? (
        <div className="grid min-w-0 items-start gap-4 @4xl:grid-cols-[1.6fr_minmax(20rem,1fr)]">
          <div className="order-2 min-w-0 @4xl:order-1">
            <AssistantWorksheet {...readout} />
          </div>
          <div className="order-1 min-w-0 @4xl:sticky @4xl:top-20 @4xl:order-2">
            {conversation}
          </div>
        </div>
      ) : (
        <div className="grid min-w-0 items-start gap-5 @4xl:grid-cols-[minmax(15rem,1fr)_minmax(0,2.1fr)]">
          <nav aria-label="Review topics" className="min-w-0">
            <h3 className="mb-2 text-sm font-semibold">
              Needs attention · {topics.length}
            </h3>
            {topics.map((t, i) => {
              const Icon =
                t.kind === 'gap'
                  ? CalendarDaysIcon
                  : t.kind === 'budget'
                    ? BanknotesIcon
                    : ExclamationTriangleIcon;
              return (
                <button
                  aria-current={i === topic ? 'step' : undefined}
                  className={
                    'flex w-full items-center gap-2.5 rounded-lg border p-3 text-left text-sm hover:bg-blue-50 ' +
                    (i === topic
                      ? 'border-primary/50 bg-blue-50 text-blue-950'
                      : 'border-transparent')
                  }
                  key={i}
                  onClick={() => reset(i)}
                  type="button"
                >
                  <Icon aria-hidden="true" className="size-5 shrink-0" />
                  <span className="min-w-0 grow wrap-anywhere">
                    <span className="block font-semibold">{t.title}</span>
                    <span className="text-xs text-base-content/75">
                      {peopleLabel(t.slots)}
                      {t.kind !== 'budget' &&
                        ' · from ' +
                          dayLabel(
                            t.slots.map((s) => s.period.startDate).sort()[0]
                          )}
                    </span>
                  </span>
                  <ChevronRightIcon
                    aria-hidden="true"
                    className="size-4 shrink-0"
                  />
                </button>
              );
            })}
            <button
              aria-pressed={topic === -1}
              className="btn btn-sm btn-ghost mt-2 w-full text-primary"
              onClick={() => reset(-1)}
              type="button"
            >
              Show the whole team
            </button>
          </nav>
          <div className="min-w-0 space-y-3">
            {conversation}
            {!active && <AssistantSheet {...readout} />}
          </div>
        </div>
      )}
    </div>
  );
}
