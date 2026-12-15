import type { ProjectionForecastWindow } from '@/lib/piProjection.ts';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useStore } from '@tanstack/react-form';
import { useAppForm } from '@/shared/forms/formContext.tsx';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import { displayTaskNumber, sourceLabel } from '@/lib/projectionSources.ts';
import {
  computeExpenseForecast,
  getSourceForecastWindow,
} from '@/lib/piProjection.ts';
import {
  validateExpenseInputs,
  type ExpenseInputs,
} from '@/lib/projectionExpenses.ts';
import { formatProjectionCurrency as formatCurrency } from '@/components/projections/projectionFormatting.ts';
import type { PendingExpenseEditor } from '@/lib/projectionWorkspace.ts';
import type {
  ProjectionExpense,
  ProjectionFundingSource,
} from '@/queries/projections.ts';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { MonthPicker } from '@/shared/MonthPicker.tsx';
import { MultiSelectFilter } from '@/shared/MultiSelectFilter.tsx';
import { ExpenditureCategoryLabel } from '@/components/project/ExpenditureCategoryLabel.tsx';

export interface ExpenseEditorHandle {
  read: () => PendingExpenseEditor;
}

type EstimateAction = 'amount' | 'off' | 'restore';
type ApplyResult = { error: string; ok: false } | { ok: true };
type ExpenseEditorProps = {
  forecastWindow: ProjectionForecastWindow;
  onClose: () => void;
  ref?: Ref<ExpenseEditorHandle>;
} & (
  | {
      baselineAmount: number;
      category: string;
      hasCapturedAmount: boolean;
      historyMonths: number;
      mode: 'historical';
      monthlyAmount: number;
      onApply: (amount: number, action: EstimateAction) => ApplyResult;
      source: ProjectionFundingSource;
    }
  | {
      categories: string[];
      expense?: ProjectionExpense;
      lookupFailed: boolean;
      mode?: 'added';
      onApply: (inputs: ExpenseInputs, sourceId: number) => ApplyResult;
      oneTimeOnly?: boolean;
      onRetryCategories: () => void;
      source?: ProjectionFundingSource;
      sources: ProjectionFundingSource[];
    }
);

function defaultExpenseDates(
  source: ProjectionFundingSource | undefined,
  forecastWindow: ProjectionForecastWindow
) {
  const window = source
    ? getSourceForecastWindow(source, forecastWindow)
    : forecastWindow;
  return {
    end: source?.endDate?.slice(0, 7) ?? window.endMonth,
    start: [
      window.startMonth,
      source?.startDate?.slice(0, 7) ?? window.startMonth,
    ]
      .sort()
      .at(-1)!,
  };
}

export function ExpenseEditor(props: ExpenseEditorProps) {
  const { forecastWindow, onClose, ref, source: initialSource } = props;
  const historical = props.mode === 'historical' ? props : undefined;
  const added = props.mode !== 'historical' ? props : undefined;
  const expense = added?.expense;
  const categories = added?.categories ?? [];
  const oneTimeOnly = added?.oneTimeOnly ?? false;
  const sources = props.mode === 'historical' ? [props.source] : props.sources;
  const defaults = defaultExpenseDates(initialSource, forecastWindow);
  const nameRef = useRef<HTMLInputElement>(null);
  const chargeRef = useRef<HTMLSelectElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  const explicitStart = useRef(false);
  const explicitEnd = useRef(false);
  const [initial] = useState(() => ({
    amount: (historical?.monthlyAmount ?? expense?.amount)?.toFixed(2) ?? '',
    category: historical?.category ?? expense?.expenditureCategory ?? '',
    description: expense?.description ?? '',
    end: expense?.endMonth?.slice(0, 7) ?? defaults.end,
    endMode: expense?.endMonth ? ('fixed' as const) : ('source' as const),
    focusExpenseName: Boolean(initialSource || expense),
    kind: expense?.kind ?? (oneTimeOnly ? 'OneTime' : 'Monthly'),
    preciseAmount: historical?.monthlyAmount ?? expense?.amount ?? null,
    start: expense?.startMonth?.slice(0, 7) ?? defaults.start,
  }));
  const [error, setError] = useState<string | null>(null);
  const form = useAppForm({
    defaultValues: {
      amount: initial.amount,
      category: initial.category,
      description: initial.description,
      end: initial.end,
      endMode: initial.endMode as 'source' | 'fixed',
      estimateAction: 'amount' as EstimateAction,
      kind: initial.kind,
      sourceId: initialSource ? String(initialSource.id) : '',
      start: initial.start,
    },
    onSubmit: () => {
      if (validationMessage || !source) {
        return;
      }
      const result =
        props.mode === 'historical'
          ? props.onApply(inputs.amount, values.estimateAction)
          : props.onApply(inputs, source.id);
      if (result.ok) {
        onClose();
      } else {
        setError(result.error);
      }
    },
  });
  const formState = useStore(form.store, (state) => state);
  const values = formState.values;
  const source =
    expense || historical
      ? sources.find(({ id }) => id === initialSource?.id)
      : sources.find(({ id }) => String(id) === values.sourceId);
  const window = source
    ? getSourceForecastWindow(source, forecastWindow)
    : forecastWindow;
  const inputs: ExpenseInputs = {
    amount:
      historical && values.estimateAction === 'restore'
        ? historical.baselineAmount
        : historical && values.estimateAction === 'off'
          ? 0
          : values.amount === initial.amount && initial.preciseAmount !== null
            ? initial.preciseAmount
            : Number(values.amount),
    description: values.description,
    endMonth:
      values.kind === 'OneTime' || values.endMode === 'source'
        ? null
        : values.end
          ? `${values.end}-01`
          : '',
    expenditureCategory: values.category,
    kind: values.kind,
    startMonth: values.start ? `${values.start}-01` : '',
  };
  const amountError =
    !values.amount.trim() ||
    !/^-?\d+(\.\d{1,2})?$/.test(values.amount.trim()) ||
    !Number.isFinite(inputs.amount)
      ? 'Enter an amount, including zero or a negative amount, with up to two decimal places.'
      : null;
  const validationMessage = !source
    ? 'Choose a funding source to charge this expense to.'
    : (amountError ?? (historical ? null : validateExpenseInputs(inputs)));
  const amountMeta = formState.fieldMeta.amount;
  const showValidation =
    formState.submissionAttempts > 0 ||
    (amountError
      ? amountMeta?.isTouched || amountMeta?.isDirty
      : formState.isTouched || formState.isDirty);
  const visibleValidationMessage = showValidation ? validationMessage : null;
  const forecast =
    validationMessage || !source
      ? null
      : computeExpenseForecast(
          source,
          historical
            ? {
                amount: inputs.amount,
                endMonth: null,
                kind: 'Monthly',
                startMonth: null,
              }
            : inputs,
          forecastWindow
        );
  useImperativeHandle(ref, () => ({
    read: () => ({
      expenditureCategory: historical?.category ?? null,
      expenseId: expense?.id ?? null,
      fundingSourceId: source?.id ?? null,
      hasChanges: form.state.isDirty,
      kind: historical ? 'historicalExpense' : 'expense',
      validationMessage,
    }),
  }));
  return (
    <ProjectionDialog
      initialFocusRef={
        historical ? amountRef : initial.focusExpenseName ? nameRef : chargeRef
      }
      onClose={onClose}
      title={
        historical
          ? `Edit expense: ${historical.category}`
          : expense
            ? `Edit expense: ${expense.description}`
            : 'Add expense'
      }
      titleContent={
        historical ? (
          <>
            Edit expense:{' '}
            <ExpenditureCategoryLabel category={historical.category} />
          </>
        ) : undefined
      }
    >
      {(expense || historical) && source && (
        <p className="mt-2 text-sm text-base-content/85">
          <span className="font-medium">Charge to:</span> {sourceLabel(source)}
        </p>
      )}
      {(expense || historical) &&
        source &&
        (source.projectNumber || source.taskNumber) && (
          <p className="mt-1 text-sm text-base-content/85">
            {[
              source.projectNumber && `Project ${source.projectNumber}`,
              displayTaskNumber(source) && `Task ${source.taskNumber}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      <form
        className="space-y-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        {!expense && !historical && (
          <form.Field name="sourceId">
            {(field) => (
              <div>
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Charge to
                  <select
                    className="select select-bordered w-full"
                    onBlur={field.handleBlur}
                    onChange={(event) => {
                      const nextSource = sources.find(
                        ({ id }) => String(id) === event.target.value
                      );
                      const nextDates = defaultExpenseDates(
                        nextSource,
                        forecastWindow
                      );
                      field.handleChange(event.target.value);
                      // Source defaults follow the charge target until the user chooses explicit dates.
                      if (!explicitStart.current) {
                        form.setFieldValue('start', nextDates.start);
                      }
                      if (!explicitEnd.current) {
                        form.setFieldValue('end', nextDates.end);
                      }
                      setError(null);
                    }}
                    ref={chargeRef}
                    required
                    value={field.state.value}
                  >
                    <option value="">Choose a funding source</option>
                    {sources.map((item) => (
                      <option key={item.id} value={item.id}>
                        {sourceLabel(item)}
                      </option>
                    ))}
                  </select>
                </label>
                {source && (source.projectNumber || source.taskNumber) && (
                  <p className="mt-1 text-sm text-base-content/85">
                    {[
                      source.projectNumber && `Project ${source.projectNumber}`,
                      displayTaskNumber(source) && `Task ${source.taskNumber}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            )}
          </form.Field>
        )}
        {!historical && (
          <form.Field name="description">
            {(field) => (
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                Expense name
                <input
                  className="input input-bordered w-full"
                  onBlur={field.handleBlur}
                  onChange={(event) => field.handleChange(event.target.value)}
                  ref={nameRef}
                  value={field.state.value}
                />
              </label>
            )}
          </form.Field>
        )}
        <form.Field name="category">
          {(field) => (
            <div className="flex flex-col gap-1.5 text-sm font-medium">
              {historical ? (
                <label className="flex flex-col gap-1.5">
                  Category
                  <span className="relative">
                    <input
                      aria-label="Category"
                      className="input input-bordered w-full text-transparent"
                      readOnly
                      value={historical.category}
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex items-center px-3"
                    >
                      <ExpenditureCategoryLabel
                        category={historical.category}
                      />
                    </span>
                  </span>
                </label>
              ) : (
                <>
                  <span>Category</span>
                  <MultiSelectFilter
                    label="Category"
                    multiple={false}
                    onBlur={field.handleBlur}
                    onChange={(values) => field.handleChange(values[0] ?? '')}
                    options={categories.map((category) => ({
                      label: category,
                      value: category,
                    }))}
                    placeholder="Choose a category"
                    renderLabel={(category) => (
                      <ExpenditureCategoryLabel category={category} />
                    )}
                    selected={field.state.value ? [field.state.value] : []}
                  />
                </>
              )}
            </div>
          )}
        </form.Field>
        {historical && (
          <p className="text-sm text-base-content/85">
            {historical.hasCapturedAmount
              ? `Captured ${historical.historyMonths}-month average: ${formatCurrency(historical.baselineAmount)} per month.`
              : 'No costs captured in this window. The projected amount is $0.00 per month.'}
          </p>
        )}
        {added?.lookupFailed && (
          <p className="text-sm text-base-content/85">
            The category lookup is unavailable; captured categories are still
            listed.{' '}
            <button
              className="link"
              onClick={added.onRetryCategories}
              type="button"
            >
              Retry categories
            </button>
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {!oneTimeOnly && (
            <form.Field name="kind">
              {(field) => (
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  Frequency
                  {historical ? (
                    <input
                      className="input input-bordered w-full"
                      readOnly
                      value="Monthly"
                    />
                  ) : (
                    <select
                      className="select select-bordered w-full"
                      onChange={(event) =>
                        field.handleChange(
                          event.target.value as 'Monthly' | 'OneTime'
                        )
                      }
                      value={field.state.value}
                    >
                      <option value="Monthly">Monthly</option>
                      <option value="OneTime">One time</option>
                    </select>
                  )}
                </label>
              )}
            </form.Field>
          )}
          <form.Field name="amount">
            {(field) => (
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                {values.kind === 'Monthly' ? 'Monthly amount' : 'Amount'}
                <input
                  className="input input-bordered w-full"
                  inputMode="decimal"
                  onBlur={field.handleBlur}
                  onChange={(event) => {
                    field.handleChange(event.target.value);
                    if (historical) {
                      form.setFieldValue('estimateAction', 'amount');
                    }
                  }}
                  ref={amountRef}
                  value={field.state.value}
                />
              </label>
            )}
          </form.Field>
        </div>
        <p className="text-sm text-base-content/85">
          A negative amount reduces forecast costs. Zero is allowed.
        </p>
        {historical && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button
                className="btn btn-sm"
                onClick={() => {
                  form.setFieldValue(
                    'amount',
                    historical.baselineAmount.toFixed(2)
                  );
                  form.setFieldValue('estimateAction', 'restore');
                }}
                type="button"
              >
                Use historical average
              </button>
              <button
                className="btn btn-sm"
                onClick={() => {
                  form.setFieldValue('amount', '0.00');
                  form.setFieldValue('estimateAction', 'off');
                }}
                type="button"
              >
                Turn off estimate
              </button>
            </div>
            <p className="text-sm text-base-content/85">
              {values.estimateAction === 'restore'
                ? 'Applying will restore the selected historical average. Future history window changes will update this estimate.'
                : values.estimateAction === 'off'
                  ? 'This estimate will stay off when the history window changes.'
                  : 'A custom amount stays in place when the history window changes. Use historical average to restore the selected spending average.'}
            </p>
          </div>
        )}
        <form.Field name="start">
          {(field) => (
            <MonthPicker
              label={
                values.kind === 'Monthly' ? 'Start month' : 'Expense month'
              }
              onBlur={field.handleBlur}
              onChange={(month) => {
                explicitStart.current = true;
                field.handleChange(month);
              }}
              readOnly={Boolean(historical)}
              value={field.state.value}
            />
          )}
        </form.Field>
        {values.kind === 'Monthly' && (
          <>
            <form.Field name="endMode">
              {(field) => (
                <label className="flex flex-col gap-1.5 text-sm font-medium">
                  End condition
                  {historical ? (
                    <input
                      className="input input-bordered w-full"
                      readOnly
                      value={
                        source?.endDate
                          ? 'Through source end'
                          : 'Through forecast end'
                      }
                    />
                  ) : (
                    <select
                      className="select select-bordered w-full"
                      onChange={(event) =>
                        field.handleChange(
                          event.target.value as 'source' | 'fixed'
                        )
                      }
                      value={field.state.value}
                    >
                      <option value="source">
                        {source?.endDate
                          ? 'Through source end'
                          : 'Through forecast end'}
                      </option>
                      <option value="fixed">Specific end month</option>
                    </select>
                  )}
                </label>
              )}
            </form.Field>
            {values.endMode === 'fixed' ? (
              <form.Field name="end">
                {(field) => (
                  <MonthPicker
                    label="End month"
                    onBlur={field.handleBlur}
                    onChange={(month) => {
                      explicitEnd.current = true;
                      field.handleChange(month);
                    }}
                    value={field.state.value}
                  />
                )}
              </form.Field>
            ) : (
              <p className="text-sm text-base-content/85">
                {source?.endDate
                  ? `Through source end: ${source?.endDate}. This follows changes to the source end date.`
                  : `Through forecast end: ${fundingMonthLabel(window.endMonth)}. This follows the source's forecast period.`}
              </p>
            )}
          </>
        )}
        {forecast && (
          <p className="text-sm text-base-content/85">
            Forecast total: {formatCurrency(forecast.total)}
            {inputs.amount !== 0 && !forecast.hasEligibleDates
              ? '. These dates fall outside the source forecast period, so this expense adds no forecast cost.'
              : ''}
          </p>
        )}
        {(visibleValidationMessage || error) && (
          <p className="text-error" role="alert">
            {error ?? visibleValidationMessage}
          </p>
        )}
        <div className="modal-action border-t border-main-border pt-4">
          <button className="btn btn-ghost" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={Boolean(validationMessage)}
            type="submit"
          >
            {historical ? 'Apply changes' : 'Apply expense'}
          </button>
        </div>
      </form>
    </ProjectionDialog>
  );
}
