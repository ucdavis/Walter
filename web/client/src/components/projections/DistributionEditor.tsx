import {
  PencilSquareIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react';
import { useStore } from '@tanstack/react-form';
import { useAppForm } from '@/shared/forms/formContext.tsx';
import { DatePicker } from '@/shared/DatePicker.tsx';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency } from '@/components/projections/projectionFormatting.ts';
import {
  allocationPercentText as percentText,
  allocationSchedulesEqual,
  getAllocationEditorSeed,
  retainAllocationOutsideRange,
  validateFundingReplacement,
  type AllocationRange,
} from '@/lib/projectionAllocations.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import type { PendingAllocationEditor } from '@/lib/projectionWorkspace.ts';
import type {
  ProjectionAppointment,
  ProjectionDraft,
  ProjectionFundingAllocation,
} from '@/queries/projections.ts';

type AllocationRow = { allocation: ProjectionFundingAllocation; id: string };
type InlineState = { hasChanges: boolean; validationMessage: string | null };
export interface DistributionEditorHandle {
  read: () => PendingAllocationEditor;
}

function intersectAllocation(
  allocation: ProjectionFundingAllocation,
  range: AllocationRange
) {
  const startDate =
    [allocation.startDate, range.startDate]
      .filter((value): value is string => value !== null)
      .sort()
      .at(-1) ?? null;
  const endDate =
    [allocation.endDate, range.endDate]
      .filter((value): value is string => value !== null)
      .sort()
      .at(0) ?? null;
  return startDate && endDate && startDate > endDate
    ? null
    : { ...allocation, endDate, startDate };
}
const displayDate = (value: string | null, fallback: string) =>
  value
    ? `${value.slice(5, 7)}/${value.slice(8, 10)}/${value.slice(2, 4)}`
    : fallback;

// Inspect date boundaries rather than adding shares from unrelated periods.
function assignedRange(
  appointment: ProjectionAppointment,
  allocations: ProjectionFundingAllocation[]
) {
  const start = appointment.startDate ?? '0001-01-01';
  const end = appointment.endDate ?? '9999-12-31';
  const boundaries = new Set([start]);
  for (const allocation of allocations) {
    if (
      allocation.startDate &&
      allocation.startDate >= start &&
      allocation.startDate <= end
    ) {
      boundaries.add(allocation.startDate);
    }
    if (
      allocation.endDate &&
      allocation.endDate >= start &&
      allocation.endDate < end
    ) {
      const next = new Date(`${allocation.endDate}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      boundaries.add(next.toISOString().slice(0, 10));
    }
  }
  const totals = [...boundaries].map((date) =>
    allocations.reduce(
      (total, allocation) =>
        (!allocation.startDate || allocation.startDate <= date) &&
        (!allocation.endDate || allocation.endDate >= date)
          ? total + allocation.percent
          : total,
      0
    )
  );
  return { max: Math.max(...totals), min: Math.min(...totals) };
}

export function DistributionEditor({
  anchorDate,
  appointment,
  month,
  onApply,
  onClose,
  plan,
  ref,
}: {
  anchorDate?: string | null;
  appointment: ProjectionAppointment;
  month?: string;
  onApply: (
    allocations: ProjectionFundingAllocation[]
  ) => { error: string; ok: false } | { ok: true };
  onClose: () => void;
  plan: ProjectionDraft;
  ref?: Ref<DistributionEditorHandle>;
}) {
  const [selection] = useState(() =>
    month ? getAllocationEditorSeed(appointment, month, anchorDate) : null
  );
  const [rows, setRows] = useState<AllocationRow[]>(() =>
    appointment.allocations.map((allocation) => ({
      allocation,
      id: crypto.randomUUID(),
    }))
  );
  const visibleRows = selection
    ? rows.flatMap((row) => {
        const allocation = intersectAllocation(row.allocation, selection.range);
        return allocation ? [{ ...row, allocation }] : [];
      })
    : rows;
  const [editing, setEditing] = useState<string | null>(() =>
    selection ? (visibleRows[0]?.id ?? 'new') : null
  );
  const [inlineState, setInlineState] = useState<InlineState>({
    hasChanges: false,
    validationMessage: null,
  });
  const [error, setError] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const sourceRef = useRef<HTMLSelectElement>(null);
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const inlineOpener = useRef<string | null>(null);
  useEffect(() => {
    if (editing === null && inlineOpener.current) {
      (rowRefs.current.get(inlineOpener.current) ?? addRef.current)?.focus();
      inlineOpener.current = null;
    }
  }, [editing]);
  const allocations = rows.map(({ allocation }) => allocation);
  const dirty = !allocationSchedulesEqual(allocations, appointment.allocations);
  const assigned = assignedRange(
    selection ? { ...appointment, ...selection.range } : appointment,
    allocations
  );
  const overAssigned = assigned.max > 1 + 1e-9;
  const underAssigned = assigned.min < 1 - 1e-9;
  const returnFocusTo = useCallback(
    () =>
      (month
        ? document.getElementById(`funding-${appointment.id}-${month}`)
        : null) ?? document.getElementById(`edit-funding-${appointment.id}`),
    [appointment.id, month]
  );
  const pending: PendingAllocationEditor = {
    appointmentId: appointment.id,
    hasChanges: dirty || inlineState.hasChanges,
    kind: 'allocation',
    validationMessage: inlineState.validationMessage,
  };
  useImperativeHandle(ref, () => ({ read: () => pending }));
  function closeInline(id: string) {
    inlineOpener.current = id;
    setEditing(null);
    setInlineState({ hasChanges: false, validationMessage: null });
  }
  const editor = (id: string) => (
    <AllocationRowEditor
      allocation={visibleRows.find((row) => row.id === id)?.allocation}
      appointment={appointment}
      defaultPercent={
        selection && assigned.max < 1
          ? Math.max(0, 1 - assigned.max)
          : undefined
      }
      defaultRange={selection?.range}
      key={id}
      onCancel={() => closeInline(id)}
      onSave={(allocation) => {
        setRows((current) =>
          id === 'new'
            ? [...current, { allocation, id: crypto.randomUUID() }]
            : current.flatMap((row) => {
                if (row.id !== id) {
                  return [row];
                }
                if (!selection) {
                  return [{ ...row, allocation }];
                }
                const original = intersectAllocation(
                  row.allocation,
                  selection.range
                )!;
                if (allocationSchedulesEqual([original], [allocation])) {
                  return [row];
                }
                // An inline month edit replaces this row only; retain its funding on both sides.
                const replacedRange = {
                  endDate:
                    allocation.endDate === null || original.endDate === null
                      ? null
                      : [allocation.endDate, original.endDate].sort().at(-1)!,
                  startDate:
                    allocation.startDate === null || original.startDate === null
                      ? null
                      : [allocation.startDate, original.startDate].sort()[0],
                };
                return [
                  ...retainAllocationOutsideRange(
                    row.allocation,
                    replacedRange
                  ).map((retained) => ({
                    allocation: retained,
                    id: crypto.randomUUID(),
                  })),
                  { ...row, allocation },
                ];
              })
        );
        setError(null);
        closeInline(id);
      }}
      onStateChange={setInlineState}
      plan={plan}
      sourceRef={sourceRef}
    />
  );
  return (
    <ProjectionDialog
      edgeToEdge
      header={(titleId) => (
        <header className="border-b border-main-border bg-base-200 px-5 py-5 sm:px-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-2xl font-semibold break-words" id={titleId}>
                {appointment.name} funding
              </h2>
              <p className="mt-2 text-sm text-base-content/85">
                Each allocation funds a share of this appointment over its own
                date range.
              </p>
              {month && selection && (
                <p className="mt-2 text-sm font-semibold">
                  Editing {fundingMonthLabel(month)} ·{' '}
                  {displayDate(selection.range.startDate, 'Appointment start')}–
                  {displayDate(selection.range.endDate, 'Appointment end')}
                </p>
              )}
              {selection?.mixed && (
                <p className="mt-1 text-sm text-base-content/85">
                  Funding changes within {fundingMonthLabel(month!)}. The
                  selected dates cover one unchanged portion.
                </p>
              )}
            </div>
            <div className="flex shrink-0 flex-col-reverse items-end gap-2 sm:flex-row sm:items-center sm:gap-3">
              <span
                aria-live="polite"
                className={`badge badge-soft ${overAssigned ? 'badge-error' : underAssigned ? 'badge-warning' : 'badge-success'} text-base-content`}
              >
                {percentText(assigned.min) === percentText(assigned.max)
                  ? `${percentText(assigned.min)}% assigned`
                  : 'Varies by date'}
              </span>
              <button
                aria-label="Close funding editor"
                className="btn btn-ghost btn-sm btn-square"
                onClick={onClose}
                type="button"
              >
                <XMarkIcon aria-hidden="true" className="size-5" />
              </button>
            </div>
          </div>
        </header>
      )}
      initialFocusRef={selection ? sourceRef : addRef}
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      title={`${appointment.name} funding`}
    >
      <div className="space-y-6 p-5 sm:p-6">
        <section aria-label="Appointment">
          <h3 className="text-base font-semibold">Appointment</h3>
          <dl className="fancy-data mt-3! mb-0! grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
            {[
              ['Position', appointment.title ?? appointment.name],
              [
                'Full-time annual salary',
                appointment.monthlySalary === null
                  ? 'Not provided'
                  : formatProjectionCurrency(appointment.monthlySalary * 12),
              ],
              ['Benefit rate', `${percentText(appointment.cbrRate)}%`],
              ['FTE', `${percentText(appointment.fte)}%`],
            ].map(([label, value]) => (
              <div className="min-w-0" key={label}>
                <dt className="text-sm text-base-content/85">{label}</dt>
                <dd className="mt-1 font-semibold break-words">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-label="Allocations">
          <h3 className="mb-3 text-base font-semibold">Allocations</h3>
          <table
            aria-label="Appointment allocations"
            className="walter-table distribution-table"
          >
            <thead className="bg-base-200">
              <tr>
                <th scope="col">Funding source</th>
                <th scope="col">Start date</th>
                <th scope="col">End date</th>
                <th scope="col">Share</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map(({ allocation, id }, index) => {
                const source = plan.content.fundingSources.find(
                  (item) => item.id === allocation.fundingSourceId
                );
                const name =
                  allocation.fundingSourceId === null
                    ? 'Outside this plan'
                    : source
                      ? sourceLabel(source)
                      : 'Unavailable funding source';
                return (
                  <Fragment key={id}>
                    <tr className="distribution-row">
                      <th scope="row">
                        <span className="font-medium">{name}</span>
                      </th>
                      <td>
                        <span className="sm:hidden">Start date: </span>
                        {displayDate(allocation.startDate, 'Appointment start')}
                      </td>
                      <td>
                        <span className="sm:hidden">End date: </span>
                        {displayDate(allocation.endDate, 'Appointment end')}
                      </td>
                      <td>
                        <span className="sm:hidden">Share: </span>
                        {percentText(allocation.percent)}%
                      </td>
                      <td className="distribution-actions">
                        <div className="flex justify-end gap-1">
                          <button
                            aria-expanded={editing === id}
                            aria-label={`Edit allocation ${index + 1} for ${name}`}
                            className="btn btn-ghost btn-square text-primary"
                            disabled={editing !== null && editing !== id}
                            onClick={() => setEditing(id)}
                            ref={(element) => {
                              if (element) {
                                rowRefs.current.set(id, element);
                              } else {
                                rowRefs.current.delete(id);
                              }
                            }}
                            type="button"
                          >
                            <PencilSquareIcon
                              aria-hidden="true"
                              className="size-5"
                            />
                          </button>
                          <button
                            aria-label={`Remove allocation ${index + 1} for ${name}`}
                            className="btn btn-ghost btn-square text-error"
                            disabled={editing !== null}
                            onClick={() => {
                              setRows((current) =>
                                current.flatMap((row) =>
                                  row.id !== id
                                    ? [row]
                                    : selection
                                      ? retainAllocationOutsideRange(
                                          row.allocation,
                                          selection.range
                                        ).map((retained) => ({
                                          allocation: retained,
                                          id: crypto.randomUUID(),
                                        }))
                                      : []
                                )
                              );
                              addRef.current?.focus();
                            }}
                            type="button"
                          >
                            <TrashIcon aria-hidden="true" className="size-5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {editing === id && (
                      <tr className="distribution-editor">
                        <td colSpan={5}>{editor(id)}</td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={5}>
                    <p className="py-3 text-base-content/85">
                      No allocations. Add a funding source to fund this
                      appointment.
                    </p>
                  </td>
                </tr>
              )}
              {editing === 'new' && (
                <tr className="distribution-editor">
                  <td colSpan={5}>{editor('new')}</td>
                </tr>
              )}
            </tbody>
          </table>
          <button
            className="btn mt-3"
            disabled={editing !== null}
            onClick={() => setEditing('new')}
            ref={addRef}
            type="button"
          >
            <PlusIcon aria-hidden="true" className="size-5" />
            Add allocation
          </button>
          <p className="mt-3 text-sm text-base-content/85">
            Shares are percentages of the appointment. Outside plan shares do
            not charge these funding sources.
          </p>
          {(overAssigned || underAssigned) && (
            <p
              className={`alert alert-soft mt-4 text-sm ${overAssigned ? 'alert-error' : 'alert-warning'}`}
              role="status"
            >
              {overAssigned
                ? 'Funding exceeds 100% of the appointment for part of its date range.'
                : 'Some appointment dates have unallocated funding.'}{' '}
              Review each allocation’s dates and share.
            </p>
          )}
        </section>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-main-border px-5 py-4 sm:px-6">
        {error && (
          <p
            className="alert alert-error alert-soft w-full text-sm"
            role="alert"
          >
            {error}
          </p>
        )}
        {editing !== null && (
          <p className="w-full text-sm text-base-content/85 sm:mr-auto sm:w-auto">
            Save or cancel the allocation before saving changes.
          </p>
        )}
        <button className="btn" onClick={onClose} type="button">
          Cancel
        </button>
        <button
          className="btn btn-primary"
          disabled={editing !== null}
          onClick={() => {
            const result = onApply(allocations);
            if (result.ok) {
              onClose();
            } else {
              setError(result.error);
            }
          }}
          type="button"
        >
          Save changes
        </button>
      </footer>
    </ProjectionDialog>
  );
}

function AllocationRowEditor({
  allocation,
  appointment,
  defaultPercent,
  defaultRange,
  onCancel,
  onSave,
  onStateChange,
  plan,
  sourceRef,
}: {
  allocation?: ProjectionFundingAllocation;
  appointment: ProjectionAppointment;
  defaultPercent?: number;
  defaultRange?: AllocationRange;
  onCancel: () => void;
  onSave: (allocation: ProjectionFundingAllocation) => void;
  onStateChange: (state: InlineState) => void;
  plan: ProjectionDraft;
  sourceRef: { current: HTMLSelectElement | null };
}) {
  const errorId = useId();
  const form = useAppForm({
    defaultValues: {
      end: allocation
        ? (allocation.endDate ?? '')
        : (defaultRange?.endDate ?? appointment.endDate ?? ''),
      mode: allocation
        ? allocation.startDate === null && allocation.endDate === null
          ? 'entire'
          : allocation.endDate === null
            ? 'throughEnd'
            : 'dates'
        : defaultRange
          ? 'dates'
          : 'entire',
      percent: allocation
        ? percentText(allocation.percent)
        : defaultPercent === undefined
          ? ''
          : percentText(defaultPercent),
      source: allocation
        ? allocation.fundingSourceId === null
          ? 'outside'
          : String(allocation.fundingSourceId)
        : '',
      start: allocation
        ? (allocation.startDate ?? '')
        : (defaultRange?.startDate ?? appointment.startDate ?? ''),
    },
    onSubmit: () => {
      if (!validationMessage) {
        onSave(edited);
      }
    },
  });
  const values = useStore(form.store, (state) => state.values);
  const dirty = useStore(form.store, (state) => state.isDirty);
  const edited: ProjectionFundingAllocation = {
    endDate: values.mode === 'dates' ? values.end || null : null,
    fundingSourceId: values.source === 'outside' ? null : Number(values.source),
    percent:
      (allocation?.percent ?? defaultPercent) !== undefined &&
      values.percent === percentText((allocation?.percent ?? defaultPercent)!)
        ? (allocation?.percent ?? defaultPercent)!
        : Number(values.percent) / 100,
    startDate: values.mode === 'entire' ? null : values.start || null,
  };
  const validationMessage =
    !values.source || !values.percent.trim()
      ? 'Choose a funding source and enter an appointment percentage.'
      : validateFundingReplacement(plan, appointment.id, edited, [edited]);
  useEffect(() => {
    sourceRef.current?.focus();
  }, [sourceRef]);
  useEffect(() => {
    onStateChange({ hasChanges: dirty, validationMessage });
  }, [dirty, onStateChange, validationMessage]);
  const source = plan.content.fundingSources.find(
    (item) => item.id === edited.fundingSourceId
  );
  const start = [edited.startDate, appointment.startDate]
    .filter((date): date is string => date !== null)
    .sort()
    .at(-1);
  const end = [edited.endDate, appointment.endDate]
    .filter((date): date is string => date !== null)
    .sort()
    .at(0);
  const limitedSource =
    source &&
    !validationMessage &&
    ((source.startDate && (!start || source.startDate > start)) ||
      (source.endDate && (!end || source.endDate < end)));
  return (
    <form
      aria-label={allocation ? 'Edit allocation' : 'Add allocation'}
      className="space-y-4 bg-base-200 p-4 sm:p-5"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
    >
      <h4 className="font-semibold">
        {allocation ? 'Edit allocation' : 'Add allocation'}
      </h4>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_8rem]">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">
          Funding source
          <select
            aria-label="Funding source"
            className="select w-full min-w-0 bg-base-100"
            onChange={(event) =>
              form.setFieldValue('source', event.target.value)
            }
            ref={sourceRef}
            value={values.source}
          >
            <option value="">Choose a source</option>
            <option value="outside">Outside this plan</option>
            {plan.content.fundingSources.map((source) => (
              <option key={source.id} value={source.id}>
                {sourceLabel(source)}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          Share %
          <input
            aria-describedby={validationMessage ? errorId : undefined}
            aria-label="Share %"
            className="input w-full min-w-0 bg-base-100"
            inputMode="decimal"
            onChange={(event) =>
              form.setFieldValue('percent', event.target.value)
            }
            value={values.percent}
          />
          <span className="text-xs text-base-content/85">
            {Number.isFinite(edited.percent)
              ? percentText(edited.percent * appointment.fte)
              : '—'}
            % FTE
          </span>
        </label>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_10rem_10rem]">
        <fieldset className="min-w-0">
          <legend className="mb-1.5 text-sm font-medium">Apply range</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['dates', 'Specific dates'],
                ['entire', 'Entire appointment'],
                ['throughEnd', 'Through appointment end'],
              ] as const
            ).map(([mode, label]) => (
              <button
                aria-pressed={values.mode === mode}
                className={`btn ${values.mode === mode ? 'btn-primary' : ''}`}
                key={mode}
                onClick={() => form.setFieldValue('mode', mode)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="min-w-0 space-y-1.5">
          <DatePicker
            className="w-full"
            disabled={values.mode === 'entire'}
            label="Start date"
            onChange={(date) => form.setFieldValue('start', date)}
            placeholder="Choose a date"
            value={
              values.mode === 'entire'
                ? (appointment.startDate ?? '')
                : values.start
            }
          />
          {values.mode === 'entire' && (
            <span className="text-xs text-base-content/85">
              Uses appointment start
            </span>
          )}
        </div>
        <div className="min-w-0 space-y-1.5">
          <DatePicker
            className="w-full"
            disabled={values.mode !== 'dates'}
            label="End date"
            onChange={(date) => form.setFieldValue('end', date)}
            placeholder="Choose a date"
            value={
              values.mode === 'dates' ? values.end : (appointment.endDate ?? '')
            }
          />
          {values.mode !== 'dates' && (
            <span className="text-xs text-base-content/85">
              Uses appointment end
            </span>
          )}
        </div>
      </div>
      {limitedSource && (
        <p className="alert alert-warning alert-soft text-sm" role="status">
          {sourceLabel(source)} is available{' '}
          {displayDate(source.startDate, 'without a start limit')} to{' '}
          {displayDate(source.endDate, 'without an end limit')}. This share
          stays unfunded outside those dates. Allocation changes do not extend
          funding source dates.
        </p>
      )}
      {start && end && start > end && (
        <p className="alert alert-warning alert-soft text-sm" role="status">
          This period has no active appointment dates. Funding stays inactive
          outside the appointment dates. Use Edit appointment to extend them.
        </p>
      )}
      {validationMessage && (
        <p className="text-sm text-error" id={errorId}>
          {validationMessage}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        <button className="btn" onClick={onCancel} type="button">
          Cancel allocation
        </button>
        <button
          className="btn btn-primary"
          disabled={Boolean(validationMessage)}
          type="submit"
        >
          Save allocation
        </button>
      </div>
    </form>
  );
}
