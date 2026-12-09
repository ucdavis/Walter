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

export const formatSignedDollars = (value: number) =>
  Math.abs(value) < 0.5
    ? '$0'
    : `${value > 0 ? '+' : '-'}${wholeDollars.format(Math.abs(value))}`;

function ChangeCell({ value }: { value: number }) {
  const moved = Math.abs(value) >= 0.5;
  return (
    <td className="text-right tabular-nums">
      <span
        className={moved ? 'font-semibold' : 'text-sm text-base-content/70'}
      >
        {moved ? formatSignedDollars(value) : 'no change'}
      </span>
    </td>
  );
}

export function FundTotalsPanel({
  includeOutside,
  mode,
  totals,
}: FundTotalsPanelProps) {
  const viewLabel =
    mode === 'departments' && !includeOutside
      ? 'Selected departments only'
      : 'All funding for these people';
  const change = totals.whatIf - totals.current;

  return (
    <section
      aria-label="Totals by fund"
      className="min-w-0 rounded-box border border-main-border bg-base-100 p-5 2xl:sticky 2xl:top-24 2xl:max-h-[calc(100dvh-7rem)] 2xl:overflow-y-auto"
    >
      <h2 className="text-xl font-sans font-bold">Totals by fund</h2>
      <p className="mt-1 mb-4 text-sm text-base-content/70">{viewLabel}</p>

      <div className="overflow-x-auto">
        <table className="table walter-table staffing-fund-totals">
          <thead>
            <tr>
              <th className="text-left" scope="col">
                Fund
              </th>
              <th className="text-right" scope="col">
                Current
              </th>
              <th className="text-right" scope="col">
                What-if
              </th>
              <th className="text-right" scope="col">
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
                    <th className="text-left font-semibold" scope="row">
                      {code}
                    </th>
                    <td className="text-right tabular-nums">
                      <span className="text-base-content/85">
                        {formatWholeDollars(row.current)}
                      </span>
                    </td>
                    <td className="text-right font-semibold tabular-nums">
                      {formatWholeDollars(row.whatIf)}
                    </td>
                    <ChangeCell value={row.change} />
                  </tr>
                  <tr>
                    <td className="staffing-fund-description" colSpan={4}>
                      {/* Zero width so a long fund name never widens the table; it truncates instead. */}
                      <div className="w-0 min-w-full truncate text-sm text-base-content/70">
                        {row.fundDescription}
                      </div>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="totaltr">
              <th className="text-left font-semibold" scope="row">
                All funds
              </th>
              <td className="text-right tabular-nums">
                <span className="text-base-content/85">
                  {formatWholeDollars(totals.current)}
                </span>
              </td>
              <td className="text-right font-semibold tabular-nums">
                {formatWholeDollars(totals.whatIf)}
              </td>
              <ChangeCell value={change} />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-3 text-sm text-base-content/70">
        + means more salary and benefits charged to the fund.
      </p>

      <TotalsNotes totals={totals} />
    </section>
  );
}

/** Why the fund totals may be partial or off. */
export function TotalsNotes({ totals }: { totals: FundTotals }) {
  return (
    <>
      {totals.unknownSplitCount > 0 ? (
        <p className="alert alert-info alert-soft mt-4 text-sm" role="status">
          {totals.unknownSplitCount === 1
            ? "These totals are partial. 1 position's pay can't be split across funds because its UCP-310 is unavailable."
            : `These totals are partial. ${totals.unknownSplitCount} positions' pay can't be split across funds because their UCP-310 is unavailable.`}
        </p>
      ) : null}
      {totals.missingRateCount > 0 ? (
        <p className="alert alert-info alert-soft mt-4 text-sm" role="status">
          {totals.missingRateCount === 1
            ? '1 person has no benefit rate for their job code; only their salary is counted.'
            : `${totals.missingRateCount} people have no benefit rate for their job code; only their salary is counted.`}
        </p>
      ) : null}
      {totals.unbalancedCount > 0 ? (
        <p className="alert alert-error alert-soft mt-4 text-sm" role="status">
          {totals.unbalancedCount === 1
            ? '1 position in the what-if does not add up to 100% of pay.'
            : `${totals.unbalancedCount} positions in the what-if do not add up to 100% of pay.`}
        </p>
      ) : null}
    </>
  );
}
