import type { FundTotals } from '@/lib/staffingList.ts';
import type { StaffingMode } from '@/components/staffingList/StaffingTable.tsx';

interface FundTotalsPanelProps {
  includeOutside: boolean;
  mode: StaffingMode;
  totals: FundTotals;
}

const wholeDollars = new Intl.NumberFormat('en-US', {
  currency: 'USD',
  maximumFractionDigits: 0,
  minimumFractionDigits: 0,
  style: 'currency',
});

export const formatWholeDollars = (value: number) =>
  `${value < -0.5 ? '-' : ''}${wholeDollars.format(Math.abs(value))}`;

const signedDollars = (value: number) =>
  Math.abs(value) < 0.5 ? '$0' : `${value > 0 ? '+' : '-'}${wholeDollars.format(Math.abs(value))}`;

export function FundTotalsPanel({ includeOutside, mode, totals }: FundTotalsPanelProps) {
  const viewLabel =
    mode === 'departments' && !includeOutside
      ? 'Selected departments only'
      : 'All funding for these people';
  const change = totals.whatIf - totals.current;

  return (
    <section
      aria-label="Totals by fund"
      className="sticky top-24 max-h-[calc(100dvh-7rem)] min-w-[300px] flex-[1_1_340px] overflow-y-auto rounded-lg border border-base-300 bg-base-100 p-4"
    >
      <h2 className="font-sans text-lg font-bold">Totals by fund</h2>
      <p className="mb-3 text-xs text-base-content/60">{viewLabel}</p>

      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-x-3 border-b border-base-300 pb-1 text-xs text-base-content/60">
        <span>Fund</span>
        <span className="w-20 text-right">Current</span>
        <span className="w-20 text-right">What-if</span>
        <span className="w-24 text-right">Change in cost</span>
      </div>
      <ul className="flex flex-col divide-y divide-base-200">
        {totals.rows.map((row) => {
          const code = row.fundCode || 'No fund';
          const moved = Math.abs(row.change) >= 0.5;
          return (
            <li aria-label={code} className="py-2" key={code}>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-baseline gap-x-3">
                <span className="font-semibold">{code}</span>
                <span className="w-20 text-right tabular-nums text-base-content/70">
                  {formatWholeDollars(row.current)}
                </span>
                <span className="w-20 text-right font-semibold tabular-nums">
                  {formatWholeDollars(row.whatIf)}
                </span>
                <span
                  className={`w-24 text-right tabular-nums ${
                    moved ? 'font-bold' : 'text-xs text-base-content/50'
                  }`}
                >
                  {moved ? signedDollars(row.change) : 'no change'}
                </span>
              </div>
              <div className="truncate text-xs text-base-content/60">{row.fundDescription}</div>
            </li>
          );
        })}
      </ul>

      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-baseline gap-x-3 border-t border-base-300 pt-2">
        <span className="font-semibold">All funds</span>
        <span className="w-20 text-right tabular-nums text-base-content/70">
          {formatWholeDollars(totals.current)}
        </span>
        <span className="w-20 text-right font-semibold tabular-nums">
          {formatWholeDollars(totals.whatIf)}
        </span>
        <span
          className={`w-24 text-right tabular-nums ${
            Math.abs(change) >= 0.5 ? 'font-bold' : 'text-xs text-base-content/50'
          }`}
        >
          {Math.abs(change) >= 0.5 ? signedDollars(change) : 'no change'}
        </span>
      </div>
      <p className="mt-2 text-xs text-base-content/60">
        + means more salary and benefits charged to the fund.
      </p>
      <p className="mt-1 text-xs text-base-content/60">
        Balanced what-if edits move cost between funds without changing the total.
      </p>

      {totals.missingRateCount > 0 ? (
        <p className="mt-3 text-sm">
          {totals.missingRateCount === 1
            ? '1 person has no benefit rate for their job code; only their salary is counted.'
            : `${totals.missingRateCount} people have no benefit rate for their job code; only their salary is counted.`}
        </p>
      ) : null}
      {totals.unbalancedCount > 0 ? (
        <p className="mt-2 text-sm font-semibold text-error">
          {totals.unbalancedCount === 1
            ? '1 position in the what-if does not add up to 100% of pay.'
            : `${totals.unbalancedCount} positions in the what-if do not add up to 100% of pay.`}
        </p>
      ) : null}
      <p className="mt-2 text-xs text-base-content/60">
        Benefits use the composite benefit rate only; supplemental add-ons are not included yet.
      </p>
    </section>
  );
}
