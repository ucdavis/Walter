import type { CsvColumn } from '@/lib/csv.ts';
import type { FundTotalRow, FundTotals } from '@/lib/staffingList.ts';
import type { DepartmentBalanceRow } from '@/queries/departmentBalances.ts';

/** GL accounts summed into "Appropriations ongoing". */
export const APPROPRIATION_ACCOUNTS = ['775B00', '775B05'];

export interface FundingComparisonRow extends FundTotalRow {
  appropriations: number;
  /** Appropriations minus what-if cost; negative means staffing costs more than the fund gets. */
  staffingBalance: number;
}

export interface FundingComparison {
  appropriations: number;
  change: number;
  current: number;
  fundsOver: number;
  rows: FundingComparisonRow[];
  staffingBalance: number;
  whatIf: number;
}

const sum = (
  rows: FundingComparisonRow[],
  pick: (row: FundingComparisonRow) => number
) => rows.reduce((total, row) => total + pick(row), 0);

/** Lines up each fund's appropriations with its personnel cost; funds from either side are listed. */
export function fundingComparison(
  totals: FundTotals,
  balances: DepartmentBalanceRow[]
): FundingComparison {
  const byFund = new Map<string, FundingComparisonRow>(
    totals.rows.map((row) => [
      row.fundCode,
      { ...row, appropriations: 0, staffingBalance: 0 },
    ])
  );
  for (const balance of balances) {
    const code = balance.fund ?? '';
    const row = byFund.get(code) ?? {
      appropriations: 0,
      change: 0,
      current: 0,
      fundCode: code,
      fundDescription: balance.fundDesc ?? null,
      staffingBalance: 0,
      whatIf: 0,
    };
    row.appropriations += balance.endingBalance;
    byFund.set(code, row);
  }

  const rows = [...byFund.values()]
    .map((row) => ({
      ...row,
      staffingBalance: row.appropriations - row.whatIf,
    }))
    .sort(
      (a, b) =>
        Number(a.fundCode === '') - Number(b.fundCode === '') ||
        a.fundCode.localeCompare(b.fundCode)
    );

  return {
    appropriations: sum(rows, (r) => r.appropriations),
    change: sum(rows, (r) => r.change),
    current: sum(rows, (r) => r.current),
    fundsOver: rows.filter((r) => r.staffingBalance < -0.5).length,
    rows,
    staffingBalance: sum(rows, (r) => r.staffingBalance),
    whatIf: sum(rows, (r) => r.whatIf),
  };
}

export const FUNDING_COMPARISON_EXPORT_COLUMNS: CsvColumn<FundingComparisonRow>[] =
  [
    { header: 'Fund', key: 'fundCode' },
    { header: 'Fund Name', key: 'fundDescription' },
    {
      format: 'currency',
      header: 'Appropriations Ongoing',
      key: 'appropriations',
    },
    { format: 'currency', header: 'Current', key: 'current' },
    { format: 'currency', header: 'What-if', key: 'whatIf' },
    { format: 'currency', header: 'Change in Cost', key: 'change' },
    { format: 'currency', header: 'Staffing Balance', key: 'staffingBalance' },
  ];
