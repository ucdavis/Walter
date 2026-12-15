import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';
import { useState } from 'react';
import {
  allocationPercentText as text,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import {
  fundingMonthLabel,
  fundingMonthRange,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';
import {
  ChangeDialog,
  DateFields,
  type ChangeProps,
} from '@/components/projections/staffing/ChangeDialog.tsx';
import {
  CoverageNote,
  ShareList,
  SplitBar,
} from '@/components/projections/staffing/FundingHelp.tsx';
import {
  coverageText,
  dateError,
  dayLabel,
  eligibleShares,
  isBalanced,
  parsePercent,
  pct,
  periodLabel,
  sourceName,
  totalShare,
  type Dates,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';
import type { ProjectionForecastWindow } from '@/lib/piProjection.ts';

const day = (value: string) => Number(value.slice(-2));

export interface Selection {
  dates: Dates;
  period: FundingPeriod;
}

export function Calendar({
  forecastWindow,
  name,
  onSelect,
  periods,
  sources,
}: {
  forecastWindow: ProjectionForecastWindow;
  name: string;
  onSelect: (selection: Selection) => void;
  periods: FundingPeriod[];
  sources: Sources;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.2rem),1fr))] gap-1.5">
      {fundingMonths(forecastWindow).map((month) => {
        const bounds = fundingMonthRange(month);
        const active = periods.filter(
          (p) => p.endDate >= bounds.startDate && p.startDate <= bounds.endDate
        );
        return (
          <div className="flex flex-col gap-1" key={month}>
            <div className="text-center text-xs font-semibold">
              {fundingMonthLabel(month)}
            </div>
            {!active.length && (
              <div className="grid min-h-16 flex-1 place-content-center rounded bg-base-200 text-xs text-base-content/75">
                Inactive
              </div>
            )}
            {active.map((period) => {
              const dates = {
                endDate:
                  period.endDate < bounds.endDate
                    ? period.endDate
                    : bounds.endDate,
                startDate:
                  period.startDate > bounds.startDate
                    ? period.startDate
                    : bounds.startDate,
              };
              const shares = eligibleShares(period, sources);
              const total = totalShare(shares);
              const label =
                day(dates.startDate) === day(dates.endDate)
                  ? 'Day ' + day(dates.startDate)
                  : day(dates.startDate) + '–' + day(dates.endDate);
              const partial =
                active.length > 1 ||
                dates.startDate !== bounds.startDate ||
                dates.endDate !== bounds.endDate;
              return (
                <TooltipLabel
                  asChild
                  key={dates.startDate}
                  label={
                    <button
                      aria-haspopup="dialog"
                      className={
                        'flex min-h-16 flex-1 flex-col justify-center gap-1.5 rounded-md border p-1.5 text-xs font-medium hover:border-primary hover:ring-1 hover:ring-primary ' +
                        (isBalanced(total)
                          ? 'border-main-border'
                          : 'border-warning bg-warning/10')
                      }
                      onClick={() => onSelect({ dates, period })}
                      type="button"
                    >
                      <span className="sr-only">
                        Move funding for {name}, {periodLabel(dates)}.{' '}
                        {shares
                          .map(
                            (s) =>
                              sourceName(sources, s.fundingSourceId) +
                              ' ' +
                              pct(s.percent)
                          )
                          .join(', ')}
                        .{' '}
                      </span>
                      {partial && (
                        <span className="w-full font-semibold">{label}</span>
                      )}
                      <span className="block w-full">
                        <SplitBar shares={shares} sources={sources} />
                      </span>
                      <span className="w-full">
                        {isBalanced(total)
                          ? '100%'
                          : total > 1
                            ? pct(total - 1) + ' over'
                            : pct(1 - total) + ' open'}
                      </span>
                    </button>
                  }
                  tooltip={
                    <div className="space-y-2 text-sm">
                      <p className="font-semibold">
                        {periodLabel(dates)} · {coverageText(total)}
                      </p>
                      <ShareList shares={shares} sources={sources} />
                      <p>{tooltipDefinitions.projectionCalendarSplit}</p>
                    </div>
                  }
                  variant="card"
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export function CalendarEditor(props: ChangeProps & Selection) {
  const { period, plan } = props;
  const sources = plan.content.fundingSources;
  const [dates, setDates] = useState(props.dates);
  const open = Math.max(0, 1 - totalShare(period.shares));
  const eligible = eligibleShares(period, sources);
  const expired = period.shares.findIndex(
    (s) => s.percent > 0 && !eligible.includes(s)
  );
  const [from, setFrom] = useState(
    expired >= 0
      ? expired
      : open > 1e-9
        ? -1
        : period.shares.findIndex((s) => s.percent > 0)
  );
  const [to, setTo] = useState('');
  const available = from === -1 ? open : period.shares[from].percent;
  const [amount, setAmount] = useState(() => text(available));
  const move = parsePercent(amount, available);
  const destination = to === 'outside' ? null : Number(to);
  const error =
    dateError(dates, period) ??
    (!Number.isFinite(move) || move <= 0 || move > available
      ? 'Move more than 0% and at most ' +
        text(available) +
        '% of the appointment.'
      : null);
  const shares = period.shares.flatMap((s, i) =>
    i !== from
      ? [s]
      : move === s.percent
        ? []
        : [{ ...s, percent: s.percent - move }]
  );
  if (to && to !== 'open') {
    const existing = shares.find(
      (s) => s.fundingSourceId === destination && s.percent + move <= 1
    );
    if (existing) {
      const index = shares.indexOf(existing);
      shares[index] = { ...existing, percent: existing.percent + move };
    } else {
      shares.push({ fundingSourceId: destination, percent: move });
    }
  }
  const next = { ...dates, shares };
  const ready = !!to && !error;
  return (
    <ChangeDialog
      {...props}
      changes={ready ? [next] : []}
      dirty={!!to || amount !== text(available) || dates !== props.dates}
      error={error}
      title="Move funding"
    >
      <div className="space-y-2">
        <p className="text-sm font-semibold">Current split</p>
        <ShareList shares={period.shares} sources={sources} />
        <CoverageNote period={period} sources={sources} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-sm font-semibold">
          Move from
          <select
            className="select w-full min-w-0 font-normal"
            onChange={(e) => {
              const index = Number(e.target.value);
              setFrom(index);
              setTo('');
              setAmount(
                text(index === -1 ? open : period.shares[index].percent)
              );
            }}
            value={from}
          >
            {open > 1e-9 && (
              <option value={-1}>Unassigned · {pct(open)}</option>
            )}
            {period.shares.map((s, index) => (
              <option disabled={s.percent === 0} key={index} value={index}>
                {sourceName(sources, s.fundingSourceId)} · {pct(s.percent)}
                {!eligible.includes(s) && s.percent > 0
                  ? ' (outside source dates)'
                  : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-sm font-semibold">
          Move to
          <select
            className="select w-full min-w-0 font-normal"
            onChange={(e) => setTo(e.target.value)}
            value={to}
          >
            <option value="">Choose a destination</option>
            {sources
              .filter((s) => s.id !== period.shares[from]?.fundingSourceId)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {sourceName(sources, s.id)}
                </option>
              ))}
            {period.shares[from]?.fundingSourceId !== null && (
              <option value="outside">Outside this plan</option>
            )}
            {from !== -1 && <option value="open">Remove this amount</option>}
          </select>
        </label>
      </div>
      <div className="rounded-md bg-base-200 p-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm font-semibold">
            Share of appointment (%)
            <input
              className="input w-28"
              inputMode="decimal"
              onChange={(e) => setAmount(e.target.value)}
              value={amount}
            />
          </label>
          <button
            className="btn btn-sm"
            onClick={() => setAmount(text(available / 2))}
            type="button"
          >
            Half ({pct(available / 2)})
          </button>
          <button
            className="btn btn-sm"
            onClick={() => setAmount(text(available))}
            type="button"
          >
            All ({pct(available)})
          </button>
        </div>
        <input
          aria-label="Adjust amount to move"
          className="mt-3 w-full accent-primary"
          max={text(available)}
          min="0"
          onChange={(e) =>
            setAmount(
              e.target.value === text(available)
                ? text(available)
                : String(
                    Math.min(
                      available * 100,
                      Number(Number(e.target.value).toFixed(2))
                    )
                  )
            )
          }
          step="any"
          type="range"
          value={Number.isFinite(move) ? amount : 0}
        />
      </div>
      <DateFields dates={dates} limit={period} onChange={setDates} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button
          className="btn btn-sm"
          onClick={() => setDates(props.dates)}
          type="button"
        >
          Selected dates
        </button>
        <button
          className="btn btn-sm"
          onClick={() =>
            setDates({
              endDate: period.endDate,
              startDate: props.dates.startDate,
            })
          }
          type="button"
        >
          Through {dayLabel(period.endDate)}
        </button>
        <span>Current split · {periodLabel(period)}</span>
      </div>
      {ready && (
        <div
          className="space-y-2 rounded-md border border-main-border p-3 text-sm"
          role="status"
        >
          <p className="font-semibold">After the move · {periodLabel(dates)}</p>
          <SplitBar shares={shares} sources={sources} />
          <ShareList shares={shares} sources={sources} />
          <CoverageNote period={next} sources={sources} />
          {to === 'outside' && (
            <p>Outside funding covers time without charging this plan.</p>
          )}
        </div>
      )}
    </ChangeDialog>
  );
}
