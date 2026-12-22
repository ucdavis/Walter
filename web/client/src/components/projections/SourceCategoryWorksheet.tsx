import {
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from 'react';
import { InformationCircleIcon } from '@heroicons/react/24/outline';
import { projectExpenditureCategoryColor } from '@/components/project/projectChartColors.ts';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/shared/DataTable.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { getSourceForecastWindow } from '@/lib/piProjection.ts';
import {
  buildSourceFundingBalance,
  type SourceCategoryBalance,
} from '@/lib/projectionFundingBalances.ts';
import type { SourceOutlook } from '@/lib/projectionOutlook.ts';
import type { ProjectionResults } from '@/lib/projectionWorkspace.ts';

function Amount({
  balance = false,
  value,
}: {
  balance?: boolean;
  value: number | null;
}) {
  return (
    <span
      className={`block text-right whitespace-nowrap tabular-nums ${balance && value !== null && value < 0 ? 'font-semibold text-error' : ''}`}
    >
      {value === null ? '—' : money(value)}
    </span>
  );
}

export interface SourceCategoryWorksheetHandle {
  focusBalances: () => void;
}

export function SourceCategoryWorksheet({
  outlook,
  ref,
  results,
}: {
  outlook: SourceOutlook;
  ref?: Ref<SourceCategoryWorksheetHandle>;
  results: ProjectionResults;
}) {
  const [mode, setMode] = useState<'costs' | 'balances'>('costs');
  const [expanded, setExpanded] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useImperativeHandle(ref, () => ({
    focusBalances: () => {
      setMode('balances');
      headingRef.current?.focus({ preventScroll: true });
      headingRef.current?.scrollIntoView({ block: 'start' });
    },
  }));
  const balance = buildSourceFundingBalance(outlook.source, results.rows);
  const categorical = balance.basis === 'categories';
  const balances = categorical && mode === 'balances';
  const window = getSourceForecastWindow(
    outlook.source,
    results.forecastWindow
  );
  const months: string[] = [];
  const date = new Date(`${results.forecastWindow.startMonth}-01T00:00:00Z`);
  while (date.toISOString().slice(0, 7) <= results.forecastWindow.endMonth) {
    months.push(date.toISOString().slice(0, 7));
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  const rowsByCategory = new Map<
    string,
    Map<string, ProjectionResults['rows'][number]>
  >();
  for (const row of results.rows) {
    if (row.fundingSourceId !== outlook.source.id) {
      continue;
    }
    const rows = rowsByCategory.get(row.expenditureCategory) ?? new Map();
    rows.set(row.month, row);
    rowsByCategory.set(row.expenditureCategory, rows);
  }
  const totals = new Map(outlook.months.map((month) => [month.month, month]));
  const expenses = balance.categories.reduce(
    (sum, row) => sum + row.expenses,
    0
  );
  const commitments = balance.categories.reduce(
    (sum, row) => sum + row.commitments,
    0
  );
  const columns: ColumnDef<SourceCategoryBalance>[] = [
    {
      cell: ({ row: { original: row } }) => (
        <div className="min-w-28 max-w-32 whitespace-normal break-words sm:min-w-44 sm:max-w-60">
          <span className="font-medium">
            {row.isBalanceAdjustment
              ? outlook.source.plannedBudgetMode === 'GeneralPool'
                ? 'Initial planned funding and adjustments'
                : 'Planning balance adjustment'
              : row.expenditureCategory}
          </span>
          {categorical && !row.hasBudget && !row.isBalanceAdjustment && (
            <span className="mt-1 block text-xs text-base-content/70">
              No budget recorded
            </span>
          )}
        </div>
      ),
      footer: 'Source overall',
      header: 'Category',
      id: 'category',
      size: 240,
    },
    ...(categorical
      ? [
          {
            cell: ({ row: { original: row } }) => (
              <Amount
                value={
                  row.hasBudget || row.isBalanceAdjustment
                    ? row.revisedAvailable + row.expenses + row.commitments
                    : null
                }
              />
            ),
            footer: () => (
              <Amount
                value={outlook.planningBalance + expenses + commitments}
              />
            ),
            header: 'Budget',
            id: 'budget',
            size: 115,
          } satisfies ColumnDef<SourceCategoryBalance>,
          {
            cell: ({ row: { original: row } }) => (
              <Amount
                value={
                  row.hasBudget || row.isBalanceAdjustment ? row.expenses : null
                }
              />
            ),
            footer: () => <Amount value={expenses} />,
            header: 'Expenses',
            id: 'expenses',
            size: 115,
          } satisfies ColumnDef<SourceCategoryBalance>,
          {
            cell: ({ row: { original: row } }) => (
              <Amount
                value={
                  row.hasBudget || row.isBalanceAdjustment
                    ? row.commitments
                    : null
                }
              />
            ),
            footer: () => <Amount value={commitments} />,
            header: 'Commitments',
            id: 'commitments',
            size: 125,
          } satisfies ColumnDef<SourceCategoryBalance>,
          {
            cell: ({ row: { original: row } }) => (
              <Amount
                balance
                value={
                  row.hasBudget || row.isBalanceAdjustment
                    ? row.revisedAvailable
                    : null
                }
              />
            ),
            footer: () => <Amount balance value={outlook.planningBalance} />,
            header: 'Current balance',
            id: 'starting',
            size: 135,
          } satisfies ColumnDef<SourceCategoryBalance>,
        ]
      : []),
    ...months.map(
      (month): ColumnDef<SourceCategoryBalance> => ({
        cell: ({ row: { original: category } }) => {
          const row = rowsByCategory
            .get(category.expenditureCategory)
            ?.get(month);
          // Never carry a later snapshot balance backward into earlier plan months.
          const eligible = month >= window.startMonth && totals.has(month);
          const value = !eligible
            ? null
            : balances
              ? !category.hasBudget &&
                !category.isBalanceAdjustment &&
                (!row || row.remaining === 0)
                ? null
                : (row?.remaining ?? category.revisedAvailable)
              : (row?.projectedAmount ?? 0);
          return <Amount balance={balances} value={value} />;
        },
        footer: () => (
          <>
            <Amount
              balance={balances}
              value={
                balances
                  ? (totals.get(month)?.remaining ?? null)
                  : (totals.get(month)?.forecast ?? null)
              }
            />
            {!categorical && (
              <span className="mt-1 block text-right text-xs whitespace-nowrap">
                Balance{' '}
                <Amount balance value={totals.get(month)?.remaining ?? null} />
              </span>
            )}
          </>
        ),
        header: fundingMonthLabel(month),
        id: month,
        size: 115,
      })
    ),
    {
      cell: ({ row }) => <Amount value={row.original.forecast} />,
      footer: () => <Amount value={outlook.forecast} />,
      header: 'Net forecast costs',
      id: 'forecast',
      size: 140,
    },
    ...(categorical
      ? [
          {
            cell: ({ row: { original: row } }) => (
              <Amount
                balance
                value={
                  !row.hasBudget &&
                  !row.isBalanceAdjustment &&
                  row.endRemaining === 0
                    ? null
                    : row.endRemaining
                }
              />
            ),
            footer: () => <Amount balance value={outlook.endBalance} />,
            header: 'Ending balance',
            id: 'ending',
            size: 135,
          } satisfies ColumnDef<SourceCategoryBalance>,
        ]
      : []),
  ];
  return (
    <section aria-label="Category and month worksheet" className="space-y-3">
      <h3 className="scroll-mt-24 font-semibold" ref={headingRef} tabIndex={-1}>
        Category and month worksheet
      </h3>
      {outlook.outside || outlook.months.length === 0 ? (
        <p className="text-sm text-base-content">
          No category costs or monthly balances in this forecast period. This
          source’s saved funding remains available in the funding editor.
        </p>
      ) : (
        <>
          <div className="flex items-center gap-1.5 text-sm text-base-content">
            <p>
              {categorical
                ? 'Each category has its own budget.'
                : balance.basis === 'unknown'
                  ? 'Funding basis is unknown. Category restrictions cannot be determined.'
                  : 'All categories use the same funding balance.'}
            </p>
            {categorical && (
              <TooltipLabel
                asChild
                clickToOpen
                label={
                  <button
                    aria-label="About category budgets"
                    className="inline-flex shrink-0 rounded-sm hover:text-base-content focus-visible:outline-2 focus-visible:outline-primary"
                    type="button"
                  >
                    <InformationCircleIcon
                      aria-hidden="true"
                      className="size-4"
                    />
                  </button>
                }
                tooltip={tooltipDefinitions.projectionCategoryBudgets}
              />
            )}
          </div>
          <DataTable
            caption={`${outlook.label} category worksheet: ${balances ? 'Month-end balances' : 'Net forecast costs'}`}
            columns={columns}
            data={balance.categories}
            footerRowClassName="totaltr"
            getRowProps={({ original: row }) => ({
              style: row.isBalanceAdjustment
                ? undefined
                : ({
                    '--category-border-color': projectExpenditureCategoryColor(
                      row.expenditureCategory
                    ),
                  } as CSSProperties),
            })}
            globalFilter="none"
            onOverlayActiveChange={setExpanded}
            pagination="off"
            rowHeaderColumnId="category"
            tableClassName="expenditure-category-table [&_th]:align-top [&_thead_th]:text-right [&_th:first-child]:text-left [&_tr>:first-child]:w-32! [&_tr>:first-child]:min-w-32 [&_tr>:first-child]:max-w-32 sm:[&_tr>:first-child]:w-60! sm:[&_tr>:first-child]:max-w-60 [&_tr>:first-child]:sticky [&_tr>:first-child]:left-0 [&_tr>:first-child]:z-10 [&_tr>:first-child]:bg-base-100"
            tableLeadingActions={
              <div className="flex min-w-0 flex-wrap items-center gap-3">
                {expanded && (
                  <p className="w-full min-w-0 text-sm break-words">
                    <span className="font-semibold">{outlook.label}</span> ·
                    Category worksheet
                  </p>
                )}
                {categorical ? (
                  <div
                    aria-label="Worksheet values"
                    className="flex min-w-0 flex-wrap gap-1"
                    role="group"
                  >
                    <button
                      aria-pressed={!balances}
                      className={`btn btn-sm ${!balances ? 'btn-active' : ''}`}
                      onClick={() => setMode('costs')}
                      type="button"
                    >
                      Net forecast costs
                    </button>
                    <button
                      aria-pressed={balances}
                      className={`btn btn-sm ${balances ? 'btn-active' : ''}`}
                      onClick={() => setMode('balances')}
                      type="button"
                    >
                      Month-end balances
                    </button>
                  </div>
                ) : (
                  <span className="font-medium text-sm">
                    Net forecast costs
                  </span>
                )}
              </div>
            }
          />
          {!categorical && (
            <p className="text-sm">
              Source overall current balance{' '}
              <strong>{money(outlook.planningBalance)}</strong> · Ending balance{' '}
              <strong
                className={
                  outlook.endBalance !== null && outlook.endBalance < 0
                    ? 'text-error'
                    : ''
                }
              >
                {money(outlook.endBalance)}
              </strong>
            </p>
          )}
        </>
      )}
    </section>
  );
}
