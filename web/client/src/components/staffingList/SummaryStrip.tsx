import type { ReactNode } from 'react';
import type { summarizePositions } from '@/lib/staffingListView.ts';
import { formatWholeDollars } from '@/components/staffingList/FundTotalsPanel.tsx';

type Summary = ReturnType<typeof summarizePositions>;

function Cell({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-base-300 p-4 sm:border-l sm:first:border-l-0">
      <span className="text-xs text-base-content/70">{label}</span>
      <span className="text-2xl font-bold tabular-nums">{value}</span>
    </div>
  );
}

/** Totals over every position in the result, whatever the filters show. */
export function SummaryStrip({ summary }: { summary: Summary }) {
  return (
    <section
      aria-label="Summary"
      className="grid rounded-lg border border-base-300 bg-base-100 sm:grid-cols-5"
    >
      <Cell label="Positions" value={summary.positions} />
      <Cell label="Total FTE" value={summary.fte.toFixed(2)} />
      <Cell label="Annual salary" value={formatWholeDollars(summary.annualSalary)} />
      <Cell label="CBR" value={formatWholeDollars(summary.annualBenefits)} />
      <Cell label="Total cost" value={formatWholeDollars(summary.totalCost)} />
    </section>
  );
}
