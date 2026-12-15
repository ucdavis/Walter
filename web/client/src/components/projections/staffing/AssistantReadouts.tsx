import { useState, type ReactNode } from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import {
  fundingMonthLabel,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';
import { BlockLayers } from '@/components/projections/staffing/TeamBlocks.tsx';
import { band } from '@/components/projections/staffing/TimelinePaint.tsx';
import { FundLabel } from '@/components/projections/staffing/TeamTools.tsx';
import {
  describeSplit,
  pieces,
  team,
  teamDates,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  pct,
  periodLabel,
} from '@/components/projections/staffing/staffing.ts';
import type {
  Answer,
  Guide,
} from '@/components/projections/staffing/staffingGuide.ts';
import {
  staffingTopics,
  type Slot,
} from '@/components/projections/staffing/staffingTopics.ts';

export interface ReadoutProps {
  guide: Guide;
  original: boolean;
  reply: Answer;
  select: (slot: Slot) => void;
}

function readout({ guide, original, reply }: ReadoutProps) {
  const { preview } = reply;
  const rows =
    preview && !original
      ? team(preview.after.plan, guide.window)
      : guide.members;
  const highlight = preview
    ? preview.edits.flatMap((e) =>
        e.changes.map((c) => ({ id: e.appointment.id, range: c }))
      )
    : reply.slots.map((s) => ({ id: s.member.item.id, range: s.period }));
  const selected = (s: Slot) =>
    highlight.some(
      (h) =>
        s.member.item.id === h.id &&
        s.period.startDate <= h.range.endDate &&
        s.period.endDate >= h.range.startDate
    );
  const topics =
    preview && !original
      ? staffingTopics(rows, preview.after).topics
      : guide.topics;
  const note = (s: Slot) =>
    topics
      .filter(
        (t) =>
          t.kind !== 'gap' &&
          t.slots.some(
            (slot) =>
              slot.member.item.id === s.member.item.id &&
              slot.period.startDate === s.period.startDate
          )
      )
      .map((t) => t.title)
      .join('. ');
  return { note, rows, selected };
}

export function AssistantTimeline(
  props: ReadoutProps & { inline?: { card: ReactNode; id: number } }
) {
  const { guide, reply, select } = props;
  const { note, rows, selected } = readout(props);
  const { sources, window } = guide;
  const months = fundingMonths({
    endMonth: window.endDate.slice(0, 7),
    startMonth: window.startDate.slice(0, 7),
  });
  const columns =
    'grid grid-cols-[9.5rem_minmax(0,1fr)] items-center sm:grid-cols-[12rem_minmax(0,1fr)]';
  return (
    <section aria-label="Team funding timeline" className="min-w-0">
      <div className="@container overflow-x-auto rounded-lg border border-main-border">
        <div style={{ minWidth: Math.max(560, months.length * 66 + 180) }}>
          <div className={columns + ' bg-base-200 text-xs font-medium'}>
            <strong className="sticky left-0 z-10 bg-base-200 px-3 py-2 text-sm">
              {rows.length} appointments
            </strong>
            <div className="flex">
              {months.map((m) => (
                <span className="flex-1 text-center" key={m}>
                  {fundingMonthLabel(m).replace(' 20', ' ’')}
                </span>
              ))}
            </div>
          </div>
          {rows.map((member) => {
            const { item, periods } = member;
            const current = periods.some((period) =>
              selected({ member, period })
            );
            return (
              <div
                className={columns + ' border-t border-main-border'}
                key={item.id}
              >
                <div
                  className={
                    'sticky left-0 z-10 h-full content-center px-3 py-1.5 ' +
                    (current ? 'bg-blue-50' : 'bg-base-100')
                  }
                >
                  <p className="text-sm font-semibold wrap-anywhere">
                    {member.name}
                  </p>
                  <p className="truncate text-xs text-base-content/75">
                    {pct(item.fte)} · {item.title}
                  </p>
                </div>
                <div
                  className="relative"
                  style={{
                    backgroundImage:
                      'linear-gradient(to right,#e2e8f0 1px, transparent 1px)',
                    backgroundSize: 100 / months.length + '% 100%',
                    height: Math.max(
                      50,
                      ...periods.map((p) => pieces(p, sources).length * 19 + 10)
                    ),
                  }}
                >
                  {periods.length === 0 && (
                    <span className="block p-3 text-sm">
                      Outside this forecast
                    </span>
                  )}
                  {periods.map((period) => {
                    const slot = { member, period };
                    const warning = note(slot);
                    const label = member.name + ' · ' + periodLabel(period);
                    return (
                      <TooltipLabel
                        asChild
                        key={period.startDate}
                        label={
                          <button
                            aria-disabled={!!reply.preview}
                            className={
                              'absolute inset-y-1 flex min-w-[4px] flex-col overflow-hidden rounded-md border-x border-white text-left hover:z-[1] hover:ring-2 hover:ring-primary focus-visible:z-[1] focus-visible:outline-2 focus-visible:outline-primary ' +
                              (selected(slot)
                                ? 'z-[1] ring-2 ring-primary ring-offset-1'
                                : '')
                            }
                            onClick={() => {
                              if (!reply.preview) {
                                select(slot);
                              }
                            }}
                            style={band(period, months)}
                            type="button"
                          >
                            <span className="sr-only">{label}. </span>
                            <BlockLayers period={period} sources={sources} />
                            {warning && (
                              <span className="absolute right-0.5 top-0.5 rounded bg-amber-50 px-0.5 text-amber-900">
                                <ExclamationTriangleIcon
                                  aria-hidden="true"
                                  className="size-4"
                                />
                                <span className="sr-only">{warning}</span>
                              </span>
                            )}
                          </button>
                        }
                        tooltip={
                          <div className="space-y-1">
                            <strong>{label}</strong>
                            <p>{describeSplit(period, sources)}</p>
                            {warning && <p>{warning}</p>}
                            {!reply.preview && (
                              <p>Select to ask about this period.</p>
                            )}
                          </div>
                        }
                        variant="card"
                      />
                    );
                  })}
                </div>
                {props.inline?.id === item.id && (
                  <div className="sticky left-0 col-span-full w-[100cqi] min-w-0">
                    {props.inline.card}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-base-content/75">
        Shares are percentages of each appointment. Stripes mark time without a
        payer. Outside pay is covered elsewhere.
      </p>
    </section>
  );
}

export function AssistantWorksheet(props: ReadoutProps) {
  const { guide, reply } = props;
  const { busiest, dates } = teamDates(
    guide.members,
    guide.sources,
    guide.window
  );
  const [at, setAt] = useState(busiest);
  const [all, showAll] = useState(false);
  const previous = dates.findLast((d) => d < at);
  const next = dates.find((d) => d > at);
  const expanded =
    all ||
    !!reply.preview ||
    reply.slots.some((s) => s.period.startDate > at || s.period.endDate < at);
  return (
    <div className="space-y-2">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-1.5">
        {expanded ? (
          <span className="text-sm font-semibold">
            All dates in the forecast
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-1 text-sm">
            <label className="flex items-center gap-2 font-medium">
              As of
              <input
                className="input input-sm w-auto"
                max={guide.window.endDate}
                min={guide.window.startDate}
                onChange={(e) => {
                  if (e.target.validity.valid && e.target.value) {
                    setAt(e.target.value);
                  }
                }}
                type="date"
                value={at}
              />
            </label>
            <button
              aria-label="Previous funding change"
              className="btn btn-square btn-sm"
              disabled={!previous}
              onClick={() => previous && setAt(previous)}
              type="button"
            >
              <ChevronLeftIcon aria-hidden="true" className="size-4" />
            </button>
            <button
              aria-label="Next funding change"
              className="btn btn-square btn-sm"
              disabled={!next}
              onClick={() => next && setAt(next)}
              type="button"
            >
              <ChevronRightIcon aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}
        {!reply.preview && !reply.slots.length && (
          <button
            className="btn btn-sm btn-ghost text-primary"
            onClick={() => showAll(!all)}
            type="button"
          >
            {all ? 'Show one day' : 'Show all dates'}
          </button>
        )}
      </div>
      <AssistantSheet {...props} at={expanded ? undefined : at} />
    </div>
  );
}

export function AssistantSheet(
  props: ReadoutProps & { at?: string; focusOnly?: boolean }
) {
  const { at, focusOnly, guide, reply, select } = props;
  const { note, rows, selected } = readout(props);
  const cols =
    'grid grid-cols-[minmax(7rem,1fr)_minmax(8rem,1.4fr)] items-center gap-x-2 @xl:grid-cols-[1fr_1.1fr_1.45fr]';
  return (
    <section
      aria-label={focusOnly ? 'Under review' : 'Appointment worksheet'}
      className="@container min-w-0"
    >
      <div className="overflow-hidden rounded-lg border border-main-border">
        <div className={cols + ' bg-base-200 px-3 py-2 text-xs font-semibold'}>
          <span>Appointment</span>
          <span className="hidden @xl:block">Dates</span>
          <span>Paid by</span>
        </div>
        {rows.map((member) => {
          const periods = member.periods.filter(
            (period) =>
              (!focusOnly || selected({ member, period })) &&
              (!at || (period.startDate <= at && period.endDate >= at))
          );
          if (!periods.length && focusOnly) {
            return null;
          }
          return (
            <div className="border-t border-main-border" key={member.item.id}>
              {!periods.length && (
                <p className="p-3 text-sm">
                  {member.name} ·{' '}
                  {at ? 'Inactive on this day' : 'Outside this forecast'}
                </p>
              )}
              {periods.map((period, i) => {
                const slot = { member, period };
                const warning = note(slot);
                const dates = periodLabel(period);
                return (
                  <button
                    aria-disabled={!!reply.preview}
                    className={
                      cols +
                      ' w-full border-l-[3px] py-2 pr-3 pl-2 text-left text-sm wrap-anywhere focus-visible:-outline-offset-2 ' +
                      (i ? 'border-t border-t-main-border/60 ' : '') +
                      (selected(slot) && (!focusOnly || reply.preview)
                        ? 'border-l-primary bg-primary/5 '
                        : 'border-l-transparent ') +
                      (!reply.preview ? 'hover:bg-base-200' : '')
                    }
                    key={period.startDate}
                    onClick={() => {
                      if (!reply.preview) {
                        select(slot);
                      }
                    }}
                    type="button"
                  >
                    <span className="min-w-0">
                      <span className={i ? 'sr-only' : 'block font-semibold'}>
                        {member.name}
                      </span>
                      {!i && (
                        <span className="hidden text-xs text-base-content/75 @xl:block">
                          {pct(member.item.fte)} of full time
                        </span>
                      )}
                      <span className="block text-xs @xl:hidden">{dates}</span>
                    </span>
                    <span className="hidden text-xs font-medium @xl:block">
                      {dates}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className="min-w-0 grow space-y-0.5">
                        {pieces(period, guide.sources).map((p, index) => (
                          <span
                            className={
                              'flex flex-wrap items-baseline justify-between gap-x-2 text-xs ' +
                              (p.fund === 'open'
                                ? 'font-semibold text-amber-900'
                                : '')
                            }
                            key={index}
                          >
                            <FundLabel fund={p.fund} sources={guide.sources} />
                            <span className="font-semibold tabular-nums">
                              {pct(p.amount)}
                            </span>
                          </span>
                        ))}
                      </span>
                      {!reply.preview && (
                        <ChevronRightIcon
                          aria-hidden="true"
                          className="size-3.5 shrink-0 text-slate-600"
                        />
                      )}
                    </span>
                    {warning && !focusOnly && (
                      <span className="col-span-full mt-1 flex items-center gap-1 text-xs text-amber-900">
                        <ExclamationTriangleIcon
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                        />
                        {warning}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
