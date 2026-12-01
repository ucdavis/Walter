import type { ReactNode } from 'react';
import { formatCurrency } from '@/lib/currency.ts';
import type { FundTotals } from '@/lib/staffingList.ts';
import type { StaffingMode } from '@/components/staffingList/StaffingTable.tsx';

interface FundTotalsPanelProps {
  /** Buttons and notes rendered under the table (exports, what-if controls). */
  children?: ReactNode;
  includeOutside: boolean;
  mode: StaffingMode;
  totals: FundTotals;
}

const signed = (value: number) =>
  Math.abs(value) < 0.005 ? '' : `${value > 0 ? '+' : '-'}${formatCurrency(Math.abs(value))}`;

export function FundTotalsPanel({ children, includeOutside, mode, totals }: FundTotalsPanelProps) {
  const viewLabel =
    mode === 'departments' && !includeOutside
      ? 'Selected departments only'
      : 'All funding for these people';
  const change = totals.whatIf - totals.current;

  return (
    <section
      aria-label="Totals by fund"
      className="border-main-border sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-sm border bg-base-100 p-4"
    >
      <h2 className="font-sans text-xl font-bold">Totals by fund</h2>
      <p className="mb-3 text-sm text-base-content/70">{viewLabel}</p>
      {children ? <div className="mb-3 flex flex-wrap gap-2">{children}</div> : null}
      <table className="table table-sm">
        <thead>
          <tr>
            <th>Fund</th>
            <th className="text-right">Current</th>
            <th className="text-right">What-if</th>
            <th className="text-right">Change</th>
          </tr>
        </thead>
        <tbody>
          {totals.rows.map((row) => {
            const changed = Math.abs(row.change) >= 0.005;
            return (
              <tr className={changed ? 'bg-warning/10' : undefined} key={row.fundCode}>
                <td>
                  <div>{row.fundCode || 'No fund'}</div>
                  <div className="text-xs text-base-content/60">{row.fundDescription}</div>
                </td>
                <td className="text-right">{formatCurrency(row.current)}</td>
                <td className="text-right">{formatCurrency(row.whatIf)}</td>
                <td className="text-right">{signed(row.change)}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="font-bold">
            <td>Total</td>
            <td className="text-right">{formatCurrency(totals.current)}</td>
            <td className="text-right">{formatCurrency(totals.whatIf)}</td>
            <td className="text-right">{signed(change)}</td>
          </tr>
        </tfoot>
      </table>
      {totals.missingRateCount > 0 ? (
        <p className="mt-3 text-sm text-warning">
          {totals.missingRateCount === 1
            ? '1 person has no benefit rate for their job code; only their salary is counted.'
            : `${totals.missingRateCount} people have no benefit rate for their job code; only their salary is counted.`}
        </p>
      ) : null}
      {totals.unbalancedCount > 0 ? (
        <p className="mt-2 text-sm text-warning">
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
