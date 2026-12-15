import { ExpenditureCategoryLabel } from '@/components/project/ExpenditureCategoryLabel.tsx';
import { PlusIcon } from '@heroicons/react/24/outline';
import { useQuery } from '@tanstack/react-query';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  ExpenseEditor,
  type ExpenseEditorHandle,
} from '@/components/projections/ExpenseEditor.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as formatCurrency } from '@/components/projections/projectionFormatting.ts';
import { getProjectionForecastWindow } from '@/lib/piProjection.ts';
import {
  addProjectionExpense,
  editProjectionExpense,
  manualExpenseCategories,
  removeProjectionExpense,
  type ExpenseOperation,
  type ExpenseOperationResult,
} from '@/lib/projectionExpenses.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import type {
  PendingExpenseEditor,
  ProjectionSession,
} from '@/lib/projectionWorkspace.ts';
import {
  projectionLookupsQueryOptions,
  type ProjectionDraft,
} from '@/queries/projections.ts';

export interface SetupExpensesStepHandle {
  read: () => PendingExpenseEditor | null;
}

/** Setup-only list of large one-time costs the spending average will not predict. */
export function SetupExpensesStep<T extends ProjectionDraft>({
  onOperation,
  ref,
  session,
}: {
  onOperation: (operation: ExpenseOperation) => ExpenseOperationResult<T>;
  ref?: Ref<SetupExpensesStepHandle>;
  session: ProjectionSession<T>;
}) {
  const { draft } = session;
  const sources = draft.content.fundingSources;
  const [editing, setEditing] = useState<{
    id: number | 'new';
    sourceId: number | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<ExpenseEditorHandle>(null);
  const lookup = useQuery(projectionLookupsQueryOptions());
  const items = sources.flatMap((source) =>
    source.expenses
      .filter(({ kind }) => kind === 'OneTime')
      .map((expense) => ({ expense, source }))
  );
  const editingSource = sources.find(({ id }) => id === editing?.sourceId);
  const expense =
    editing && editing.id !== 'new'
      ? editingSource?.expenses.find(({ id }) => id === editing.id)
      : undefined;
  useImperativeHandle(ref, () => ({
    read: () => editorRef.current?.read() ?? null,
  }));
  function apply(operation: ExpenseOperation) {
    const result = onOperation(operation);
    setError(result.ok ? null : result.error);
    return result;
  }
  if (!sources.length) {
    return <p>Choose a funding source first, then come back to this step.</p>;
  }
  return (
    <div>
      {items.length === 0 ? (
        <p className="rounded-lg border border-main-border p-4">
          Nothing added. If you don&apos;t expect any large one-time costs,
          continue to the next step.
        </p>
      ) : (
        <ul className="grid gap-3">
          {items.map(({ expense: item, source }) => (
            <li
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-main-border p-4"
              key={`${source.id}:${item.id}`}
            >
              <div className="min-w-0">
                <h3 className="text-base font-semibold">{item.description}</h3>
                <p className="mt-1 text-sm text-base-content/85">
                  {formatCurrency(item.amount)} in{' '}
                  {fundingMonthLabel(item.startMonth.slice(0, 7))} ·{' '}
                  <ExpenditureCategoryLabel
                    category={item.expenditureCategory}
                  />
                </p>
                <p className="text-sm text-base-content/70">
                  Charged to {sourceLabel(source)}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  aria-label={`Edit ${item.description}`}
                  className="btn btn-sm"
                  onClick={() =>
                    setEditing({ id: item.id, sourceId: source.id })
                  }
                  type="button"
                >
                  Edit
                </button>
                <button
                  aria-label={`Remove ${item.description}`}
                  className="btn btn-sm btn-ghost"
                  onClick={() =>
                    apply((current) =>
                      removeProjectionExpense(current, source.id, item.id)
                    )
                  }
                  type="button"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <button
        className="btn mt-4"
        onClick={() =>
          setEditing({
            id: 'new',
            sourceId: sources.length === 1 ? sources[0].id : null,
          })
        }
        type="button"
      >
        <PlusIcon aria-hidden="true" className="size-5" />
        Add a large expense
      </button>
      {error && (
        <p className="mt-4 text-error" role="alert">
          {error}
        </p>
      )}
      {editing && (editing.id === 'new' || expense) && (
        <ExpenseEditor
          categories={manualExpenseCategories(
            lookup.data?.expenditureCategories ?? [],
            sources
          )}
          expense={expense}
          forecastWindow={getProjectionForecastWindow(draft)}
          key={`${editing.sourceId ?? 'all'}:${editing.id}`}
          lookupFailed={lookup.isError}
          onApply={(inputs, sourceId) =>
            apply((current) =>
              editing.id === 'new'
                ? addProjectionExpense(current, sourceId, inputs)
                : editProjectionExpense(current, sourceId, editing.id, inputs)
            )
          }
          onClose={() => setEditing(null)}
          oneTimeOnly
          onRetryCategories={() => {
            void lookup.refetch();
          }}
          ref={editorRef}
          source={editingSource}
          sources={sources}
        />
      )}
    </div>
  );
}
