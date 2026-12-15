import { useState, type ReactNode, useRef, useEffect } from 'react';
import { ArrowsRightLeftIcon } from '@heroicons/react/24/outline';
import {
  allocationPercentText,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import { DateFields } from '@/components/projections/staffing/ChangeDialog.tsx';
import {
  FundLabel,
  fundColor,
} from '@/components/projections/staffing/TeamTools.tsx';
import {
  allFunds,
  asShares,
  fundName,
  pieces,
  transfer,
  type Fund,
  type Piece,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  covers,
  dayLabel,
  isBalanced,
  parsePercent,
  pct,
  periodLabel,
  totalShare,
  type Dates,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

export interface BlockEdit {
  cut?: string;
  dates: Dates;
  id: number;
  period: FundingPeriod;
  split: Piece[];
}

function Divider({
  amount,
  labels,
  offset,
  onChange,
  pair,
  total,
}: {
  amount: number;
  labels: string;
  offset: number;
  onChange: (value: number) => void;
  pair: number;
  total: number;
}) {
  const min = Math.max(pair - 1, 0);
  const max = Math.min(pair, 1);
  function move(value: number) {
    onChange(Math.max(min, Math.min(max, value)));
  }
  return (
    <div
      aria-label={labels}
      aria-valuemax={100 * max}
      aria-valuemin={100 * min}
      aria-valuenow={amount * 100}
      aria-valuetext={pct(amount)}
      className="absolute inset-y-1 z-10 flex w-7 -translate-x-1/2 touch-none cursor-ew-resize items-center justify-center rounded-md border border-primary/50 bg-base-100 text-primary shadow hover:bg-primary hover:text-primary-content focus-visible:outline-2 focus-visible:outline-primary"
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.05 : 0.01;
        if (e.key === 'Home') {
          move(min);
        } else if (e.key === 'End') {
          move(max);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          move(amount - step);
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          move(amount + step);
        } else {
          return;
        }
        e.preventDefault();
      }}
      onPointerDown={(e) => {
        if (e.button === 0) {
          e.currentTarget.setPointerCapture(e.pointerId);
        }
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
          return;
        }
        const rect = e.currentTarget.parentElement!.getBoundingClientRect();
        const raw = (total * (e.clientX - rect.left)) / rect.width - offset;
        move(Math.round(raw * 100) / 100);
      }}
      role="slider"
      style={{ left: pct((offset + amount) / total) }}
      tabIndex={0}
    >
      <ArrowsRightLeftIcon aria-hidden="true" className="size-4" />
    </div>
  );
}

export function ShareMixer({
  apply,
  cancel,
  changed,
  children,
  edit,
  error,
  name,
  sources,
  update,
}: {
  apply: () => void;
  cancel: () => void;
  changed: boolean;
  children: ReactNode;
  edit: BlockEdit;
  error?: string | null;
  name: string;
  sources: Sources;
  update: (value: BlockEdit) => void;
}) {
  const { cut, dates, period, split } = edit;
  const container = useRef<HTMLElement>(null);
  useEffect(() => {
    container.current?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
    });
  }, []);
  const gap = split.findIndex((s) => s.fund === 'open');
  const [active, setActive] = useState(Math.max(0, gap));
  const [moveWhole, setMoveWhole] = useState(gap !== -1);
  const [showDates, toggleDates] = useState(false);
  const [custom, customize] = useState<string>();
  const selected = split[active];
  const total = split.reduce((v, s) => v + s.amount, 0);
  const excess = totalShare(asShares(split)) - 1;
  const neighbor = active === split.length - 1 ? active - 1 : active + 1;
  const pair = selected.amount + (split[neighbor]?.amount ?? 0);
  const invalid =
    custom !== undefined &&
    !(
      parsePercent(custom) >= Math.max(0, pair - 1) &&
      parsePercent(custom) <= Math.min(1, pair)
    );
  function balance(index: number, other: number, amount: number) {
    if (Number.isFinite(amount) && amount >= 0 && amount <= 1) {
      const remainder = split[index].amount + split[other].amount - amount;
      if (remainder >= -1e-9 && remainder <= 1 + 1e-9) {
        update({
          ...edit,
          split: split.map((part, i) =>
            i === index
              ? { ...part, amount }
              : i === other
                ? { ...part, amount: Math.min(1, Math.max(0, remainder)) }
                : part
          ),
        });
      }
    }
  }
  function pick(index: number) {
    setActive(index);
    customize(undefined);
    setMoveWhole(split[index].fund === 'open');
  }
  function move(to: Fund, amount: number) {
    if (error) {
      return;
    }
    const shares = transfer(split, active, amount, to);
    const next = pieces({ ...dates, shares }, sources);
    update({ ...edit, split: next });
    setActive(
      Math.max(
        0,
        next.findIndex((p) => p.fund === to)
      )
    );
    setMoveWhole(false);
    customize(undefined);
  }
  return (
    <section
      aria-label={'Split funding for ' + name}
      className="scroll-my-20 space-y-2 border-y border-primary/25 bg-primary/[0.04] p-3 text-sm sm:px-4"
      ref={container}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-semibold">{name}</h3>
        <button
          aria-expanded={showDates}
          className="btn btn-sm"
          onClick={() => toggleDates(!showDates)}
          type="button"
        >
          {dates.startDate && dates.endDate && dates.startDate <= dates.endDate
            ? periodLabel(dates)
            : ''}{' '}
          · Edit dates
        </button>
        {cut && cut > period.startDate && cut <= period.endDate && (
          <button
            className="btn btn-sm btn-ghost text-primary"
            onClick={() =>
              update({
                ...edit,
                dates: { endDate: period.endDate, startDate: cut },
              })
            }
            type="button"
          >
            From {dayLabel(cut)}
          </button>
        )}
        <div className="ml-auto flex gap-2">
          <button className="btn btn-sm" onClick={cancel} type="button">
            Cancel
          </button>
          <button
            className="btn btn-sm btn-primary"
            disabled={!changed || !!error || invalid}
            onClick={apply}
            type="button"
          >
            Apply to draft
          </button>
        </div>
      </div>
      {showDates && (
        <DateFields
          dates={dates}
          limit={period}
          onChange={(d) => update({ ...edit, dates: d })}
        />
      )}
      <div className="relative flex h-12 select-none">
        {split.map((p, i) => {
          const c = fundColor(sources, p.fund);
          return (
            <button
              aria-pressed={active === i}
              className={
                'min-w-0 overflow-hidden border-y-2 font-semibold first:rounded-l-md last:rounded-r-md ' +
                (active === i ? 'shadow-sm' : 'opacity-90')
              }
              key={i}
              onClick={() => pick(i)}
              style={{
                backgroundColor:
                  'color-mix(in srgb,' +
                  c +
                  ' ' +
                  (active === i ? '22' : '10') +
                  '%,white)',
                borderColor: active === i ? c : 'transparent',
                width: pct(p.amount / total),
              }}
              type="button"
            >
              <span className="block truncate px-4">
                <span className="sr-only">Select </span>
                {pct(p.amount)} · {fundName(sources, p.fund)}
              </span>
            </button>
          );
        })}
        {split.slice(0, -1).map((p, i) => (
          <Divider
            amount={p.amount}
            key={i}
            labels={
              'Adjust ' +
              fundName(sources, p.fund) +
              ' and ' +
              fundName(sources, split[i + 1].fund)
            }
            offset={split.slice(0, i).reduce((n, v) => n + v.amount, 0)}
            onChange={(amount) => {
              customize(undefined);
              balance(i, i + 1, amount);
            }}
            pair={p.amount + split[i + 1].amount}
            total={total}
          />
        ))}
      </div>
      {split.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          {split.map((s, i) => (
            <button
              aria-pressed={active === i}
              className={
                'btn btn-sm h-auto py-1 ' +
                (active === i ? 'border-primary bg-base-100' : 'btn-ghost')
              }
              key={i}
              onClick={() => pick(i)}
              type="button"
            >
              <FundLabel fund={s.fund} sources={sources} /> {pct(s.amount)}
            </button>
          ))}
          <label className="flex flex-wrap items-center gap-1">
            <input
              aria-label={
                'Set ' + fundName(sources, selected.fund) + ' share (%)'
              }
              className="input input-sm w-20"
              inputMode="decimal"
              onChange={(e) => {
                const text = e.target.value;
                customize(text);
                balance(active, neighbor, parsePercent(text));
              }}
              value={custom ?? allocationPercentText(selected.amount)}
            />
            %
          </label>
          <span className="text-xs">
            Drag a divider or type a share.{' '}
            {fundName(sources, split[neighbor].fund)} takes the difference.
          </span>
        </div>
      )}
      {invalid && (
        <p className="text-error" role="alert">
          Enter {pct(Math.max(0, pair - 1))} to {pct(Math.min(1, pair))} for
          this pair.
        </p>
      )}
      {excess > 0 && !isBalanced(total) && (
        <div className="flex flex-wrap items-center gap-2 font-medium text-amber-950">
          {pct(total)} assigned. Some time is counted twice.
          <button
            className="btn btn-sm"
            onClick={() => move('open', Math.min(excess, selected.amount))}
            type="button"
          >
            Remove {pct(Math.min(excess, selected.amount))} from{' '}
            {fundName(sources, selected.fund)}
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {selected.fund === 'open' ? (
          <strong>Cover {pct(selected.amount)} with</strong>
        ) : (
          <>
            <strong>{fundName(sources, selected.fund)}</strong>
            <div className="join">
              <button
                aria-pressed={!moveWhole}
                className={
                  'join-item btn btn-sm ' + (!moveWhole ? 'btn-primary' : '')
                }
                onClick={() => setMoveWhole(false)}
                type="button"
              >
                Split in half with
              </button>
              <button
                aria-pressed={moveWhole}
                className={
                  'join-item btn btn-sm ' + (moveWhole ? 'btn-primary' : '')
                }
                onClick={() => setMoveWhole(true)}
                type="button"
              >
                Move all to
              </button>
            </div>
          </>
        )}
        {allFunds(sources)
          .filter((fund) => fund !== selected.fund)
          .map((fund) => {
            const source = sources.find((s) => s.id === fund);
            const disabled = source && !covers(source, dates);
            return (
              <button
                className="btn btn-sm h-auto py-1.5"
                disabled={disabled || !selected.amount || invalid || !!error}
                key={String(fund)}
                onClick={() =>
                  move(
                    fund,
                    moveWhole || selected.fund === 'open'
                      ? selected.amount
                      : selected.amount / 2
                  )
                }
                type="button"
              >
                <FundLabel fund={fund} sources={sources} />
                {disabled && (
                  <span>
                    {source.startDate && source.startDate > dates.startDate
                      ? 'Starts ' + dayLabel(source.startDate)
                      : source.endDate
                        ? 'Ends ' + dayLabel(source.endDate)
                        : ''}
                  </span>
                )}
              </button>
            );
          })}
      </div>
      {error && (
        <p className="text-error" role="alert">
          {error}
        </p>
      )}
      {changed && !error && (
        <div className="text-primary font-medium" role="status">
          {children}
        </div>
      )}
    </section>
  );
}
