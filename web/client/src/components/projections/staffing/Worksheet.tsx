import { useState } from 'react';
import {
  allocationPercentText as text,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import { isPlanningDate } from '@/lib/date.ts';
import {
  ChangeDialog,
  type ChangeProps,
} from '@/components/projections/staffing/ChangeDialog.tsx';
import { SourceLimits } from '@/components/projections/staffing/FundingHelp.tsx';
import {
  color,
  coverageText,
  eligibleShares,
  isBalanced,
  parsePercent,
  pct,
  periodLabel,
  shareOf,
  sourceName,
  totalShare,
  variesByDate,
  type Sources,
  type SourceId,
} from '@/components/projections/staffing/staffing.ts';

interface Row extends FundingPeriod {
  values: string[];
}

function columns(sources: Sources) {
  return [...sources.map((s) => s.id), null];
}

function parseRow(row: Row, ids: SourceId[]) {
  const shares = ids.flatMap((id, i) => {
    const current = shareOf(row.shares, id);
    const value = row.values[i];
    if (value === text(current) || (!value && current === 0)) {
      return row.shares.filter((s) => s.fundingSourceId === id);
    }
    const percent = value.trim() ? parsePercent(value) : 0;
    return percent === 0 ? [] : [{ fundingSourceId: id, percent }];
  });
  const changed = ids.some(
    (id, i) =>
      shareOf(row.shares, id) !==
      (row.values[i].trim()
        ? parsePercent(row.values[i], shareOf(row.shares, id))
        : 0)
  );
  const invalid = shares.some(
    (s) => !Number.isFinite(s.percent) || s.percent > 1
  );
  return {
    changed,
    invalid,
    period: { endDate: row.endDate, shares, startDate: row.startDate },
  };
}

export function Worksheet({
  name,
  periods,
  rows,
  sources,
  update,
}: {
  name: string;
  periods: FundingPeriod[];
  rows?: Row[];
  sources: Sources;
  update?: (index: number, col: number, value: string) => void;
}) {
  const ids = columns(sources);
  return (
    <div
      aria-label={name + ' distribution worksheet'}
      className="min-w-0 overflow-x-auto rounded-md border border-main-border focus-visible:outline-2 focus-visible:outline-primary"
      role="region"
      tabIndex={0}
    >
      <table className="w-full text-left text-sm tabular-nums">
        <thead className="bg-base-200">
          <tr>
            <th className="min-w-28 p-3 sm:min-w-40" scope="col">
              Period
            </th>
            {ids.map((id) => (
              <th
                className="min-w-28 p-3 text-right"
                key={id ?? 'outside'}
                scope="col"
              >
                <span
                  className="mr-1 inline-block size-2.5 rounded-sm"
                  style={{ backgroundColor: color(sources, id) }}
                />
                {sourceName(sources, id)}
              </th>
            ))}
            <th className="p-3 text-right" scope="col">
              Active shares
            </th>
          </tr>
        </thead>
        <tbody>
          {periods.map((period, index) => {
            const invalid = period.shares.some(
              (s) => !Number.isFinite(s.percent) || s.percent > 1
            );
            const total = totalShare(eligibleShares(period, sources));
            const varies = variesByDate(period, sources);
            return (
              <tr
                className="border-t border-main-border focus-within:bg-primary/5"
                key={period.startDate}
              >
                <th className="p-3 font-medium" scope="row">
                  {periodLabel(period)}
                </th>
                {ids.map((id, col) => {
                  const amount = shareOf(period.shares, id);
                  return (
                    <td className="p-2 text-right" key={id ?? 'outside'}>
                      {rows && update ? (
                        <input
                          aria-label={
                            sourceName(sources, id) +
                            ' · ' +
                            periodLabel(period) +
                            ' (%)'
                          }
                          className={
                            'input input-sm w-24 text-right tabular-nums ' +
                            (!Number.isFinite(amount) || amount > 1
                              ? 'input-error'
                              : '')
                          }
                          inputMode="decimal"
                          onChange={(e) => update(index, col, e.target.value)}
                          placeholder="—"
                          value={rows[index].values[col]}
                        />
                      ) : (
                        <span className="pr-1">
                          {amount ? pct(amount) : '—'}
                        </span>
                      )}
                    </td>
                  );
                })}
                <td
                  className={
                    'whitespace-nowrap p-3 text-right font-semibold ' +
                    (invalid || varies || !isBalanced(total)
                      ? 'text-error'
                      : 'text-success')
                  }
                >
                  {invalid
                    ? 'Check %'
                    : varies
                      ? 'Varies by date'
                      : coverageText(total)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function WorksheetEditor(props: ChangeProps) {
  const { appointment, periods, plan } = props;
  const sources = plan.content.fundingSources;
  const ids = columns(sources);
  const [rows, setRows] = useState<Row[]>(() =>
    periods.map((p) => ({
      ...p,
      values: ids.map((id) =>
        shareOf(p.shares, id) ? text(shareOf(p.shares, id)) : ''
      ),
    }))
  );
  const [split, setSplit] = useState('');
  const target = rows.find(
    (row) => row.startDate < split && row.endDate >= split
  );
  const parsed = rows.map((r) => parseRow(r, ids));
  const changes = parsed.filter((x) => x.changed).map((x) => x.period);
  const invalid = parsed.find((x) => x.invalid);
  const error = invalid
    ? 'Enter 0 to 100 in each cell for ' +
      periodLabel(invalid.period) +
      '. Clear a cell to remove its share.'
    : null;
  const cut = () => {
    if (!target || !isPlanningDate(split)) {
      return;
    }
    const day = new Date(split + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() - 1);
    setRows(
      rows.flatMap((r) =>
        r === target
          ? [
              { ...r, endDate: day.toISOString().slice(0, 10) },
              { ...r, startDate: split },
            ]
          : [r]
      )
    );
    setSplit('');
  };
  return (
    <ChangeDialog
      {...props}
      changes={changes}
      dirty={!!changes.length}
      error={error}
      title="Edit worksheet"
      wide
    >
      <p className="text-sm">
        Enter shares as percentages of the appointment. Tab across sources. A
        blank cell means 0%. Outside funding counts toward 100% without charging
        the plan.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 gap-1 text-sm font-medium">
          Start a new period on
          <input
            className="input input-sm w-full min-w-0"
            max={periods.at(-1)!.endDate}
            min={periods[0].startDate}
            onChange={(e) => setSplit(e.target.value)}
            type="date"
            value={split}
          />
        </label>
        <button
          className="btn btn-sm"
          disabled={!target}
          onClick={cut}
          type="button"
        >
          Split row
        </button>
        {split && !target && (
          <p className="text-sm">
            Choose a day inside a row, after its first day.
          </p>
        )}
      </div>
      <Worksheet
        name={appointment.name}
        periods={parsed.map((p) => p.period)}
        rows={rows}
        sources={sources}
        update={(index, col, value) =>
          setRows(
            rows.map((r, i) =>
              i === index
                ? {
                    ...r,
                    values: r.values.map((v, j) => (j === col ? value : v)),
                  }
                : r
            )
          )
        }
      />
      <p className="text-sm sm:hidden">
        Scroll across the table to see more sources.
      </p>
      <p className="text-sm" role="status">
        {changes.length} {changes.length === 1 ? 'period' : 'periods'} changed.
        Only changed rows will be applied.
      </p>
      {!error &&
        changes.map((period) => (
          <SourceLimits
            dates={period}
            key={period.startDate}
            shares={period.shares}
            sources={sources}
          />
        ))}
      {changes.some((p) => !isBalanced(totalShare(p.shares))) && !error && (
        <p className="text-sm">
          You can apply a row below or above 100%. Unassigned time leaves costs
          out. Overlapping shares can count costs twice.
        </p>
      )}
    </ChangeDialog>
  );
}
