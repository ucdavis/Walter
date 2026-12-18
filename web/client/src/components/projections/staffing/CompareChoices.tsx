import {
  ShareList,
  SplitBar,
} from '@/components/projections/staffing/FundingHelp.tsx';
import { assessment } from '@/components/projections/staffing/teamFunding.ts';
import { useState } from 'react';
import {
  ArrowRightIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  CalendarDaysIcon,
} from '@heroicons/react/24/outline';
import {
  staffingPeriods,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import { computePiProjection } from '@/lib/piProjection.ts';
import {
  buildSourceFundingBalance,
  getAppointmentFundingShortfalls,
} from '@/lib/projectionFundingBalances.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { DateFields } from '@/components/projections/staffing/ChangeDialog.tsx';
import {
  addTo,
  appointmentName,
  useFundingHistory,
} from '@/components/projections/staffing/directFunding.ts';
import {
  HistoryBar,
  ScheduleNotes,
  type LiveProps,
} from '@/components/projections/staffing/TimelinePaint.tsx';
import {
  changeFunding,
  color,
  covers,
  coverageText,
  dateError,
  dayLabel,
  eligibleShares,
  isBalanced,
  parsePercent,
  pct,
  periodLabel,
  shareOf,
  sourceName,
  totalShare,
  type Dates,
  type SourceId,
} from '@/components/projections/staffing/staffing.ts';
import type { ProjectionAppointment } from '@/queries/projections.ts';

export function CompareChoices(props: LiveProps) {
  const { months, onEdit, onViewSource, plan, sourceBalances, window } = props;
  const { appointments, fundingSources: sources } = plan.content;
  const history = useFundingHistory(props);
  const people = appointments.map((item) => {
    const periods = staffingPeriods(item, sources, window);
    const issue = periods.find(
      (p) => !isBalanced(totalShare(eligibleShares(p, sources)))
    );
    const warnings = getAppointmentFundingShortfalls(
      months.filter((m) => m.appointmentId === item.id),
      sourceBalances
    );
    const flag = warnings[0];
    const warningPeriod =
      flag &&
      periods.find(
        (p) =>
          p.startDate.slice(0, 7) <= flag.month &&
          p.endDate.slice(0, 7) >= flag.month &&
          shareOf(p.shares, flag.fundingSourceId) > 0
      );
    const label = issue
      ? coverageText(totalShare(eligibleShares(issue, sources)))
      : flag
        ? flag.personnelDeficits.some((d) => d.missingBudget)
          ? 'Missing budget'
          : 'Budget shortfall'
        : periods.length
          ? 'Time assigned'
          : 'Outside forecast';
    return {
      flag,
      focus: issue ?? warningPeriod ?? periods[0],
      issue,
      item,
      label,
      periods,
    };
  });
  const [person, setPerson] = useState(
    () => people.find((p) => p.issue)?.item.id ?? people[0]?.item.id
  );
  const [date, setDate] = useState('');
  const [applied, setApplied] = useState<Dates | null>(null);
  function show(date: string) {
    setDate(date);
    setApplied(null);
  }
  const selected = people.find((p) => p.item.id === person) ?? people[0];
  if (!selected) {
    return null;
  }
  const { focus, item, periods } = selected;
  const period =
    periods.find((p) => p.startDate <= date && p.endDate >= date) ?? focus;
  const name = appointmentName(plan, item);
  const current = period ? eligibleShares(period, sources) : [];
  const total = totalShare(current);
  const next = people.find((p) => p.issue && p.item.id !== item.id);
  return (
    <div className="overflow-clip rounded-xl border border-main-border">
      <div className="grid @3xl:grid-cols-[minmax(12rem,24%)_minmax(0,1fr)]">
        <div className="border-b border-main-border bg-base-200 @3xl:border-r @3xl:border-b-0">
          <div className="px-4 pt-4 pb-2 text-xs font-bold uppercase tracking-wider text-base-content/75">
            Appointments
          </div>
          <div
            aria-label="Choose appointment"
            className="flex gap-1 overflow-x-auto p-2 @3xl:flex-col"
            role="group"
          >
            {people.map((p) => (
              <button
                aria-pressed={item.id === p.item.id}
                className={
                  'flex min-w-44 items-center justify-between gap-1 rounded-md border px-3 py-3 text-left @3xl:min-w-0 ' +
                  (item.id === p.item.id
                    ? 'border-primary/40 bg-base-100 shadow-sm'
                    : 'border-transparent hover:bg-primary/5')
                }
                key={p.item.id}
                onClick={() => {
                  setPerson(p.item.id);
                  show('');
                }}
                type="button"
              >
                <span className="min-w-0 wrap-anywhere">
                  <span className="block font-semibold">
                    {appointmentName(plan, p.item)}
                  </span>
                  <span
                    className={
                      'text-sm ' +
                      (p.issue || p.flag
                        ? 'text-amber-900'
                        : 'text-base-content/75')
                    }
                  >
                    {p.label}
                  </span>
                </span>
                {item.id === p.item.id && (
                  <ChevronRightIcon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                )}
              </button>
            ))}
          </div>
        </div>
        <section
          aria-label={name + ' options'}
          className="min-w-0 space-y-3 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <div>
              <h3 className="inline font-semibold text-lg">{name}</h3>
              <p className="ml-2 inline text-sm text-base-content/80">
                {item.title} · {pct(item.fte)} of full time
              </p>
            </div>
            <button
              className="btn btn-ghost btn-sm text-primary"
              id={'edit-appointment-' + item.id}
              onClick={() => onEdit(item.id)}
              type="button"
            >
              Edit appointment
            </button>
          </div>
          {period ? (
            <>
              <div
                aria-label="Funding periods"
                className="flex flex-wrap gap-2"
                role="group"
              >
                {periods.map((p) => (
                  <button
                    aria-pressed={p === period}
                    className={
                      'btn btn-sm h-auto py-2 ' +
                      (p === period
                        ? 'bg-primary/10 border-primary text-primary'
                        : '')
                    }
                    key={p.startDate}
                    onClick={() => show(p.startDate)}
                    type="button"
                  >
                    <CalendarDaysIcon
                      aria-hidden="true"
                      className="size-4 shrink-0"
                    />
                    {periodLabel(p)}
                  </button>
                ))}
              </div>
              {applied ? (
                <section className="space-y-3 rounded-lg border border-primary/20 bg-primary/5 p-4">
                  <h4 className="flex items-center gap-2 text-lg font-semibold">
                    <CheckCircleIcon
                      aria-hidden="true"
                      className="size-6 text-primary"
                    />
                    Updated in draft · {periodLabel(applied)}
                  </h4>
                  <SplitBar shares={current} sources={sources} />
                  <ShareList shares={current} sources={sources} />
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="mr-auto">{coverageText(total)}</strong>
                    <button
                      className="btn btn-sm"
                      onClick={() => setApplied(null)}
                      type="button"
                    >
                      {isBalanced(total)
                        ? 'Change this split'
                        : total < 1
                          ? 'Cover the rest'
                          : 'Resolve overlap'}
                    </button>
                    {selected.issue && selected.issue !== period ? (
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => show(selected.issue!.startDate)}
                        type="button"
                      >
                        Next date to review
                      </button>
                    ) : (
                      next &&
                      isBalanced(total) && (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setPerson(next.item.id);
                            show('');
                          }}
                          type="button"
                        >
                          Review {appointmentName(plan, next.item)}
                        </button>
                      )
                    )}
                  </div>
                </section>
              ) : (
                <Options
                  item={item}
                  key={JSON.stringify([item.id, period])}
                  onChoose={(change, message) => {
                    if (
                      history.apply(
                        item,
                        [change],
                        name + ' · ' + periodLabel(change) + ' · ' + message
                      )
                    ) {
                      setDate(change.startDate);
                      setApplied(change);
                    }
                  }}
                  period={period}
                  props={props}
                />
              )}
            </>
          ) : (
            <p>
              Check appointment dates to include this position in the forecast.
            </p>
          )}
          <ScheduleNotes
            item={item}
            months={months}
            onViewSource={onViewSource}
            periods={periods}
            sourceBalances={sourceBalances}
            sources={sources}
          />
        </section>
      </div>
      <HistoryBar history={history} onReset={() => setApplied(null)} />
    </div>
  );
}

function Options({
  item,
  onChoose,
  period,
  props,
}: {
  item: ProjectionAppointment;
  onChoose: (change: FundingPeriod, message: string) => void;
  period: FundingPeriod;
  props: LiveProps;
}) {
  const { plan, sourceBalances } = props;
  const sources = plan.content.fundingSources;
  const active = eligibleShares(period, sources);
  const total = totalShare(active);
  const gap = total < 1 && !isBalanced(total) ? 1 - total : 0;
  const excess = total > 1 && !isBalanced(total) ? total - 1 : 0;
  const [transfer, setTransfer] = useState(false);
  const resolving = excess > 0 && !transfer;
  const [from, setFrom] = useState(gap ? -1 : 0);
  const [dates, setDates] = useState<Dates>({
    endDate: period.endDate,
    startDate: period.startDate,
  });
  const [editingDates, editDates] = useState(false);
  const [amount, setAmount] = useState<'all' | 'half' | 'custom'>('all');
  const [custom, setCustom] = useState('');
  const available = from < 0 ? gap : active[from].percent;
  const move =
    amount === 'all'
      ? available
      : amount === 'half'
        ? available / 2
        : parsePercent(custom);
  const invalid =
    dateError(dates, period) ??
    (resolving
      ? null
      : !Number.isFinite(move) || move <= 0 || move > available
        ? 'Enter more than 0% and at most ' +
          pct(available) +
          ' of the appointment.'
        : null);
  const remaining = (delta: number, index = from) =>
    active.flatMap((s, i) =>
      i !== index
        ? [s]
        : s.percent === delta
          ? []
          : [{ ...s, percent: s.percent - delta }]
    );
  const options = [...sources.map((s) => s.id), null].filter(
    (id) => id !== active[from]?.fundingSourceId
  );
  const sourceText =
    from < 0 ? 'open time' : sourceName(sources, active[from].fundingSourceId);
  const card = (id: SourceId, index?: number) => {
    const source = sources.find((s) => s.id === id);
    const label = sourceName(sources, id);
    const unavailable = source && !covers(source, dates);
    const reduction =
      index === undefined ? 0 : Math.min(active[index].percent, excess);
    const change = {
      ...dates,
      shares:
        index === undefined
          ? addTo(remaining(move), id, move)
          : remaining(reduction, index),
    };
    const result = unavailable
      ? null
      : changeFunding(item.id, [change])(createProjectionSession(plan));
    const balance =
      source && result?.ok
        ? buildSourceFundingBalance(
            source,
            computePiProjection(result.session.draft).rows
          )
        : null;
    const warning = balance ? assessment(balance) : null;
    const end = balance ? [...balance.months].at(-1) : null;
    const before =
      source && end
        ? sourceBalances.get(source.id)?.months.get(end[0])?.remaining
        : undefined;
    return (
      <button
        className="group grid min-w-0 items-center gap-x-4 gap-y-1 rounded-lg border border-main-border bg-base-100 px-3 py-2 text-left enabled:hover:border-primary enabled:hover:bg-primary/5 enabled:focus-visible:outline-2 enabled:focus-visible:outline-primary disabled:bg-base-200 @4xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
        disabled={unavailable || !result?.ok}
        key={index ?? id ?? 'outside'}
        onClick={() =>
          onChoose(
            change,
            pct(shareOf(change.shares, id)) + ' assigned to ' + label
          )
        }
        type="button"
      >
        <span className="flex w-full items-center gap-2 font-semibold wrap-anywhere">
          <span
            className="size-3 shrink-0 rounded-sm"
            style={{ backgroundColor: color(sources, id) }}
          />
          <span>
            {label}
            {!unavailable && (
              <span className="block text-sm font-normal tabular-nums">
                {pct(shareOf(active, id))} → {pct(shareOf(change.shares, id))}{' '}
                of appointment
              </span>
            )}
          </span>
        </span>
        {result && !result.ok ? (
          <span className="text-sm @4xl:col-span-3">{result.error}</span>
        ) : unavailable ? (
          <span className="text-sm @4xl:col-span-3">
            Unavailable for these dates.{' '}
            {source.startDate && source.startDate > dates.startDate
              ? 'Starts ' + dayLabel(source.startDate)
              : 'Ends ' + dayLabel(source.endDate!)}
            .
          </span>
        ) : (
          <>
            {source ? (
              <>
                <span className="text-sm">
                  {end && before !== undefined ? (
                    <>
                      {fundingMonthLabel(end[0])} balance
                      <br />
                      <span className="text-base tabular-nums">
                        {money(before)} →{' '}
                        <strong>{money(end[1].remaining)}</strong>
                      </span>
                    </>
                  ) : (
                    'No projected balance'
                  )}
                </span>
                <span className="text-sm font-semibold text-amber-900">
                  {warning}
                </span>
              </>
            ) : (
              <span className="text-sm @4xl:col-span-2">
                Counts toward 100%. Another budget pays, so this plan spends $0.
              </span>
            )}
            <span className="flex items-center gap-1 text-sm font-semibold text-primary">
              {resolving
                ? 'Reduce by ' + pct(reduction)
                : 'Assign ' + pct(move) + ' here'}{' '}
              <ArrowRightIcon aria-hidden="true" className="size-4" />
            </span>
          </>
        )}
      </button>
    );
  };
  return (
    <>
      {editingDates && (
        <DateFields dates={dates} limit={period} onChange={setDates} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {resolving ? (
          <h4 className="text-xl font-semibold">
            Which share should be smaller?
          </h4>
        ) : (
          <>
            <span className="text-sm font-medium">Change</span>
            {gap > 0 && (
              <button
                aria-pressed={from === -1}
                className={'btn btn-sm ' + (from === -1 ? 'btn-primary' : '')}
                onClick={() => {
                  setFrom(-1);
                  setAmount('all');
                }}
                type="button"
              >
                {pct(gap)} open
              </button>
            )}
            {active.map((s, i) => (
              <button
                aria-pressed={from === i}
                className={'btn btn-sm ' + (from === i ? 'btn-primary' : '')}
                key={i}
                onClick={() => {
                  setFrom(i);
                  setAmount('all');
                }}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className="size-3 rounded-sm ring-1 ring-white/80"
                  style={{ backgroundColor: color(sources, s.fundingSourceId) }}
                />
                {pct(s.percent)} {sourceName(sources, s.fundingSourceId)}
              </button>
            ))}
          </>
        )}
        <button
          aria-expanded={editingDates}
          className="btn btn-link btn-sm ml-auto px-0"
          onClick={() => editDates(!editingDates)}
          type="button"
        >
          {editingDates ? 'Hide dates' : 'Adjust dates'}
        </button>
      </div>
      {resolving && <ShareList shares={active} sources={sources} />}
      <SplitBar shares={active} sources={sources} />
      {period.shares.length > active.length && (
        <p className="text-sm text-amber-950">
          Expired or inactive shares don’t count. Choosing a new split removes
          them for the dates you edit.
        </p>
      )}
      {excess > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-warning/10 px-3 py-1.5 text-sm">
          <span>
            {pct(total)} assigned.{' '}
            {resolving
              ? 'Reduce funding by ' +
                pct(excess) +
                ' to stop counting time twice.'
              : 'Moving time keeps the overlap.'}
          </span>
          <button
            className="btn btn-link btn-sm"
            onClick={() => setTransfer(!transfer)}
            type="button"
          >
            {resolving ? 'Move time instead' : 'Resolve overlap'}
          </button>
        </div>
      )}
      {!resolving && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xl font-semibold">
            {from < 0
              ? 'Who could cover the remaining ' + pct(available) + '?'
              : 'Where should the ' +
                pct(available) +
                ' from ' +
                sourceText +
                ' go?'}
          </h4>
          <div className="flex flex-wrap items-center gap-1">
            {(['all', 'half', 'custom'] as const).map((v) => (
              <button
                aria-pressed={amount === v}
                className={
                  'btn btn-sm ' +
                  (amount === v ? 'border-primary text-primary' : 'btn-ghost')
                }
                key={v}
                onClick={() => setAmount(v)}
                type="button"
              >
                {v === 'all'
                  ? 'All ' + pct(available)
                  : v === 'half'
                    ? 'Half (' + pct(available / 2) + ')'
                    : 'Custom'}
              </button>
            ))}
            {amount === 'custom' && (
              <label className="flex items-center gap-1 text-sm">
                <input
                  aria-label="Amount to assign (%)"
                  className="input input-sm w-20"
                  inputMode="decimal"
                  onChange={(e) => setCustom(e.target.value)}
                  value={custom}
                />
                % of appointment
              </label>
            )}
          </div>
        </div>
      )}
      {invalid ? (
        <p className="text-sm text-error" role="alert">
          {invalid}
        </p>
      ) : (
        <>
          <p className="text-sm text-base-content/80">
            {resolving ? 'Choose a share to reduce' : 'Assign ' + pct(move)} for{' '}
            {periodLabel(dates)}. Balances show the forecast before and after
            each option.
          </p>
          <div className="grid gap-1.5">
            {resolving
              ? active.map((s, i) => card(s.fundingSourceId, i))
              : options.map((id) => card(id))}
          </div>
          {!resolving && from >= 0 && (
            <button
              className="btn btn-ghost btn-sm"
              onClick={() =>
                onChoose(
                  { ...dates, shares: remaining(move) },
                  'Removed ' + pct(move) + ' from ' + sourceText
                )
              }
              type="button"
            >
              Remove {pct(move)} from {sourceText}
            </button>
          )}
        </>
      )}
    </>
  );
}
