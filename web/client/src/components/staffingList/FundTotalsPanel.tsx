import { Fragment } from 'react';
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

function ChangeCell({ value }: { value: number }) {
  const moved = Math.abs(value) >= 0.5;
  return (
    <td
      className={`whitespace-nowrap pt-2 pl-3 text-right tabular-nums ${
        moved ? 'font-bold' : 'text-xs text-base-content/50'
      }`}
    >
      {moved ? signedDollars(value) : 'no change'}
    </td>
  );
}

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

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-base-300 text-xs text-base-content/60">
            <th className="pb-1 text-left font-normal" scope="col">
              Fund
            </th>
            <th className="pb-1 pl-3 text-right font-normal" scope="col">
              Current
            </th>
            <th className="pb-1 pl-3 text-right font-normal" scope="col">
              What-if
            </th>
            <th className="pb-1 pl-3 text-right font-normal" scope="col">
              Change in cost
            </th>
          </tr>
        </thead>
        <tbody>
          {totals.rows.map((row) => {
            const code = row.fundCode || 'No fund';
            return (
              <Fragment key={code}>
                <tr>
                  <th className="whitespace-nowrap pt-2 text-left font-semibold" scope="row">
                    {code}
                  </th>
                  <td className="whitespace-nowrap pt-2 pl-3 text-right tabular-nums text-base-content/70">
                    {formatWholeDollars(row.current)}
                  </td>
                  <td className="whitespace-nowrap pt-2 pl-3 text-right font-semibold tabular-nums">
                    {formatWholeDollars(row.whatIf)}
                  </td>
                  <ChangeCell value={row.change} />
                </tr>
                <tr className="border-b border-base-200">
                  <td className="pb-2 text-xs text-base-content/60" colSpan={4}>
                    {/* Zero width so a long fund name never widens the table; it truncates instead. */}
                    <div className="w-0 min-w-full truncate">{row.fundDescription}</div>
                  </td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t border-base-300">
            <th className="whitespace-nowrap pt-2 text-left font-semibold" scope="row">
              All funds
            </th>
            <td className="whitespace-nowrap pt-2 pl-3 text-right tabular-nums text-base-content/70">
              {formatWholeDollars(totals.current)}
            </td>
            <td className="whitespace-nowrap pt-2 pl-3 text-right font-semibold tabular-nums">
              {formatWholeDollars(totals.whatIf)}
            </td>
            <ChangeCell value={change} />
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 text-xs text-base-content/60">
        + means more salary and benefits charged to the fund.
      </p>

      {totals.unknownSplitCount > 0 ? (
        <p className="mt-3 text-sm font-semibold">
          {totals.unknownSplitCount === 1
            ? "These totals are partial. 1 position's pay can't be split across funds because its UCP-310 is unavailable."
            : `These totals are partial. ${totals.unknownSplitCount} positions' pay can't be split across funds because their UCP-310 is unavailable.`}
        </p>
      ) : null}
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
    </section>
  );
}
