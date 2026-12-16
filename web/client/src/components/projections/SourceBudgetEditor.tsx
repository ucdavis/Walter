import { useEffect, useId, useState, type CSSProperties } from 'react';
import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { projectExpenditureCategoryColor } from '@/components/project/projectChartColors.ts';

const formatCurrency = new Intl.NumberFormat('en-US', {
  currency: 'USD',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
  style: 'currency',
}).format;

export interface BudgetEditorRow {
  category: string;
  initial: number;
  initialRecorded?: boolean;
  remaining: number | null;
  revised: number;
}

const cents = (value: number) => Math.round(value * 100) / 100;

function parseAmount(text: string) {
  const value = text.trim() ? Number(text) : Number.NaN;
  return Number.isFinite(value) && cents(value) === value ? value : null;
}

function BudgetDifference({ amount, id }: { amount: number; id?: string }) {
  if (amount === 0) {
    return null;
  }
  return (
    <span className="text-sm whitespace-nowrap text-base-content/70" id={id}>
      <span className="sr-only">
        {amount < 0 ? 'Decrease' : 'Increase'} from original budget:
      </span>{' '}
      {amount < 0
        ? `(${formatCurrency(Math.abs(amount))})`
        : `+${formatCurrency(amount)}`}
    </span>
  );
}

export function SourceBudgetEditor({
  initialPlanned,
  onErrorChange,
  onReset,
  onSet,
  rows,
}: {
  initialPlanned: boolean;
  onErrorChange: (error: string | null) => void;
  onReset: () => void;
  onSet: (category: string, amount: number) => void;
  rows: BudgetEditorRow[];
}) {
  const id = useId();
  const initialSum = cents(rows.reduce((total, row) => total + row.initial, 0));
  const sum = cents(rows.reduce((total, row) => total + row.revised, 0));
  const [total, setTotal] = useState(sum.toFixed(2));
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const totalAmount = parseAmount(total);
  const difference = totalAmount === null ? 0 : cents(sum - totalAmount);
  const error =
    totalAmount === null ||
    Object.values(drafts).some((text) => parseAmount(text) === null)
      ? 'Enter amounts with at most two decimal places.'
      : difference !== 0
        ? `Categories add up to ${formatCurrency(sum)}, ${formatCurrency(Math.abs(difference))} ${difference > 0 ? 'over' : 'under'} the project total.`
        : null;
  useEffect(() => {
    onErrorChange(error);
    return () => onErrorChange(null);
  }, [error, onErrorChange]);
  return (
    <section aria-label="Edit category budget" className="space-y-3">
      <h3 className="font-semibold">Category budget</h3>
      <p className="text-sm text-base-content/70">
        Enter the project total and the budget for each category. Move money
        between categories by changing their amounts; they must add up to the
        total. Changes are compared with the original budget.
      </p>
      <label className="flex flex-col gap-2 text-sm sm:max-w-xs">
        Project total
        <input
          className="input input-bordered w-full"
          inputMode="decimal"
          onChange={(event) => setTotal(event.target.value)}
          value={total}
        />
      </label>
      <div
        aria-label="Category budget amounts"
        className="overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <table
          aria-label="Category budgets"
          className="walter-table source-budget-table expenditure-category-table tabular-nums"
        >
          <thead className="bg-base-200">
            <tr>
              <th className="text-left" scope="col">
                Category
              </th>
              <th className="text-right" scope="col">
                {initialPlanned ? 'Initial planned funding' : 'Budget'}
              </th>
              <th className="text-right" scope="col">
                New budget
              </th>
              <th className="text-right" scope="col">
                Forecast remaining
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const change = cents(row.revised - row.initial);
              const valid =
                drafts[row.category] === undefined ||
                parseAmount(drafts[row.category]) !== null;
              const differenceId =
                valid && change !== 0 ? `${id}-difference-${index}` : undefined;
              return (
                <tr
                  key={row.category}
                  style={
                    {
                      '--category-border-color':
                        projectExpenditureCategoryColor(row.category),
                    } as CSSProperties
                  }
                >
                  <th className="text-left" scope="row">
                    <span className="font-medium">{row.category}</span>
                  </th>
                  <td className="text-right whitespace-nowrap">
                    {row.initialRecorded === false
                      ? '—'
                      : formatCurrency(row.initial)}
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-3">
                      {valid && (
                        <BudgetDifference amount={change} id={differenceId} />
                      )}
                      <input
                        aria-describedby={differenceId}
                        aria-label={`Budget for ${row.category}`}
                        className="input w-36 shrink-0 text-right"
                        inputMode="decimal"
                        onChange={(event) => {
                          const text = event.target.value;
                          setDrafts((current) => ({
                            ...current,
                            [row.category]: text,
                          }));
                          const amount = parseAmount(text);
                          if (amount !== null) {
                            onSet(row.category, amount);
                          }
                        }}
                        value={drafts[row.category] ?? row.revised.toFixed(2)}
                      />
                    </div>
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <span
                      className={
                        row.remaining !== null && row.remaining < 0
                          ? 'font-semibold text-error'
                          : undefined
                      }
                    >
                      {row.remaining === null
                        ? '—'
                        : formatCurrency(row.remaining)}
                    </span>
                  </td>
                </tr>
              );
            })}
            <tr className="totaltr">
              <th className="text-left" scope="row">
                Categories total
              </th>
              <td className="text-right whitespace-nowrap">
                {formatCurrency(initialSum)}
              </td>
              <td className="text-right font-semibold whitespace-nowrap">
                <div className="flex items-center justify-end gap-3">
                  <BudgetDifference amount={cents(sum - initialSum)} />
                  <span
                    className={`w-36 shrink-0 px-3 ${difference !== 0 ? 'text-error' : ''}`}
                  >
                    {formatCurrency(sum)}
                  </span>
                </div>
              </td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="btn btn-ghost btn-sm"
          onClick={onReset}
          type="button"
        >
          <ArrowPathIcon aria-hidden="true" className="size-4" />
          Reset budget changes
        </button>
      </div>
    </section>
  );
}
