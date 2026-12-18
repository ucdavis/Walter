import { useState } from 'react';
import {
  ArrowRightIcon,
  ArrowsRightLeftIcon,
} from '@heroicons/react/24/outline';
import { DateFields } from '@/components/projections/staffing/ChangeDialog.tsx';
import { useFundingHistory } from '@/components/projections/staffing/directFunding.ts';
import {
  HistoryBar,
  type LiveProps,
} from '@/components/projections/staffing/TimelinePaint.tsx';
import {
  BalanceLabel,
  BalanceTrend,
  FundLabel,
  FundWarning,
  Person,
  TeamNote,
  Impact,
  balanceEnd,
} from '@/components/projections/staffing/TeamTools.tsx';
import {
  allFunds,
  fundName,
  previewTeam,
  pieces,
  scenarioFor,
  team,
  type Fund,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  color,
  dateError,
  dayLabel,
  pct,
  periodLabel,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';
import {
  fundingMonthLabel,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';

function FundSelect({
  fund,
  label,
  onChange,
  sources,
}: {
  fund: Fund;
  label: string;
  onChange: (f: Fund) => void;
  sources: Sources;
}) {
  const options = allFunds(sources);
  return (
    <select
      aria-label={label}
      className="select w-auto min-w-0 max-w-full pr-9 font-semibold"
      onChange={(e) =>
        onChange(options.find((id) => String(id) === e.target.value)!)
      }
      value={String(fund)}
    >
      {options.map((id) => (
        <option key={String(id)} value={String(id)}>
          {fundName(sources, id)}
        </option>
      ))}
    </select>
  );
}

export function TeamScenario(props: LiveProps) {
  const { plan, sourceBalances, window } = props;
  const sources = plan.content.fundingSources;
  const members = team(plan, window);
  const history = useFundingHistory(props);
  const [from, setFrom] = useState<Fund>(() => {
    const current = members.flatMap((m) =>
      m.periods.flatMap((p) => pieces(p, sources))
    );
    return current.some((p) => p.fund === 'open')
      ? 'open'
      : (current[0]?.fund ?? (current.length ? null : 'open'));
  });
  const [to, setTo] = useState<Fund>(
    () =>
      sources.find((s) => s.id !== from)?.id ?? (from === null ? 'open' : null)
  );
  const [range, setRange] = useState(window);
  const [datesOpen, setDatesOpen] = useState(false);
  const [portion, setPortion] = useState(100);
  const [excluded, exclude] = useState<number[]>([]);
  const [showPreview, show] = useState(true);
  const [focus, setFocus] = useState<number>();
  const datesError = dateError(range, window);
  const invalid =
    datesError ?? (from === to ? 'Choose two different sources.' : null);
  const rows = members.map((member) => ({
    member,
    ...scenarioFor(member, sources, range, from, to, portion / 100),
  }));
  const edits = invalid
    ? []
    : rows
        .filter((r) => r.changes.length && !excluded.includes(r.member.item.id))
        .map((r) => ({ appointment: r.member.item, changes: r.changes }));
  const trial = showPreview ? previewTeam(plan, edits) : null;
  const balances = trial?.balances ?? sourceBalances;
  const visible = trial?.draft
    ? {
        ...props,
        months: trial.months,
        plan: trial.draft,
        sourceBalances: balances,
      }
    : props;
  const previewMembers = trial?.draft ? team(trial.draft, window) : members;
  const months = fundingMonths({
    endMonth: window.endDate.slice(0, 7),
    startMonth: window.startDate.slice(0, 7),
  });
  const chart =
    sources.find((s) => s.id === focus) ??
    sources.find((s) => s.id === to) ??
    sources.find((s) => s.id === from) ??
    sources[0];
  const target = sources.find((s) => s.id === to);
  const limit = rows.some((r) => r.limited);
  const included = edits.length;
  const label = included === 1 ? '1 appointment' : included + ' appointments';
  function change(a: Fund, b: Fund) {
    setFrom(a);
    setTo(b);
    show(true);
    setFocus(undefined);
  }
  const diff = chart
    ? (balanceEnd(balances.get(chart.id))?.[1].remaining ?? 0) -
      (balanceEnd(sourceBalances.get(chart.id))?.[1].remaining ?? 0)
    : 0;
  return (
    <section
      aria-label="Team funding scenario"
      className="overflow-clip rounded-xl border border-main-border"
    >
      <div className="space-y-3 border-b border-main-border bg-primary/[.04] p-3 sm:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">Move</span>
          <FundSelect
            fund={from}
            label="Move from"
            onChange={(f) => change(f, f === to ? from : to)}
            sources={sources}
          />
          <button
            aria-label="Swap funding sources"
            className="btn btn-sm btn-ghost btn-square"
            onClick={() => change(to, from)}
            type="button"
          >
            <ArrowsRightLeftIcon aria-hidden="true" className="size-4" />
          </button>
          <span>to</span>
          <FundSelect
            fund={to}
            label="Move to"
            onChange={(f) => change(f === from ? to : from, f)}
            sources={sources}
          />
          <button
            aria-expanded={datesOpen}
            className="btn btn-sm btn-ghost underline underline-offset-2"
            onClick={() => setDatesOpen(!datesOpen)}
            type="button"
          >
            {datesError ? 'Edit dates' : periodLabel(range)}
          </button>
          <div
            aria-label="Compare scenario"
            className="ml-auto flex rounded-md border border-main-border bg-base-100 p-0.5"
            role="group"
          >
            {['Current draft', 'What if'].map((name, i) => (
              <button
                aria-pressed={showPreview === !!i}
                className={
                  'btn btn-sm ' +
                  (showPreview === !!i ? 'btn-primary' : 'btn-ghost')
                }
                key={name}
                onClick={() => show(!!i)}
                type="button"
              >
                {name}
              </button>
            ))}
          </div>
        </div>
        {datesOpen && (
          <DateFields
            dates={range}
            limit={window}
            onChange={(d) => {
              setRange(d);
              show(true);
            }}
          />
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <input
            aria-label="Portion of each share to move"
            className="w-44 accent-primary"
            max="100"
            min="1"
            onChange={(e) => {
              setPortion(Number(e.target.value));
              show(true);
            }}
            type="range"
            value={portion}
          />
          <span>
            <strong>{portion}%</strong> of each{' '}
            {from === 'open'
              ? 'open share'
              : 'share from ' + fundName(sources, from)}
          </span>
          {to === null && (
            <span>
              Outside time counts toward 100% at no cost to this plan.
            </span>
          )}
          {to === 'open' && (
            <span>
              Open time has no payer. Its costs drop out of the projection.
            </span>
          )}
          {limit && target && (
            <span className="font-medium text-amber-950">
              Only the days covered by {target.name} can move
              {target.startDate ? ' from ' + dayLabel(target.startDate) : ''}
              {target.endDate ? ' through ' + dayLabel(target.endDate) : ''}.
            </span>
          )}
        </div>
        {(invalid || trial?.error) && (
          <p className="text-error" role="alert">
            {invalid ?? trial?.error}
          </p>
        )}
      </div>
      <div className="grid @3xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 border-main-border @3xl:border-r">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:px-4">
            <h3 className="font-semibold">
              Team{' '}
              <span className="text-sm font-normal text-base-content/70">
                {included} of {members.length} selected
              </span>
            </h3>
            <button
              className="btn btn-sm btn-ghost text-primary"
              onClick={() => {
                exclude(included ? rows.map((r) => r.member.item.id) : []);
                show(true);
              }}
              type="button"
            >
              {included ? 'Select none' : 'Select all'}
            </button>
          </div>
          {rows.map(({ limited, member, moves }, index) => {
            const enabled = !!moves.length && !invalid;
            const selected = enabled && !excluded.includes(member.item.id);
            return (
              <div
                className={
                  'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 border-t border-main-border px-4 py-2 text-sm @xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.4fr)] ' +
                  (selected && showPreview ? 'bg-primary/[.025]' : '')
                }
                key={member.item.id}
              >
                <input
                  aria-label={'Include ' + member.name}
                  checked={selected}
                  className="checkbox checkbox-primary checkbox-sm"
                  disabled={!enabled}
                  onChange={() => {
                    exclude(
                      selected
                        ? [...excluded, member.item.id]
                        : excluded.filter((id) => id !== member.item.id)
                    );
                    show(true);
                  }}
                  type="checkbox"
                />
                <div>
                  <Person member={member} props={props} />
                  <TeamNote member={previewMembers[index]} props={visible} />
                </div>
                <div className="col-start-2 @xl:col-start-3">
                  {enabled ? (
                    moves.map(({ amount, dates }) => (
                      <div
                        className={selected ? '' : 'text-base-content/75'}
                        key={dates.startDate}
                      >
                        <div className="flex items-center gap-2">
                          <strong>{pct(amount)}</strong>
                          {selected && showPreview && (
                            <ArrowRightIcon
                              aria-hidden="true"
                              className="size-3.5"
                            />
                          )}
                          <FundLabel
                            fund={selected && showPreview ? to : from}
                            sources={sources}
                          />
                        </div>
                        <p className="text-xs">
                          {periodLabel(dates)}
                          {limited ? ' · Partial dates' : ''}
                        </p>
                      </div>
                    ))
                  ) : (
                    <span className="text-base-content/75">
                      {limited ? 'Outside source dates' : 'No matching share'}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="min-w-0 space-y-3 border-t border-main-border bg-base-200/50 p-4 @3xl:border-t-0">
          {chart ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="font-semibold">
                  <FundLabel fund={chart.id} sources={sources} />
                </h3>
                <span className="text-sm">
                  {!showPreview
                    ? 'Current draft'
                    : Math.abs(diff) < 0.005
                      ? 'No balance change'
                      : money(Math.abs(diff)) +
                        (diff < 0 ? ' less left' : ' more left')}
                </span>
              </div>
              <BalanceTrend
                after={balances}
                before={sourceBalances}
                id={chart.id}
                label={chart.name}
                large
                months={months}
                stroke={color(sources, chart.id)}
              />
              <div className="flex justify-between gap-2 text-xs text-base-content/75">
                <span>{fundingMonthLabel(months[0])}</span>
                {trial?.draft && <span>Dashed line = current draft</span>}
                <span>{fundingMonthLabel(months.at(-1)!)}</span>
              </div>
              {trial?.draft && (
                <Impact
                  after={visible}
                  before={props}
                  edits={edits.map((e) => e.appointment.id)}
                  showBalances={false}
                />
              )}
              <h4 className="text-sm font-medium">
                Balances at the end of the forecast
              </h4>
              <div className="space-y-1">
                {sources.map((s) => (
                  <button
                    aria-pressed={s.id === chart.id}
                    className={
                      'flex w-full flex-wrap items-center justify-between gap-1 rounded-md border p-2 text-left text-sm ' +
                      (s.id === chart.id
                        ? 'border-primary bg-base-100'
                        : 'border-transparent hover:bg-base-200')
                    }
                    key={s.id}
                    onClick={() => setFocus(s.id)}
                    type="button"
                  >
                    <span>
                      <FundLabel fund={s.id} sources={sources} />
                      <FundWarning balance={balances.get(s.id)} />
                    </span>
                    <BalanceLabel
                      after={balances.get(s.id)}
                      before={sourceBalances.get(s.id)}
                    />
                  </button>
                ))}
              </div>
            </>
          ) : (
            <p>Add a funding source to see its projected balance.</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-main-border px-4 py-3">
        <span className="text-sm" role="status">
          {!showPreview
            ? 'Showing the current draft. Choose What if to preview another change.'
            : included
              ? 'Preview only. Earlier dates and unrelated funding stay in place.'
              : 'No shares selected. Check dates or choose another source.'}
        </span>
        <button
          className="btn btn-primary"
          disabled={!trial?.draft}
          onClick={() => {
            if (
              history.applyAll(
                edits,
                label +
                  ' updated · ' +
                  fundName(sources, from) +
                  ' → ' +
                  fundName(sources, to)
              )
            ) {
              show(false);
            }
          }}
          type="button"
        >
          Apply to {label}
        </button>
      </div>
      <HistoryBar history={history} onReset={() => show(false)} />
    </section>
  );
}
