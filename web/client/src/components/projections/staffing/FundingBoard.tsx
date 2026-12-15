import { useState } from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ArrowsPointingOutIcon,
} from '@heroicons/react/24/outline';
import { allocationPercentText } from '@/lib/projectionAllocations.ts';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import {
  HistoryBar,
  type LiveProps,
} from '@/components/projections/staffing/TimelinePaint.tsx';
import { useFundingHistory } from '@/components/projections/staffing/directFunding.ts';
import {
  BalanceLabel,
  FundWarning,
  Person,
  TeamNote,
  fundColor,
} from '@/components/projections/staffing/TeamTools.tsx';
import {
  allFunds,
  fundName,
  pieces,
  previewTeam,
  team,
  teamDates,
  transfer,
  type Fund,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  covers,
  dateError,
  dayLabel,
  eligibleShares,
  parsePercent,
  pct,
  periodLabel,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';

export function FundingBoard(props: LiveProps) {
  const { plan, sourceBalances, window } = props;
  const sources = plan.content.fundingSources;
  const funds = allFunds(sources);
  const members = team(plan, window);
  const history = useFundingHistory(props);
  const { busiest, dates } = teamDates(members, sources, window);
  const [date, setDate] = useState(busiest);
  const [key, select] = useState<string>();
  const [end, until] = useState('');
  const [value, setValue] = useState('');
  const [hover, highlight] = useState<Fund>();
  const active = members.map((member) => ({
    member,
    period: member.periods.find(
      (p) => p.startDate <= date && p.endDate >= date
    ),
  }));
  const cards = active.flatMap(({ member, period }) =>
    !period
      ? []
      : pieces(period, sources).map((p, index) => ({
          ...p,
          index,
          key: member.item.id + '-' + index,
          member,
          period,
        }))
  );
  const selected = cards.find((c) => c.key === key);
  const move = parsePercent(value, selected?.amount);
  const range = { endDate: end, startDate: date };
  const error = selected
    ? (dateError(range, { ...selected.period, startDate: date }) ??
      (!Number.isFinite(move) || move <= 0 || move > selected.amount
        ? 'Enter a share above 0% and up to ' + pct(selected.amount) + '.'
        : null))
    : null;
  const prev = dates.filter((d) => d < date).at(-1);
  const next = dates.find((d) => d > date);
  function reset() {
    select(undefined);
    highlight(undefined);
  }
  function jump(d: string) {
    if (d >= window.startDate && d <= window.endDate) {
      setDate(d);
      reset();
    }
  }
  function pick(c: (typeof cards)[number]) {
    select(c.key);
    setValue(allocationPercentText(c.amount));
    until(c.period.endDate);
  }
  const excess = selected
    ? totalShare(eligibleShares(selected.period, sources)) - 1
    : 0;
  const gaps = cards.filter((c) => c.fund === 'open').length;
  return (
    <section aria-label="Funding board" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md bg-base-200 px-3 py-2 text-sm">
        <div className="flex flex-wrap items-center gap-1">
          <label className="flex flex-wrap items-center gap-2 font-semibold">
            Starting
            <input
              aria-label="Starting"
              className="input input-sm w-36"
              max={window.endDate}
              min={window.startDate}
              onChange={(e) => jump(e.target.value)}
              type="date"
              value={date}
            />
          </label>
          <button
            aria-label="Previous funding change"
            className="btn btn-sm btn-square"
            disabled={!prev}
            onClick={() => prev && jump(prev)}
            type="button"
          >
            <ChevronLeftIcon aria-hidden="true" className="size-4" />
          </button>
          <button
            aria-label="Next funding change"
            className="btn btn-sm btn-square"
            disabled={!next}
            onClick={() => next && jump(next)}
            type="button"
          >
            <ChevronRightIcon aria-hidden="true" className="size-4" />
          </button>
        </div>
        {next && (
          <button
            className="text-primary underline underline-offset-2"
            onClick={() => jump(next)}
            type="button"
          >
            Next change · {dayLabel(next)}
          </button>
        )}
        <span className="ml-auto">
          {active.filter((r) => r.period).length} active · {gaps} with open time
          · Balances in {fundingMonthLabel(window.endDate.slice(0, 7))}
        </span>
      </div>
      <div
        aria-label="Move a share"
        className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-main-border bg-base-100 px-3 py-2 text-sm"
        role="group"
      >
        {selected ? (
          <>
            <strong>{selected.member.name}</strong>
            <span>
              Move from <strong>{fundName(sources, selected.fund)}</strong>
            </span>
            <label className="inline-flex items-center gap-1">
              <input
                aria-label="Share to move (%)"
                className="input input-sm w-20"
                inputMode="decimal"
                onChange={(e) => setValue(e.target.value)}
                value={value}
              />
              %
            </label>
            <button
              className="btn btn-sm"
              onClick={() =>
                setValue(allocationPercentText(selected.amount / 2))
              }
              type="button"
            >
              Half ({pct(selected.amount / 2)})
            </button>
            <button
              className="btn btn-sm"
              onClick={() => setValue(allocationPercentText(selected.amount))}
              type="button"
            >
              All {pct(selected.amount)}
            </button>
            {excess > 1e-9 && (
              <button
                className="btn btn-sm"
                onClick={() =>
                  setValue(
                    allocationPercentText(Math.min(excess, selected.amount))
                  )
                }
                type="button"
              >
                Overlapping {pct(Math.min(excess, selected.amount))}
              </button>
            )}
            <label className="flex items-center gap-2">
              Through{' '}
              <input
                aria-label="Through"
                className="input input-sm w-auto"
                max={selected.period.endDate}
                min={date}
                onChange={(e) => until(e.target.value)}
                type="date"
                value={end}
              />
            </label>
            <button
              className="btn btn-sm btn-ghost ml-auto"
              onClick={reset}
              type="button"
            >
              Cancel
            </button>
            {error && (
              <span className="basis-full text-error" role="alert">
                {error}
              </span>
            )}
            {selected.period.shares.length !==
              eligibleShares(selected.period, sources).length && (
              <p className="basis-full">
                Moving a share replaces inactive entries for these dates.
              </p>
            )}
          </>
        ) : (
          <>
            <ArrowsPointingOutIcon
              aria-hidden="true"
              className="size-5 text-primary"
            />
            <span>
              <strong>Need to split a share?</strong> Select the card first to
              move half or type an exact percentage.
            </span>
            <span className="ml-auto text-base-content/75">
              Moves stop at that person’s next change.
            </span>
          </>
        )}
      </div>
      <div
        className="grid items-start gap-2"
        style={{
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(10rem, 100%),1fr))',
        }}
      >
        {funds.map((fund) => {
          const source = sources.find((s) => s.id === fund);
          const column = cards.filter((c) => c.fund === fund);
          const unavailable =
            source && selected && !error && !covers(source, range);
          const valid =
            selected && !error && !unavailable && selected.fund !== fund;
          const changes = valid
            ? [
                {
                  ...range,
                  shares: transfer(
                    pieces(selected.period, sources),
                    selected.index,
                    move,
                    fund
                  ),
                },
              ]
            : [];
          const forecast =
            valid && source
              ? previewTeam(plan, [
                  { appointment: selected.member.item, changes },
                ])
              : null;
          const before = source && sourceBalances.get(source.id);
          const after = source && forecast?.balances?.get(source.id);
          const name = fundName(sources, fund);
          function drop() {
            if (!selected || !valid || !changes.length) {
              return;
            }
            const message =
              selected.member.name +
              ' · ' +
              pct(move) +
              ' from ' +
              fundName(sources, selected.fund) +
              ' → ' +
              name +
              ' · ' +
              periodLabel(range);
            if (history.apply(selected.member.item, changes, message)) {
              reset();
            }
          }
          return (
            <section
              aria-label={name + ' column'}
              className={
                'min-w-0 rounded-lg border border-t-4 border-main-border p-2 ' +
                (valid && hover === fund
                  ? 'bg-primary/10 ring-2 ring-primary'
                  : 'bg-base-200')
              }
              key={String(fund)}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  highlight(undefined);
                }
              }}
              onDragOver={(e) => {
                if (
                  valid &&
                  e.dataTransfer.types.includes(
                    'application/x-walter-staff-share'
                  )
                ) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  highlight(fund);
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (
                  selected &&
                  e.dataTransfer.getData('application/x-walter-staff-share') ===
                    selected.key
                ) {
                  drop();
                }
              }}
              style={{ borderTopColor: fundColor(sources, fund) }}
            >
              <div className="min-h-20 p-1">
                <h3 className="font-semibold wrap-anywhere">{name}</h3>
                {source ? (
                  <div className="text-sm">
                    <BalanceLabel after={after} before={before} />
                    <FundWarning balance={after ?? before} />
                    {source.endDate && source.endDate < window.endDate && (
                      <div className="text-xs">
                        Ends {dayLabel(source.endDate)}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm">
                    {fund === 'open'
                      ? 'No payer yet. These costs are left out.'
                      : 'Covered by another budget at no cost here.'}
                  </p>
                )}
              </div>
              {selected && (
                <div className="mb-2 flex min-h-10 items-center justify-center text-center text-sm">
                  {valid ? (
                    <button
                      aria-label={
                        (fund === 'open' ? 'Unassign ' : 'Move ') +
                        pct(move) +
                        (fund === 'open' ? ' to ' : ' here · ') +
                        name
                      }
                      className="btn btn-sm btn-primary h-auto min-h-9 w-full py-1"
                      onClick={drop}
                      type="button"
                    >
                      {fund === 'open' ? 'Unassign ' : 'Move '}
                      {pct(move)} {fund !== 'open' && 'here'}
                    </button>
                  ) : selected.fund === fund ? (
                    <strong>Moving from here</strong>
                  ) : unavailable && source ? (
                    <span>
                      Unavailable
                      {source.startDate && source.startDate > date
                        ? ' until ' + dayLabel(source.startDate)
                        : ' for these dates'}
                    </span>
                  ) : null}
                </div>
              )}
              <div className="space-y-2">
                {column.map((c) => (
                  <button
                    aria-pressed={selected === c}
                    className={
                      'group block w-full cursor-grab rounded-lg border bg-base-100 p-2 text-left shadow-sm hover:border-primary active:cursor-grabbing ' +
                      (selected === c
                        ? 'border-primary ring-2 ring-primary'
                        : 'border-main-border')
                    }
                    draggable
                    key={c.key}
                    onClick={() => (selected === c ? reset() : pick(c))}
                    onDragEnd={() => highlight(undefined)}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData(
                        'application/x-walter-staff-share',
                        c.key
                      );
                      if (selected !== c) {
                        pick(c);
                      }
                    }}
                    type="button"
                  >
                    <span className="block text-sm font-semibold wrap-anywhere">
                      {c.member.name}
                    </span>
                    <span className="flex items-center gap-2">
                      <strong>{pct(c.amount)}</strong>
                      <span className="flex h-1.5 min-w-4 flex-1 overflow-hidden rounded-full bg-base-300">
                        <span
                          style={{
                            backgroundColor: fundColor(sources, fund),
                            width: pct(c.amount),
                          }}
                        />
                      </span>
                    </span>
                    <span className="block text-xs text-base-content/80">
                      Through {dayLabel(c.period.endDate)}
                    </span>
                    {totalShare(eligibleShares(c.period, sources)) >
                      1 + 1e-9 && (
                      <span className="text-xs font-semibold text-amber-950">
                        Overlapping time
                      </span>
                    )}
                    <span className="sr-only"> · {name}</span>
                  </button>
                ))}
                {!column.length && (
                  <div className="rounded-lg border border-dashed border-base-content/25 p-3 text-center text-xs text-base-content/75">
                    {valid ? 'Drop here' : 'No shares'}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <HistoryBar history={history} onReset={reset} />
      <div className="grid gap-2 @md:grid-cols-2 @3xl:grid-cols-3">
        {active.map(({ member, period }) => (
          <div
            className="min-w-0 border-t border-main-border py-2 text-sm"
            key={member.item.id}
          >
            <Person member={member} props={props} />
            <span className="ml-1 text-xs">
              {pct(member.item.fte)} of full time
            </span>
            {!period &&
              (member.periods.length ? (
                <button
                  className="block text-left text-primary underline"
                  onClick={() => jump(member.periods[0].startDate)}
                  type="button"
                >
                  Inactive · Go to {dayLabel(member.periods[0].startDate)}
                </button>
              ) : (
                <p>Outside the forecast</p>
              ))}
            <TeamNote member={member} props={props} />
          </div>
        ))}
      </div>
    </section>
  );
}
