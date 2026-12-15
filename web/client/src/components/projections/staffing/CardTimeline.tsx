import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ChevronRightIcon,
  CheckIcon,
  ExclamationTriangleIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import {
  Choices,
  Composer,
} from '@/components/projections/staffing/AssistantControls.tsx';
import { AssistantTimeline } from '@/components/projections/staffing/AssistantReadouts.tsx';
import { useFundingHistory } from '@/components/projections/staffing/directFunding.ts';
import {
  HistoryBar,
  type LiveProps,
} from '@/components/projections/staffing/TimelinePaint.tsx';
import {
  FundLabel,
  Impact,
} from '@/components/projections/staffing/TeamTools.tsx';
import {
  staffingGuide,
  type Answer,
  type Suggestion,
} from '@/components/projections/staffing/staffingGuide.ts';
import { respond } from '@/components/projections/staffing/staffingPrompts.ts';
import { pieces } from '@/components/projections/staffing/teamFunding.ts';
import {
  pct,
  periodLabel,
  type Sources,
  type WarningReview,
} from '@/components/projections/staffing/staffing.ts';
import {
  peopleLabel,
  countPeople,
  type Slot,
} from '@/components/projections/staffing/staffingTopics.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';

type Step = { answer: Answer; label: string };
type Plan = LiveProps['plan'];

function Split({
  period,
  sources,
}: {
  period: FundingPeriod;
  sources: Sources;
}) {
  return (
    <ul className="space-y-1">
      {pieces(period, sources).map((p, i) => (
        <li className="flex flex-wrap items-baseline gap-x-1.5" key={i}>
          <strong className="tabular-nums">{pct(p.amount)}</strong>
          <FundLabel fund={p.fund} sources={sources} />
        </li>
      ))}
    </ul>
  );
}

function ChangeCards({ reply, sources }: { reply: Answer; sources: Sources }) {
  if (!reply.preview) {
    return null;
  }
  return (
    <div className="grid min-w-0 gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
      {reply.preview.edits.flatMap((e) =>
        e.changes.map((change) => {
          const prior = reply.slots.find(
            (s) =>
              s.member.item.id === e.appointment.id &&
              s.period.startDate === change.startDate
          )!;
          return (
            <article
              aria-label={prior.member.name + ' · ' + periodLabel(change)}
              className="min-w-0 overflow-hidden rounded-lg border border-primary/20 bg-base-100 text-xs shadow-sm"
              key={e.appointment.id + '-' + change.startDate}
            >
              <header className="flex flex-wrap items-center justify-between gap-x-2 border-b border-main-border px-3 py-2">
                <h4 className="text-sm font-semibold">{prior.member.name}</h4>
                <span>{periodLabel(change)}</span>
              </header>
              <div className="relative grid grid-cols-2">
                <div className="min-w-0 py-2 pr-4 pl-3">
                  <p className="mb-1.5 font-medium text-base-content/75">
                    Current
                  </p>
                  <Split period={prior.period} sources={sources} />
                </div>
                <span className="absolute top-1/2 left-1/2 -translate-1/2 rounded-full border border-main-border bg-base-100 p-1 text-primary">
                  <ArrowRightIcon aria-hidden="true" className="size-3.5" />
                </span>
                <div className="min-w-0 bg-blue-50 py-2 pr-2 pl-5">
                  <p className="mb-1.5 font-semibold text-primary">Proposed</p>
                  <Split period={change} sources={sources} />
                </div>
              </div>
            </article>
          );
        })
      )}
    </div>
  );
}

// Keep undo available after exiting the walkthrough. The conversation itself
// belongs to one mode and one version of the draft.
export function CardTimeline(props: LiveProps & { review: WarningReview }) {
  const history = useFundingHistory(props);
  return (
    <div className="min-w-0 space-y-2">
      <HistoryBar history={history} />
      <TimelineSession
        key={String(props.review.open)}
        {...props}
        history={history}
      />
    </div>
  );
}

function TimelineSession(
  props: LiveProps & {
    history: ReturnType<typeof useFundingHistory>;
    review: WarningReview;
  }
) {
  const { history, plan, review } = props;
  const guide = staffingGuide(props);
  const { sources, topics } = guide;
  const [index, setIndex] = useState(0);
  const [conversation, setConversation] = useState<{
    plan: Plan;
    steps: Step[];
  }>();
  const [showDraft, compare] = useState(false);
  const steps = conversation?.plan === plan ? conversation.steps : [];
  const step = steps.at(-1);
  const current = Math.min(index, topics.length - 1);
  const warning = review.open ? topics[current] : undefined;
  const reply =
    step?.answer ?? (warning ? guide.topic(warning) : guide.welcome());
  const { preview, slots } = reply;
  const person = countPeople(slots) === 1 ? slots[0].member : undefined;
  const panel = useRef<HTMLElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const [examples, showExamples] = useState(false);
  const active = !!step || review.open;
  const inline = person && !review.open ? person.item.id : undefined;

  useEffect(() => {
    if (!active) {
      return;
    }
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [step, current, active]);

  function change(steps: Step[]) {
    setConversation({ plan, steps });
    compare(false);
    showExamples(false);
  }
  function ask(s: Suggestion) {
    change([...steps, { answer: s.run(), label: s.label }]);
  }
  function select(s: Slot) {
    if (preview) {
      return;
    }
    origin.current =
      document.activeElement?.closest<HTMLElement>('button') ?? null;
    const title = s.member.name + ' · ' + periodLabel(s.period);
    const info = guide.person(s);
    const gap = guide.topics.find(
      (t) =>
        t.kind === 'gap' &&
        t.slots.some(
          (t) =>
            t.member.item.id === s.member.item.id &&
            t.period.startDate === s.period.startDate
        )
    );
    const amount = pieces(s.period, sources).find(
      (p) => p.fund === 'open'
    )?.amount;
    if (amount) {
      const prior = gap?.ended ? gap.title + '. ' : '';
      info.text =
        prior +
        pct(amount) +
        ' of this appointment has no payer. The forecast leaves this cost out.';
    } else {
      const issue = topics.find((t) =>
        t.slots.some(
          (x) =>
            x.member.item.id === s.member.item.id &&
            x.period.startDate === s.period.startDate
        )
      );
      if (issue) {
        info.text = issue.title + '. ' + issue.description;
      }
    }
    change([{ answer: info, label: title }]);
  }
  function clear() {
    change([]);
    if (review.open) {
      review.onChange(false);
    }
    if (origin.current?.isConnected) {
      origin.current.focus({ preventScroll: true });
    } else {
      first.current?.focus({ preventScroll: true });
    }
  }
  function advance(next: number) {
    change([]);
    setIndex(next);
  }
  function apply() {
    if (!preview || conversation?.plan !== plan) {
      return;
    }
    let notice = person
      ? 'Updated funding for ' + person.name + ' in the draft.'
      : 'Updated ' + peopleLabel(slots) + ' in the draft.';
    if (warning) {
      const next = staffingGuide(preview.after).topics;
      const remaining = next.find((t) => t.key === warning.key);
      if (
        warning.kind === 'gap' &&
        remaining &&
        countPeople(remaining.slots) < countPeople(warning.slots)
      ) {
        notice +=
          ' Open time remains for ' +
          peopleLabel(remaining.slots) +
          ' in this group.';
      } else if (!remaining) {
        notice +=
          ' ' +
          (warning.kind === 'gap'
            ? 'This group’s open time is covered.'
            : 'This warning is cleared.');
      }
    }
    if (history.applyAll(preview.edits, notice)) {
      change([]);
      if (!review.open) {
        first.current?.focus({ preventScroll: true });
      }
    }
  }
  const send = (text: string) =>
    ask({ label: text, run: () => respond(guide, text, reply) });
  const title =
    warning && !step
      ? warning.title
      : preview
        ? 'Proposed funding'
        : person && slots.length === 1
          ? person.name + ' · ' + periodLabel(slots[0].period)
          : step?.label;
  const closeLabel = review.open
    ? 'Leave warning walkthrough'
    : 'Close conversation';
  const card = (
    <section
      aria-label={review.open ? 'Warning walkthrough' : 'Funding conversation'}
      className={
        'scroll-mt-44 scroll-mb-8 space-y-3 border-primary/20 bg-slate-50 px-3 py-3 text-sm wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-4 ' +
        (inline !== undefined ? 'border-y' : 'rounded-lg border')
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          clear();
        }
      }}
      ref={panel}
      tabIndex={-1}
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {review.open && warning && (
          <div className="mr-2 flex items-center gap-1.5 text-xs font-semibold text-amber-950">
            <ExclamationTriangleIcon aria-hidden="true" className="size-4" />
            Warning {current + 1} of {topics.length}
          </div>
        )}
        {steps.length > (review.open ? 0 : 1) && (
          <button
            className="btn btn-xs btn-ghost text-primary"
            onClick={() => change(steps.slice(0, -1))}
            type="button"
          >
            <ArrowLeftIcon aria-hidden="true" className="size-3.5" />
            Back
          </button>
        )}
        <h3 className="min-w-0 font-semibold">
          {title ?? 'No staffing warnings left'}
        </h3>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {review.open && topics.length > 1 && !preview && (
            <button
              className="btn btn-sm btn-ghost text-primary"
              onClick={() => advance((current + 1) % topics.length)}
              type="button"
            >
              Next warning
              <ChevronRightIcon aria-hidden="true" className="size-4" />
            </button>
          )}
          {preview && (
            <button
              aria-pressed={showDraft}
              className="btn btn-xs btn-ghost text-primary"
              onClick={() => compare(!showDraft)}
              type="button"
            >
              {showDraft
                ? 'Show proposal on timeline'
                : 'Show draft on timeline'}
            </button>
          )}
          <button
            aria-label={closeLabel}
            className="btn btn-sm btn-ghost btn-square"
            onClick={clear}
            type="button"
          >
            <XMarkIcon aria-hidden="true" className="size-4" />
          </button>
        </div>
      </header>
      {review.open && !warning && !step ? (
        <button className="btn btn-sm" onClick={clear} type="button">
          Return to timeline
        </button>
      ) : (
        <>
          <div
            className={
              preview
                ? 'grid items-start gap-3 @4xl:grid-cols-[minmax(0,1fr)_minmax(17rem,0.68fr)]'
                : 'space-y-1.5'
            }
          >
            {preview && <ChangeCards reply={reply} sources={sources} />}
            <div className="min-w-0 space-y-2">
              <p className="leading-relaxed" role="status">
                {warning && !step ? warning.description : reply.text}
              </p>
              {warning && !step && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {slots.map((s) => (
                    <button
                      className="font-semibold text-primary underline decoration-primary/35 underline-offset-2"
                      key={s.member.item.id + '-' + s.period.startDate}
                      onClick={() => select(s)}
                      type="button"
                    >
                      {s.member.name}{' '}
                      <span className="font-normal text-xs">
                        {periodLabel(s.period)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {reply.caution && (
                <p className="border-l-[3px] border-amber-600 bg-amber-50 px-2 py-1.5 text-amber-950">
                  {reply.caution}
                </p>
              )}
              {preview && (
                <>
                  <Impact
                    after={preview.after}
                    before={props}
                    edits={preview.edits.map((e) => e.appointment.id)}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={showDraft}
                      onClick={apply}
                      type="button"
                    >
                      <CheckIcon aria-hidden="true" className="size-4" />
                      Apply to draft
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() => (review.open ? change([]) : clear())}
                      type="button"
                    >
                      Discard
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 basis-96 flex-wrap items-center gap-2">
              {warning?.sourceId !== undefined &&
                !step &&
                props.onViewSource && (
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => props.onViewSource?.(warning.sourceId!)}
                    type="button"
                  >
                    View funding source
                  </button>
                )}
              <Choices ask={ask} choices={reply.choices} />
            </div>
            <div className="min-w-0 flex-auto basis-64 @4xl:max-w-sm">
              <Composer
                initial={false}
                key={steps.length}
                placeholder={
                  person ? 'Ask about ' + person.name + '…' : 'Ask a follow-up…'
                }
                send={send}
              />
            </div>
          </div>
        </>
      )}
    </section>
  );
  return (
    <div className="min-w-0 space-y-3 outline-none" ref={first} tabIndex={-1}>
      {!active && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1 basis-72">
              <Composer
                initial
                placeholder="Select a period below or ask about funding…"
                send={send}
              />
            </div>
            {topics.length > 0 && (
              <button
                className="btn btn-sm border-amber-200 bg-amber-50 text-amber-950"
                onClick={() => review.onChange(true)}
                type="button"
              >
                <ExclamationTriangleIcon
                  aria-hidden="true"
                  className="size-4"
                />
                {topics.length} staffing{' '}
                {topics.length === 1 ? 'warning' : 'warnings'}
                <ChevronRightIcon aria-hidden="true" className="size-4" />
              </button>
            )}
            <button
              aria-expanded={examples}
              className="btn btn-sm btn-ghost text-primary"
              onClick={() => showExamples(!examples)}
              type="button"
            >
              Examples
            </button>
          </div>
          {examples && <Choices ask={ask} choices={reply.choices} />}
        </>
      )}
      {active && inline === undefined && card}
      <AssistantTimeline
        guide={guide}
        inline={
          active && inline !== undefined ? { card, id: inline } : undefined
        }
        original={showDraft}
        reply={reply}
        select={select}
      />
    </div>
  );
}
