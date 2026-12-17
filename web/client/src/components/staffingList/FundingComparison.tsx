import { useMemo } from 'react';
import {
  Bars3Icon,
  BuildingLibraryIcon,
  ExclamationTriangleIcon,
  ScaleIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import { ExportDataButton } from '@/components/ExportDataButton.tsx';
import {
  formatSignedDollars,
  formatWholeDollars,
  TotalsNotes,
} from '@/components/staffingList/FundTotalsPanel.tsx';
import { SummaryCell } from '@/components/staffingList/SummaryStrip.tsx';
import {
  APPROPRIATION_ACCOUNTS,
  FUNDING_COMPARISON_EXPORT_COLUMNS,
  fundingComparison,
} from '@/lib/staffingFundingComparison.ts';
import {
  fundTotals,
  type LineFilters,
  type StaffingPosition,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import {
  useDepartmentBalanceOptions,
  useDepartmentBalancesQuery,
} from '@/queries/departmentBalances.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

interface FundingComparisonProps {
  departments: string[];
  filters: LineFilters;
  positions: StaffingPosition[];
  state: WhatIfState;
}

function Balance({ value }: { value: number }) {
  return (
    <span className={value < -0.5 ? 'text-error' : undefined}>
      {formatWholeDollars(value)}
    </span>
  );
}

export function FundingComparison({
  departments,
  filters,
  positions,
  state,
}: FundingComparisonProps) {
  // Newest loaded period first, so the current open month counts.
  const periods = useDepartmentBalanceOptions('Period', {});
  const periodName = periods.data?.[0]?.code;
  const balances = useDepartmentBalancesQuery({
    accounts: APPROPRIATION_ACCOUNTS,
    dimensions: ['Fund'],
    financialDepartments: departments,
    periodName,
    // Appropriations follow the same filters as the personnel side; empty ones are left off.
    ...(Object.fromEntries(
      Object.entries(filters).filter(([, codes]) => codes.length > 0)
    ) as Partial<LineFilters>),
  });

  // Appropriations cover only the selected departments, so outside lines never count here.
  const totals = useMemo(
    () => fundTotals(positions, { filters, includeOutside: false, state }),
    [filters, positions, state]
  );
  const comparison = useMemo(
    () => fundingComparison(totals, balances.data ?? []),
    [totals, balances.data]
  );

  if (periods.data?.length === 0) {
    return (
      <div className="alert alert-info alert-soft" role="status">
        No GL balances are loaded yet.
      </div>
    );
  }
  if (periods.isError || balances.isError) {
    return (
      <div className="alert alert-error alert-soft" role="alert">
        We could not load appropriations. Try again in a moment.
      </div>
    );
  }
  if (!balances.data) {
    return (
      <div
        className="flex items-center gap-3 py-6 text-base-content/70"
        role="status"
      >
        <span
          aria-hidden="true"
          className="loading loading-spinner loading-sm"
        />
        Loading appropriations…
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section
        aria-label="Funding summary"
        className="rounded-md border border-main-border bg-base-200 px-6 py-4"
      >
        <dl className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
          <SummaryCell
            Icon={Bars3Icon}
            label="Funds"
            value={comparison.rows.length}
          />
          <SummaryCell
            Icon={BuildingLibraryIcon}
            label="Appropriations ongoing"
            tooltip={tooltipDefinitions.staffingAppropriationsOngoing}
            value={formatWholeDollars(comparison.appropriations)}
          />
          <SummaryCell
            Icon={UsersIcon}
            label="Personnel commitments"
            value={formatWholeDollars(comparison.whatIf)}
          />
          <SummaryCell
            Icon={ScaleIcon}
            label="Staffing balance"
            value={<Balance value={comparison.staffingBalance} />}
          />
          <SummaryCell
            Icon={ExclamationTriangleIcon}
            label="Funds over"
            value={`${comparison.fundsOver} of ${comparison.rows.length}`}
          />
        </dl>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-sans font-bold">Totals by fund</h2>
            <p className="mt-1 text-sm text-base-content/70">
              Selected departments only · Appropriations as of {periodName}
            </p>
          </div>
          <ExportDataButton
            columns={FUNDING_COMPARISON_EXPORT_COLUMNS}
            data={comparison.rows}
            filename="staffing-funding-comparison.csv"
            label="Export funds"
          />
        </div>

        <div className="overflow-x-auto">
          <table
            aria-label="Funding comparison by fund"
            className="table walter-table"
          >
            <thead>
              <tr>
                <th className="text-left" scope="col">
                  Fund
                </th>
                <th className="text-right" scope="col">
                  <TooltipLabel
                    label="Appropriations ongoing"
                    placement="bottom"
                    tooltip={tooltipDefinitions.staffingAppropriationsOngoing}
                  />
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
                <th className="text-right" scope="col">
                  Staffing balance
                </th>
              </tr>
            </thead>
            <tbody>
              {comparison.rows.map((row) => (
                <tr key={row.fundCode}>
                  <th className="text-left font-normal" scope="row">
                    <div>{row.fundCode || 'No fund'}</div>
                    <div className="text-sm text-base-content/70">
                      {row.fundDescription}
                    </div>
                  </th>
                  <td className="text-right font-semibold tabular-nums">
                    {formatWholeDollars(row.appropriations)}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatWholeDollars(row.current)}
                  </td>
                  <td className="text-right font-semibold tabular-nums">
                    {formatWholeDollars(row.whatIf)}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatSignedDollars(row.change)}
                  </td>
                  <td className="text-right font-semibold tabular-nums">
                    <Balance value={row.staffingBalance} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="totaltr">
                <th className="text-left font-semibold" scope="row">
                  All funds
                </th>
                <td className="text-right font-semibold tabular-nums">
                  {formatWholeDollars(comparison.appropriations)}
                </td>
                <td className="text-right tabular-nums">
                  {formatWholeDollars(comparison.current)}
                </td>
                <td className="text-right font-semibold tabular-nums">
                  {formatWholeDollars(comparison.whatIf)}
                </td>
                <td className="text-right tabular-nums">
                  {formatSignedDollars(comparison.change)}
                </td>
                <td className="text-right font-semibold tabular-nums">
                  <Balance value={comparison.staffingBalance} />
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <TotalsNotes totals={totals} />
      </section>
    </div>
  );
}
