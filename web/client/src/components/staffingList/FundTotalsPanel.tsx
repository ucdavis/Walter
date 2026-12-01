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

      <ul className="flex flex-col divide-y divide-base-200">
        {totals.rows.map((row) => {
          const code = row.fundCode || 'No fund';
          return (
            <li aria-label={code} className="py-2" key={code}>
              <div className="flex items-baseline gap-3">
                <span className="font-semibold">{code}</span>
                <span className="ml-auto font-semibold tabular-nums">
                  {formatWholeDollars(row.whatIf)}
                </span>
                <span className="w-24 text-right font-bold tabular-nums">
                  {signedDollars(row.change)}
                </span>
              </div>
              <div className="flex items-baseline gap-3 text-xs text-base-content/60">
                <span className="min-w-0 flex-1 truncate">{row.fundDescription}</span>
                <span className="tabular-nums">now {formatWholeDollars(row.current)}</span>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex items-baseline gap-3 border-t border-base-300 pt-2">
        <span className="font-semibold">All funds</span>
        <span className="ml-auto font-semibold tabular-nums">
          {formatWholeDollars(totals.current)}
        </span>
        {Math.abs(change) >= 0.5 ? (
          <span className="w-24 text-right font-bold tabular-nums">{signedDollars(change)}</span>
        ) : null}
      </div>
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
