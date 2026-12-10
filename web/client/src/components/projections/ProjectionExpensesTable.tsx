import {
  ArrowUturnLeftIcon,
  PencilSquareIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { ExpenseSourceLink } from '@/components/projections/ExpenseSourceLink.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import {
  computeExpenseForecast,
  type ProjectionForecastWindow,
} from '@/lib/piProjection.ts';
import { getHistoricalExpenseRows } from '@/lib/projectionExpenses.ts';
import { projectExpenditureCategoryColor } from '@/components/project/projectChartColors.ts';
import type { ProjectionFundingSource } from '@/queries/projections.ts';

export function ProjectionExpensesTable({
  forecastWindow,
  historyMonths,
  onEdit,
  onEditHistorical,
  onRemove,
  onRestore,
  onSelectSource,
  sources,
}: {
  forecastWindow: ProjectionForecastWindow;
  historyMonths: number;
  onEdit: (sourceId: number, id: number) => void;
  onEditHistorical: (sourceId: number, category: string) => void;
  onRemove: (sourceId: number, id: number) => void;
  onRestore: (sourceId: number, category: string) => void;
  onSelectSource: (id: number) => void;
  sources: ProjectionFundingSource[];
}) {
  const historical = sources.flatMap((source) =>
    getHistoricalExpenseRows(source, historyMonths).map((row) => ({
      row,
      source,
    }))
  );
  const added = sources.flatMap((source) =>
    source.expenses.map((item) => ({ item, source }))
  );
  return (
    <div
      aria-label="Plan expenses"
      className="overflow-x-auto"
      role="region"
      tabIndex={0}
    >
      <table className="table walter-table projection-expenses-table text-sm [&_td]:align-top [&_th[scope=row]]:align-top">
        <colgroup>
          <col className="w-[32%]" />
          <col className="w-[20%]" />
          <col className="w-[14%]" />
          <col className="w-[10%]" />
          <col className="w-[10%]" />
          <col className="w-[14%]" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Expense</th>
            <th scope="col">Source</th>
            <th scope="col">Schedule</th>
            <th className="text-right" scope="col">
              Amount
            </th>
            <th className="text-right" scope="col">
              Plan total
            </th>
            <th className="text-right" scope="col">
              Actions
            </th>
          </tr>
        </thead>
        <tbody aria-label="Projected expenses">
          {historical.map(({ row, source }) => {
            const forecast = computeExpenseForecast(
              source,
              {
                amount: row.effectiveAmount,
                endMonth: null,
                kind: 'Monthly',
                startMonth: null,
              },
              forecastWindow
            );
            const firstMonth = forecast.months[0]?.month;
            const lastMonth = forecast.months.at(-1)?.month;
            return (
              <tr
                className="hover:bg-base-200/50"
                key={`${source.id}:${row.expenditureCategory}`}
              >
                <th
                  className="font-normal"
                  scope="row"
                  style={{
                    boxShadow: `inset 3px 0 0 ${projectExpenditureCategoryColor(row.expenditureCategory)}`,
                  }}
                >
                  <p className="font-semibold">{row.expenditureCategory}</p>
                  <p className="mt-1 text-sm text-base-content/85">
                    {source.runRates.some(
                      (rate) =>
                        rate.expenditureCategory === row.expenditureCategory &&
                        rate.historyMonths === historyMonths
                    )
                      ? `${historyMonths}-month average: ${money(row.baselineAmount)}`
                      : 'No costs captured in this window'}
                  </p>
                </th>
                <td>
                  {row.overrideAmount !== null && (
                    <span className="badge badge-soft badge-primary badge-sm">
                      Custom
                      {row.effectiveAmount === 0 ? ' · Off' : ''}
                    </span>
                  )}
                  <div className="mt-1">
                    <ExpenseSourceLink
                      onSelect={onSelectSource}
                      source={source}
                    />
                  </div>
                </td>
                <td className="text-sm whitespace-nowrap">
                  {firstMonth && lastMonth ? (
                    <>
                      <p>Monthly</p>
                      <p className="mt-0.5 text-base-content/85">
                        {fundingMonthLabel(firstMonth)} –{' '}
                        {fundingMonthLabel(lastMonth)}
                      </p>
                    </>
                  ) : (
                    <p className="text-base-content/85">
                      No active months in this plan
                    </p>
                  )}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums">
                  <span className="whitespace-nowrap">
                    {money(row.effectiveAmount)}
                  </span>
                  <span className="ml-1 text-xs text-base-content/70">/mo</span>
                </td>
                <td className="text-right font-semibold whitespace-nowrap tabular-nums">
                  <span className="whitespace-nowrap">
                    {money(forecast.total)}
                  </span>
                  {row.effectiveAmount !== 0 && !forecast.hasEligibleDates && (
                    <span className="mt-1 block text-xs font-normal text-base-content/70">
                      No eligible dates in the forecast period.
                    </span>
                  )}
                </td>
                <td>
                  <div className="flex flex-col items-end gap-1.5">
                    <button
                      aria-haspopup="dialog"
                      aria-label={`Edit expense ${row.expenditureCategory}`}
                      className="btn btn-sm shrink-0"
                      onClick={() =>
                        onEditHistorical(source.id, row.expenditureCategory)
                      }
                      type="button"
                    >
                      <PencilSquareIcon aria-hidden="true" className="size-4" />
                      Edit expense
                    </button>
                    {row.overrideAmount !== null && (
                      <button
                        aria-label={`Use historical average for ${row.expenditureCategory}`}
                        className="btn btn-ghost btn-sm h-auto min-h-8 max-w-full justify-end gap-1.5 px-2 py-1 text-right whitespace-normal"
                        onClick={() =>
                          onRestore(source.id, row.expenditureCategory)
                        }
                        type="button"
                      >
                        <ArrowUturnLeftIcon
                          aria-hidden="true"
                          className="size-4 shrink-0"
                        />
                        <span>Use historical average</span>
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
          {!historical.length && (
            <tr>
              <td colSpan={6}>
                No projected expense categories were captured for the selected
                funding sources.
              </td>
            </tr>
          )}
        </tbody>
        <tbody aria-label="Added expenses">
          {(['Monthly', 'OneTime'] as const).map((kind) => (
            <ExpenseRows
              forecastWindow={forecastWindow}
              key={kind}
              kind={kind}
              onEdit={onEdit}
              onRemove={onRemove}
              onSelectSource={onSelectSource}
              rows={added.filter(({ item }) => item.kind === kind)}
            />
          ))}
          {!added.length && (
            <tr>
              <td className="p-6 text-center" colSpan={6}>
                <h3 className="font-semibold">No added expenses</h3>
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function ExpenseRows({
  forecastWindow,
  kind,
  onEdit,
  onRemove,
  onSelectSource,
  rows,
}: {
  forecastWindow: ProjectionForecastWindow;
  kind: 'Monthly' | 'OneTime';
  onEdit: (sourceId: number, id: number) => void;
  onRemove: (sourceId: number, id: number) => void;
  onSelectSource: (id: number) => void;
  rows: {
    item: ProjectionFundingSource['expenses'][number];
    source: ProjectionFundingSource;
  }[];
}) {
  if (!rows.length) {
    return null;
  }
  return (
    <>
      <tr className="bg-base-200">
        <th colSpan={6} scope="rowgroup">
          {kind === 'Monthly' ? 'Added monthly expenses' : 'One-time expenses'}
        </th>
      </tr>
      {rows.map(({ item, source }) => {
        const forecast = computeExpenseForecast(source, item, forecastWindow);
        const firstMonth = forecast.months[0]?.month;
        const lastMonth = forecast.months.at(-1)?.month;
        return (
          <tr className="hover:bg-base-200/50" key={`${source.id}:${item.id}`}>
            <th
              className="font-normal"
              scope="row"
              style={{
                boxShadow: `inset 3px 0 0 ${projectExpenditureCategoryColor(item.expenditureCategory)}`,
              }}
            >
              <p className="font-semibold">{item.description}</p>
              <p className="mt-1 text-sm text-base-content/85">
                {item.expenditureCategory}
              </p>
            </th>
            <td>
              <span className="badge badge-soft badge-primary badge-sm">
                Planned
              </span>
              <div className="mt-1">
                <ExpenseSourceLink onSelect={onSelectSource} source={source} />
              </div>
            </td>
            <td className="text-sm whitespace-nowrap">
              <p>{kind === 'Monthly' ? 'Monthly' : 'One time'}</p>
              <p className="mt-0.5 text-base-content/85">
                {kind === 'OneTime'
                  ? fundingMonthLabel(item.startMonth.slice(0, 7))
                  : firstMonth && lastMonth
                    ? `${fundingMonthLabel(firstMonth)} – ${fundingMonthLabel(lastMonth)}`
                    : 'No active months in this plan'}
              </p>
            </td>
            <td className="text-right whitespace-nowrap tabular-nums">
              <span className="whitespace-nowrap">{money(item.amount)}</span>
              {kind === 'Monthly' && (
                <span className="ml-1 text-xs text-base-content/70">/mo</span>
              )}
            </td>
            <td className="text-right font-semibold whitespace-nowrap tabular-nums">
              <span className="whitespace-nowrap">{money(forecast.total)}</span>
              {item.amount !== 0 && !forecast.hasEligibleDates && (
                <span className="mt-1 block text-xs font-normal text-base-content/70">
                  No eligible dates in the forecast period.
                </span>
              )}
            </td>
            <td>
              <div className="flex flex-col items-end gap-1.5">
                <button
                  aria-label={`Edit expense ${item.description}`}
                  className="btn btn-sm"
                  onClick={() => onEdit(source.id, item.id)}
                  type="button"
                >
                  <PencilSquareIcon aria-hidden="true" className="size-4" />
                  Edit expense
                </button>
                <button
                  aria-label={`Remove expense ${item.description}`}
                  className="btn btn-ghost btn-sm btn-square"
                  onClick={() => onRemove(source.id, item.id)}
                  type="button"
                >
                  <TrashIcon aria-hidden="true" className="size-4" />
                </button>
              </div>
            </td>
          </tr>
        );
      })}
    </>
  );
}
