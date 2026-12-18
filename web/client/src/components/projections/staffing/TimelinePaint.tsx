import { useRef, useState } from 'react';
import {
  ArrowUturnLeftIcon,
  ArrowUturnRightIcon,
  PencilSquareIcon,
  PaintBrushIcon,
} from '@heroicons/react/24/outline';
import type { ProjectionAppointment } from '@/queries/projections.ts';
import {
  staffingPeriods,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import {
  fundingMonthLabel,
  fundingMonthRange,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';
import { projectionSeriesTextColor } from '@/components/projections/projectionFormatting.ts';
import { DateFields } from '@/components/projections/staffing/ChangeDialog.tsx';
import {
  BudgetNotes,
  CoverageNote,
  ShareList,
} from '@/components/projections/staffing/FundingHelp.tsx';
import {
  appointmentName,
  clip,
  paintPeriods,
  useFundingHistory,
  type Brush,
  type DirectProps,
} from '@/components/projections/staffing/directFunding.ts';
import {
  changeFunding,
  color,
  coverageText,
  dateError,
  eligibleShares,
  isBalanced,
  parsePercent,
  pct,
  periodLabel,
  sourceName,
  totalShare,
  type Dates,
  type SourceId,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  computePiProjection,
  type AppointmentFundingMonth,
} from '@/lib/piProjection.ts';
import {
  buildSourceFundingBalances,
  type SourceFundingBalances,
} from '@/lib/projectionFundingBalances.ts';

export interface LiveProps extends DirectProps {
  months: AppointmentFundingMonth[];
  sourceBalances: SourceFundingBalances;
}

export function HistoryBar({
  history,
  onReset,
}: {
  history: ReturnType<typeof useFundingHistory>;
  onReset?: () => void;
}) {
  if (!history.notice) {
    return null;
  }
  return (
    <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-2 border-t border-primary/30 bg-base-100 px-4 py-2 text-sm shadow-[0_-3px_12px_rgb(0_0_0/0.08)]">
      <span role="status">{history.notice}</span>
      <div className="flex gap-1">
        {(['undo', 'redo'] as const).map((action) => {
          const Icon =
            action === 'undo' ? ArrowUturnLeftIcon : ArrowUturnRightIcon;
          return (
            <button
              className="btn btn-sm"
              disabled={!history[action]}
              key={action}
              onClick={() => {
                history[action]?.();
                onReset?.();
              }}
              type="button"
            >
              <Icon aria-hidden="true" className="size-4" />
              {action === 'undo' ? 'Undo' : 'Redo'}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Each month has the same width. Date boundaries inside a month use its actual day count.
function axis(date: string, months: string[], inclusiveEnd = false) {
  const month = date.slice(0, 7);
  const days = Number(fundingMonthRange(month).endDate.slice(-2));
  return (
    (100 *
      (months.indexOf(month) +
        (Number(date.slice(-2)) - (inclusiveEnd ? 0 : 1)) / days)) /
    months.length
  );
}

export function band(dates: Dates, months: string[]) {
  const left = axis(dates.startDate, months);
  return {
    left: left + '%',
    width: axis(dates.endDate, months, true) - left + '%',
  };
}

function Track({
  months,
  periods,
  sources,
}: {
  months: string[];
  periods: FundingPeriod[];
  sources: Sources;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-md bg-base-200"
    >
      {periods.map((p) => {
        const shares = eligibleShares(p, sources);
        const total = totalShare(shares);
        return (
          <div
            className="absolute inset-y-0 flex flex-col overflow-hidden border-r border-base-100"
            key={p.startDate}
            style={band(p, months)}
          >
            {shares.map((s, index) => (
              <div
                className="flex min-h-0 items-center overflow-hidden border-b border-white/50 px-2 text-xs font-semibold whitespace-nowrap"
                key={index}
                style={{
                  backgroundColor: color(sources, s.fundingSourceId),
                  color:
                    s.fundingSourceId === null
                      ? 'var(--color-neutral-content)'
                      : projectionSeriesTextColor(
                          sources.findIndex(
                            (source) => source.id === s.fundingSourceId
                          )
                        ),
                  height: pct(s.percent / Math.max(1, total)),
                }}
              >
                <span className="truncate">
                  {pct(s.percent)} · {sourceName(sources, s.fundingSourceId)}
                </span>
              </div>
            ))}
            {total < 1 && !isBalanced(total) && (
              <div
                className="flex min-h-0 flex-1 items-center overflow-hidden bg-amber-50 px-2 text-xs font-bold whitespace-nowrap text-amber-950"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(135deg,transparent 0 6px, rgb(185 127 0 / 10%) 6px 10px)',
                }}
              >
                <span className="truncate">{pct(1 - total)} open</span>
              </div>
            )}
            {total > 1 && !isBalanced(total) && (
              <span className="absolute right-0 top-0 bg-error px-1 text-xs font-semibold text-error-content">
                {pct(total)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

type Range = Dates & { id: number };
export function TimelinePaint(props: LiveProps) {
  const {
    months: funding,
    onEdit,
    onViewSource,
    plan,
    sourceBalances,
    window,
  } = props;
  const { appointments, fundingSources: sources } = plan.content;
  const months = fundingMonths({
    endMonth: window.endDate.slice(0, 7),
    startMonth: window.startDate.slice(0, 7),
  });
  const [tool, setTool] = useState<Brush | 'custom'>('gaps');
  const [custom, setCustom] = useState('25');
  const [source, setSource] = useState<SourceId | undefined>();
  const [selection, select] = useState<Range | null>(null);
  const [anchor, setAnchor] = useState<Range | null>(null);
  const drag = useRef<Range | null>(null);
  const [detail, setDetail] = useState(false);
  const history = useFundingHistory(props);
  const brush = tool === 'custom' ? parsePercent(custom) : tool;
  const reset = () => {
    select(null);
    setAnchor(null);
    setDetail(false);
    drag.current = null;
  };
  function pick(id: number, month: string, extend: boolean, limit: Dates) {
    const bounds = clip(fundingMonthRange(month), limit);
    const start = drag.current ?? (extend ? anchor : null);
    const next = { ...bounds, id };
    if (!start || start.id !== id) {
      setAnchor(next);
      select(next);
    } else {
      select({
        endDate:
          start.endDate > bounds.endDate ? start.endDate : bounds.endDate,
        id,
        startDate:
          start.startDate < bounds.startDate
            ? start.startDate
            : bounds.startDate,
      });
    }
  }
  const options = [...sources.map((s) => s.id), null];
  return (
    <section
      aria-label="Paint funding"
      className="overflow-clip rounded-lg border border-main-border"
    >
      <div className="space-y-3 bg-base-200 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <PaintBrushIcon
            aria-hidden="true"
            className="mr-1 size-5 text-primary"
          />
          {options.map((id) => (
            <button
              aria-pressed={source === id && tool !== 'clear'}
              className={
                'btn btn-sm ' +
                (source === id && tool !== 'clear'
                  ? 'ring-2 ring-primary ring-offset-1'
                  : '')
              }
              key={id ?? 'outside'}
              onClick={() => {
                setSource(id);
                if (tool === 'clear') {
                  setTool('gaps');
                }
              }}
              type="button"
            >
              <span
                aria-hidden="true"
                className="size-3 rounded-sm"
                style={{ backgroundColor: color(sources, id) }}
              />
              {sourceName(sources, id)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['gaps', 'Fill gaps'],
                [1, '100%'],
                [0.5, '50%'],
                ['custom', 'Custom'],
                ['clear', 'Clear funding'],
              ] as const
            ).map(([value, label]) => (
              <button
                aria-pressed={tool === value}
                className={
                  'btn btn-sm ' + (tool === value ? 'btn-primary' : 'btn-ghost')
                }
                key={value}
                onClick={() => setTool(value)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          {tool === 'custom' && (
            <label className="flex items-center gap-1 text-sm">
              <input
                aria-label="New share (%)"
                className="input input-sm w-20"
                inputMode="decimal"
                onChange={(e) => setCustom(e.target.value)}
                value={custom}
              />
              %
            </label>
          )}
          <span className="text-sm">
            {brush === 'gaps'
              ? 'Keep existing coverage and fill only the open time.'
              : brush === 'clear'
                ? 'Leave all selected time unassigned.'
                : brush === 1
                  ? 'Replace every split in the selected dates.'
                  : 'Other active sources split the rest in their current proportions. Without another source, the rest stays open.'}
          </span>
        </div>
        {source === null && tool !== 'clear' && (
          <p className="text-sm">
            Outside funding covers time without charging the plan.
          </p>
        )}
      </div>
      <div className="divide-y divide-main-border">
        {appointments.map((item) => {
          const name = appointmentName(plan, item);
          const periods = staffingPeriods(item, sources, window);
          const limit = {
            endDate: periods.at(-1)?.endDate ?? window.endDate,
            startDate: periods[0]?.startDate ?? window.startDate,
          };
          const dates = selection?.id === item.id ? selection : null;
          const invalid = dates ? dateError(dates, limit) : null;
          const instruction =
            source === undefined && brush !== 'clear'
              ? 'Choose a funding source above.'
              : typeof brush === 'number' &&
                  (!Number.isFinite(brush) || brush <= 0 || brush > 1)
                ? 'Enter a share above 0% and up to 100%.'
                : null;
          const preview =
            dates && !invalid && !instruction
              ? paintPeriods(periods, dates, sources, source ?? null, brush)
              : null;
          const changes = preview?.changes ?? [];
          const label =
            brush === 'clear'
              ? 'Clear funding'
              : source === undefined
                ? 'Choose funding'
                : sourceName(sources, source);
          const result = changes.length
            ? changeFunding(item.id, changes)(createProjectionSession(plan))
            : null;
          const draft = result?.ok ? result.session.draft : null;
          const previewItem =
            draft?.content.appointments.find((a) => a.id === item.id) ?? item;
          const visible = draft
            ? staffingPeriods(previewItem, sources, window)
            : periods;
          const projection = draft ? computePiProjection(draft) : null;
          return (
            <article
              aria-label={name + ' schedule'}
              className={'px-4 py-3 ' + (dates ? 'bg-primary/[0.035]' : '')}
              key={item.id}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  {name}{' '}
                  <span className="ml-2 text-sm font-normal text-base-content/75">
                    {item.title} · {pct(item.fte)} of full time
                  </span>
                </h3>
                <button
                  aria-label={'Edit appointment for ' + name}
                  className="btn btn-ghost btn-sm text-primary"
                  id={'edit-appointment-' + item.id}
                  onClick={() => onEdit(item.id)}
                  type="button"
                >
                  <PencilSquareIcon aria-hidden="true" className="size-4" />
                  Edit appointment
                </button>
              </div>
              {periods.length > 0 ? (
                <div className="overflow-x-auto pb-1">
                  <div style={{ minWidth: months.length * 54 }}>
                    <div className="flex py-1 text-center text-xs font-medium text-base-content/85">
                      {months.map((m) => (
                        <span className="flex-1" key={m}>
                          {fundingMonthLabel(m).replace(' 20', ' ’')}
                        </span>
                      ))}
                    </div>
                    <div
                      className="relative flex h-20 touch-pan-y select-none"
                      onLostPointerCapture={() => {
                        drag.current = null;
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || !e.isPrimary) {
                          return;
                        }
                        const index = Math.floor(
                          ((e.clientX -
                            e.currentTarget.getBoundingClientRect().left) *
                            months.length) /
                            e.currentTarget.getBoundingClientRect().width
                        );
                        if (!months[index]) {
                          return;
                        }
                        const part = clip(
                          fundingMonthRange(months[index]),
                          limit
                        );
                        if (part.startDate > part.endDate) {
                          return;
                        }
                        e.currentTarget.setPointerCapture(e.pointerId);
                        drag.current =
                          e.shiftKey && anchor?.id === item.id
                            ? anchor
                            : { ...part, id: item.id };
                        setAnchor(drag.current);
                        pick(item.id, months[index], true, limit);
                      }}
                      onPointerMove={(e) => {
                        if (
                          drag.current?.id !== item.id ||
                          !e.currentTarget.hasPointerCapture(e.pointerId)
                        ) {
                          return;
                        }
                        const box = e.currentTarget.getBoundingClientRect();
                        const index = Math.min(
                          months.length - 1,
                          Math.max(
                            0,
                            Math.floor(
                              ((e.clientX - box.left) * months.length) /
                                box.width
                            )
                          )
                        );
                        const m = months[index];
                        pick(
                          item.id,
                          m < limit.startDate.slice(0, 7)
                            ? limit.startDate.slice(0, 7)
                            : m > limit.endDate.slice(0, 7)
                              ? limit.endDate.slice(0, 7)
                              : m,
                          true,
                          limit
                        );
                      }}
                    >
                      <Track
                        months={months}
                        periods={visible}
                        sources={sources}
                      />
                      {months.map((month) => {
                        const part = clip(fundingMonthRange(month), limit);
                        const active = part.startDate <= part.endDate;
                        const selected =
                          dates &&
                          !invalid &&
                          dates.startDate <= part.endDate &&
                          dates.endDate >= part.startDate;
                        const info = visible
                          .filter(
                            (p) =>
                              p.endDate >= part.startDate &&
                              p.startDate <= part.endDate
                          )
                          .map((p) => {
                            const shares = eligibleShares(p, sources);
                            return [
                              coverageText(totalShare(shares)),
                              ...shares.map(
                                (s) =>
                                  pct(s.percent) +
                                  ' ' +
                                  sourceName(sources, s.fundingSourceId)
                              ),
                            ].join(', ');
                          })
                          .join(', ');
                        return (
                          <button
                            aria-label={
                              'Select ' +
                              fundingMonthLabel(month) +
                              ' for ' +
                              name +
                              '. ' +
                              info
                            }
                            aria-pressed={!!selected}
                            className="z-10 flex-1 cursor-crosshair border-r border-white/35 hover:bg-white/25 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-black disabled:cursor-default"
                            disabled={!active}
                            key={month}
                            onClick={(e) => {
                              if (e.detail === 0) {
                                pick(item.id, month, e.shiftKey, limit);
                              }
                            }}
                            type="button"
                          />
                        );
                      })}
                      {dates && !invalid && (
                        <div
                          className="pointer-events-none absolute inset-y-0 rounded-sm border-2 border-slate-950 ring-2 ring-inset ring-white"
                          style={band(dates, months)}
                        />
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-sm">
                  Outside the forecast. Check the appointment dates.
                </p>
              )}
              {dates && (
                <div className="my-2 space-y-2 rounded-md border border-primary/25 bg-base-100 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {draft && <strong className="text-primary">Preview</strong>}
                    <button
                      aria-expanded={detail}
                      className="btn btn-sm"
                      onClick={() => setDetail(!detail)}
                      type="button"
                    >
                      {invalid ? 'Edit dates' : periodLabel(dates)}{' '}
                      <PencilSquareIcon aria-hidden="true" className="size-4" />
                    </button>
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() => select({ ...limit, id: item.id })}
                      type="button"
                    >
                      All active months
                    </button>
                    <div className="ml-auto flex gap-2">
                      <button
                        className="btn btn-sm"
                        onClick={reset}
                        type="button"
                      >
                        Cancel
                      </button>
                      <button
                        className="btn btn-sm btn-primary"
                        disabled={!draft}
                        onClick={() => {
                          if (
                            history.apply(
                              item,
                              changes,
                              name + ' · ' + periodLabel(dates) + ' · ' + label
                            )
                          ) {
                            reset();
                          }
                        }}
                        type="button"
                      >
                        Apply to draft
                      </button>
                    </div>
                  </div>
                  {detail && (
                    <DateFields
                      dates={dates}
                      limit={limit}
                      onChange={(d) => select({ ...d, id: item.id })}
                    />
                  )}
                  <div className="space-y-1" role="status">
                    {invalid ||
                      instruction ||
                      preview?.error ||
                      (result && !result.ok && result.error) ||
                      changes.map((c) => (
                        <div
                          className="flex flex-wrap items-center gap-x-4"
                          key={c.startDate}
                        >
                          <span className="font-semibold">
                            {periodLabel(c)}
                          </span>
                          <ShareList shares={c.shares} sources={sources} />
                          <span>{coverageText(totalShare(c.shares))}</span>
                        </div>
                      ))}
                  </div>
                </div>
              )}
              <ScheduleNotes
                item={previewItem}
                months={projection?.appointmentFunding ?? funding}
                onViewSource={onViewSource}
                periods={visible}
                sourceBalances={
                  projection
                    ? buildSourceFundingBalances(sources, projection.rows)
                    : sourceBalances
                }
                sources={sources}
              />
            </article>
          );
        })}
      </div>
      <HistoryBar history={history} onReset={reset} />
    </section>
  );
}

export function ScheduleNotes({
  expanded,
  item,
  months,
  onViewSource,
  periods,
  sourceBalances,
  sources,
}: Pick<LiveProps, 'months' | 'sourceBalances' | 'onViewSource'> & {
  expanded?: boolean;
  item: ProjectionAppointment;
  periods: FundingPeriod[];
  sources: Sources;
}) {
  return (
    <div className="mt-1 space-y-1 text-sm">
      {item.hasUnmatchedFunding && (
        <p>
          Walter couldn’t match an imported funding task. Check the open time
          before saving.
        </p>
      )}
      {item.monthlySalary === null && (
        <p>
          Enter a salary in Edit appointment to include pay in the forecast.
        </p>
      )}
      {periods.map((p, i) => {
        const active = eligibleShares(p, sources);
        return isBalanced(totalShare(active)) &&
          active.length === p.shares.length ? null : (
          <details key={p.startDate} open={expanded}>
            <summary className="cursor-pointer font-medium text-amber-950">
              {periodLabel(p)} · {coverageText(totalShare(active))} · Why?
            </summary>
            <CoverageNote
              period={p}
              previous={periods[i - 1]}
              showTotal={false}
              sources={sources}
            />
          </details>
        );
      })}
      <BudgetNotes
        expanded={expanded}
        months={months.filter((m) => m.appointmentId === item.id)}
        onViewSource={onViewSource}
        sourceBalances={sourceBalances}
        sources={sources}
      />
    </div>
  );
}
