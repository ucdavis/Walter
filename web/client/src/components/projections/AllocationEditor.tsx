import {
  CalendarDaysIcon,
  ExclamationTriangleIcon,
  InformationCircleIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import {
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
import {
  allocationPercentText as percentText,
  allocationRangeMatches,
  getAllocationEditorSeed,
  validateFundingReplacement,
  type AllocationRange,
  type AllocationShare,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import { isPlanningDate } from '@/lib/date.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import type { PendingAllocationEditor } from '@/lib/projectionWorkspace.ts';
import type {
  ProjectionAppointment,
  ProjectionDraft,
  ProjectionFundingSource,
} from '@/queries/projections.ts';
import {
  fundingMonthLabel,
  fundingMonthRange,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';
import {
  color as fundingColor,
  isBalanced,
  periodLabel,
} from '@/components/projections/staffing/staffing.ts';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';

export interface AllocationEditorHandle {
  read: () => PendingAllocationEditor | null;
}

type EditorShare = {
  id: string;
  originalPercent: number | null;
  originalText: string;
  percent: string;
  source: string;
};
const shareInput = (share: AllocationShare): EditorShare => ({
  id: crypto.randomUUID(),
  originalPercent: share.percent,
  originalText: percentText(share.percent),
  percent: percentText(share.percent),
  source:
    share.fundingSourceId === null ? 'outside' : String(share.fundingSourceId),
});

type AllocationPreviewRow = {
  backgroundColor: string | undefined;
  id: string;
  label: string;
  percent: number;
};

function AllocationBar({ rows }: { rows: AllocationPreviewRow[] }) {
  // A new row can have a suggested percentage before a source is chosen.
  const segments = rows.filter(
    ({ backgroundColor, percent }) =>
      backgroundColor && Number.isFinite(percent) && percent > 0
  );
  const total = segments.reduce((sum, row) => sum + row.percent, 0);
  const open = isBalanced(total) ? 0 : Math.max(0, 1 - total);
  const over = total > 1 && !isBalanced(total);
  const labels = segments.map(
    ({ label, percent }) => `${percentText(percent)}% ${label}`
  );
  if (open > 0) {
    labels.push(`${percentText(open)}% Open time`);
  }
  if (over) {
    labels.push(`${percentText(total)}% assigned`);
  }

  return (
    <div
      aria-label={`Allocation preview: ${labels.join(', ')}`}
      className={`mb-4 flex h-2.5 gap-0.5 overflow-hidden rounded-sm ${over ? 'outline outline-offset-2 outline-error' : ''}`}
      role="img"
    >
      {segments.map(({ backgroundColor, id, percent }) => (
        <span
          className="basis-0"
          key={id}
          style={{ backgroundColor, flexGrow: percent }}
        />
      ))}
      {open > 0 && (
        <span
          className="basis-0 border border-dashed border-base-content/50 bg-base-300"
          style={{ flexGrow: open }}
        />
      )}
    </div>
  );
}

export function AllocationEditor({
  anchorDate,
  appointment,
  forecastWindow,
  month,
  onApply,
  onClose,
  period,
  plan,
  ref,
}: {
  anchorDate?: string | null;
  appointment: ProjectionAppointment;
  forecastWindow: { endMonth: string; startMonth: string };
  month: string;
  onApply: (
    range: AllocationRange,
    shares: AllocationShare[]
  ) => { error: string; ok: false } | { ok: true };
  onClose: () => void;
  period?: FundingPeriod;
  plan: ProjectionDraft;
  ref?: Ref<AllocationEditorHandle>;
}) {
  const [seed] = useState(() =>
    period
      ? {
          mixed: false,
          range: { endDate: period.endDate, startDate: period.startDate },
          shares: period.shares,
        }
      : getAllocationEditorSeed(appointment, month, anchorDate)
  );
  const [applyError, setApplyError] = useState<string | null>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const errorId = useId();
  const selectedMonthRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    selectedMonthRef.current?.scrollIntoView?.({
      block: 'nearest',
      inline: 'center',
    });
  }, []);
  const returnFocusTo = useCallback(
    (opener: HTMLElement | null) => {
      const timeline = document.getElementById(`funding-${appointment.id}`);
      if (opener && timeline?.contains(opener)) {
        return opener;
      }
      // An edit can merge bars and remove the original trigger.
      return (
        timeline?.querySelector<HTMLElement>(
          'button[aria-haspopup="dialog"]'
        ) ?? timeline
      );
    },
    [appointment.id]
  );
  // Stable row IDs prevent repeated default-value resets while the form is untouched.
  const [initialValues] = useState(() => ({
    end: seed.range.endDate ?? fundingMonthRange(month).endDate!,
    mode: 'dates' as 'dates' | 'entire' | 'throughEnd',
    shares: seed.shares.map(shareInput),
    start: seed.range.startDate ?? fundingMonthRange(month).startDate!,
  }));
  const form = useAppForm({
    defaultValues: initialValues,
    onSubmit: () => {
      const result = onApply(range, shares);
      if (result.ok) {
        onClose();
      } else {
        setApplyError(result.error);
      }
    },
  });
  const values = useStore(form.store, (state) => state.values);
  const range: AllocationRange = {
    endDate: values.mode === 'dates' ? values.end : null,
    startDate: values.mode === 'entire' ? null : values.start,
  };
  const shares: AllocationShare[] = values.shares.map((share) => ({
    fundingSourceId: share.source === 'outside' ? null : Number(share.source),
    // Preserve imported precision when the displayed percentage is unchanged.
    percent:
      share.originalPercent !== null && share.percent === share.originalText
        ? share.originalPercent
        : /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(share.percent.trim())
          ? Number(share.percent) / 100
          : Number.NaN,
  }));
  const validationMessage = values.shares.some(
    (share) => !share.source || !share.percent.trim()
  )
    ? 'Choose a funding source and enter an appointment percentage for every allocation.'
    : validateFundingReplacement(plan, appointment.id, range, shares);
  const total = shares.reduce((sum, share) => sum + share.percent, 0);
  const overAllocated = total > 1 && !isBalanced(total);
  const DistributionIcon = overAllocated
    ? ExclamationTriangleIcon
    : InformationCircleIcon;
  const remainingShare = values.shares.every(
    (share, index) =>
      share.percent.trim() &&
      Number.isFinite(shares[index].percent) &&
      shares[index].percent >= 0 &&
      shares[index].percent <= 1
  )
    ? Math.max(0, 1 - total)
    : 0;
  const months = fundingMonths(forecastWindow);
  if (!months.includes(month)) {
    months.push(month);
    months.sort();
  }
  useImperativeHandle(ref, () => ({
    read: () => ({
      appointmentId: appointment.id,
      hasChanges: form.state.isDirty,
      kind: 'allocation',
      validationMessage,
    }),
  }));
  const effectiveStart = range.startDate ?? appointment.startDate;
  const effectiveEnd = range.endDate ?? appointment.endDate;
  const outsideAppointment =
    Boolean(
      range.startDate &&
        appointment.endDate &&
        range.startDate > appointment.endDate
    ) ||
    Boolean(
      range.endDate &&
        appointment.startDate &&
        range.endDate < appointment.startDate
    );
  const coverageStart =
    [effectiveStart, appointment.startDate]
      .filter((date) => date !== null)
      .sort()
      .at(-1) ?? null;
  const coverageEnd =
    [effectiveEnd, appointment.endDate]
      .filter((date) => date !== null)
      .sort()[0] ?? null;
  const validCoverageRange =
    (range.startDate === null || isPlanningDate(range.startDate)) &&
    (range.endDate === null || isPlanningDate(range.endDate)) &&
    !(range.startDate && range.endDate && range.startDate > range.endDate);
  const sourceCoverage = (source: ProjectionFundingSource) => {
    if (!validCoverageRange) {
      return 'Check selected dates';
    }
    if (
      outsideAppointment ||
      (source.endDate !== null &&
        coverageStart !== null &&
        source.endDate < coverageStart) ||
      (source.startDate !== null &&
        coverageEnd !== null &&
        source.startDate > coverageEnd)
    ) {
      return 'Outside selected dates';
    }
    if (
      (source.startDate !== null &&
        (coverageStart === null || source.startDate > coverageStart)) ||
      (source.endDate !== null &&
        (coverageEnd === null || source.endDate < coverageEnd))
    ) {
      return 'Partly covers selected dates';
    }
    return 'Covers selected dates';
  };
  const coverageGroups = [
    'Covers selected dates',
    'Partly covers selected dates',
    'Outside selected dates',
    'Check selected dates',
  ]
    .map((label) => ({
      label,
      sources: plan.content.fundingSources.filter(
        (source) => sourceCoverage(source) === label
      ),
    }))
    .filter(({ sources }) => sources.length > 0);
  const previewRows = values.shares.map(({ id, source }, index) => {
    const selected = plan.content.fundingSources.find(
      (item) => String(item.id) === source
    );
    const outside = source === 'outside';
    return {
      backgroundColor:
        selected || outside
          ? fundingColor(
              plan.content.fundingSources,
              shares[index].fundingSourceId
            )
          : undefined,
      id,
      label: selected
        ? sourceLabel(selected)
        : outside
          ? 'Outside this plan'
          : 'Choose a source',
      percent: shares[index].percent,
    };
  });
  const limitedSources = validCoverageRange
    ? plan.content.fundingSources.filter(
        (source) =>
          shares.some(
            (share) => share.fundingSourceId === source.id && share.percent > 0
          ) && sourceCoverage(source) !== 'Covers selected dates'
      )
    : [];
  const datesLimitFunding = outsideAppointment || limitedSources.length > 0;
  const partlyOutsideAppointment =
    !outsideAppointment &&
    (Boolean(
      range.startDate &&
        appointment.startDate &&
        range.startDate < appointment.startDate
    ) ||
      Boolean(
        range.endDate &&
          appointment.endDate &&
          range.endDate > appointment.endDate
      ));
  const fullMonths =
    values.mode === 'dates' &&
    range.startDate &&
    range.endDate &&
    isPlanningDate(range.startDate) &&
    isPlanningDate(range.endDate) &&
    range.startDate <= range.endDate &&
    range.startDate ===
      fundingMonthRange(range.startDate.slice(0, 7)).startDate &&
    range.endDate === fundingMonthRange(range.endDate.slice(0, 7)).endDate
      ? (Number(range.endDate.slice(0, 4)) -
          Number(range.startDate.slice(0, 4))) *
          12 +
        Number(range.endDate.slice(5, 7)) -
        Number(range.startDate.slice(5, 7)) +
        1
      : null;
  const replaceLabel =
    values.mode === 'entire'
      ? 'Replace entire appointment'
      : values.mode === 'throughEnd'
        ? 'Replace through appointment end'
        : fullMonths
          ? `Replace ${fullMonths} ${fullMonths === 1 ? 'month' : 'months'}`
          : 'Replace selected dates';
  return (
    <ProjectionDialog
      edgeToEdge
      header={(titleId) => (
        <header className="border-b border-main-border bg-base-200 px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2
              className="min-w-0 text-2xl font-semibold break-words"
              id={titleId}
            >
              {appointment.name} funding
            </h2>
            <div className="flex items-center gap-3">
              <span
                aria-live="polite"
                className={`badge badge-soft gap-2 p-3 ${overAllocated ? 'badge-error' : datesLimitFunding ? 'badge-warning text-base-content' : 'badge-primary'}`}
              >
                <CalendarDaysIcon aria-hidden="true" className="size-4" />
                {Number.isFinite(total)
                  ? `${percentText(total)}% ${datesLimitFunding ? 'assigned' : 'allocated'}`
                  : 'Enter shares'}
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
          <p className="mt-2 text-sm leading-relaxed text-base-content/85">
            {period ? (
              <>
                Editing {periodLabel(period)}. Dates removed from this period
                become open time. Extending it replaces funding on the added
                dates.
              </>
            ) : (
              <>
                Editing {fundingMonthLabel(month)}. Expand the range to replace
                nearby months with this same setup.
              </>
            )}
          </p>
        </header>
      )}
      initialFocusRef={startRef}
      onClose={onClose}
      returnFocusTo={returnFocusTo}
      title={`${appointment.name} funding`}
    >
      <form
        className="min-w-0 max-w-full"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!validationMessage) {
            void form.handleSubmit();
          }
        }}
      >
        <div className="grid min-w-0 grid-cols-1 gap-6 p-5 sm:p-6">
          <section aria-label="Apply range" className="min-w-0">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-3">
                <h3 className="text-base font-semibold">Apply range</h3>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    aria-pressed={values.mode === 'dates'}
                    className={`btn btn-xs ${values.mode === 'dates' ? 'btn-primary' : ''}`}
                    onClick={() => form.setFieldValue('mode', 'dates')}
                    type="button"
                  >
                    Specific dates
                  </button>
                  <button
                    aria-pressed={values.mode === 'entire'}
                    className={`btn btn-xs ${values.mode === 'entire' ? 'btn-primary' : ''}`}
                    onClick={() => form.setFieldValue('mode', 'entire')}
                    type="button"
                  >
                    Entire appointment
                  </button>
                  <button
                    aria-pressed={values.mode === 'throughEnd'}
                    className={`btn btn-xs ${values.mode === 'throughEnd' ? 'btn-primary' : ''}`}
                    onClick={() => form.setFieldValue('mode', 'throughEnd')}
                    type="button"
                  >
                    Through appointment end
                  </button>
                </div>
              </div>
              <div className="grid min-w-0 w-full gap-3 sm:w-auto sm:grid-cols-2">
                <form.Field name="start">
                  {(field) => (
                    <div className="space-y-1.5">
                      <DatePicker
                        className="w-full"
                        disabled={values.mode === 'entire'}
                        label="Start date"
                        onBlur={field.handleBlur}
                        onChange={field.handleChange}
                        placeholder="Choose a date"
                        ref={startRef}
                        value={
                          values.mode === 'entire'
                            ? (appointment.startDate ?? '')
                            : field.state.value
                        }
                      />
                      {values.mode === 'entire' && (
                        <span className="text-sm text-base-content/85">
                          {appointment.startDate
                            ? 'Uses appointment start'
                            : 'Appointment has no start limit'}
                        </span>
                      )}
                    </div>
                  )}
                </form.Field>
                <form.Field name="end">
                  {(field) => (
                    <div className="space-y-1.5">
                      <DatePicker
                        className="w-full"
                        disabled={values.mode !== 'dates'}
                        label="End date"
                        onBlur={field.handleBlur}
                        onChange={field.handleChange}
                        placeholder="Choose a date"
                        value={
                          values.mode === 'dates'
                            ? field.state.value
                            : (appointment.endDate ?? '')
                        }
                      />
                      {values.mode !== 'dates' && (
                        <span className="text-sm text-base-content/85">
                          {appointment.endDate
                            ? 'Uses appointment end'
                            : 'Continues until the appointment ends'}
                        </span>
                      )}
                    </div>
                  )}
                </form.Field>
              </div>
            </div>
            <div
              aria-label="Months to replace"
              className="flex min-w-0 w-full max-w-full gap-2 overflow-x-auto overscroll-x-contain rounded-md border border-main-border bg-base-200 p-3"
            >
              {months.map((value) => {
                const bounds = fundingMonthRange(value);
                const active =
                  (!appointment.startDate ||
                    appointment.startDate <= bounds.endDate!) &&
                  (!appointment.endDate ||
                    appointment.endDate >= bounds.startDate!);
                const selected =
                  (!range.startDate || range.startDate <= bounds.endDate!) &&
                  (!range.endDate || range.endDate >= bounds.startDate!);
                const inOriginalPeriod =
                  period &&
                  period.startDate <= bounds.endDate &&
                  period.endDate >= bounds.startDate;
                const intersection = {
                  endDate:
                    range.endDate && range.endDate < bounds.endDate!
                      ? range.endDate
                      : bounds.endDate,
                  startDate:
                    range.startDate && range.startDate > bounds.startDate!
                      ? range.startDate
                      : bounds.startDate,
                };
                const losesDays =
                  inOriginalPeriod &&
                  period.shares.length > 0 &&
                  ((intersection.startDate > bounds.startDate &&
                    intersection.startDate > period.startDate) ||
                    (intersection.endDate < bounds.endDate &&
                      intersection.endDate < period.endDate));
                const same =
                  !losesDays &&
                  !validationMessage &&
                  allocationRangeMatches(
                    appointment,
                    selected ? intersection : bounds,
                    shares
                  );
                return (
                  <button
                    aria-pressed={selected}
                    className={`min-w-28 shrink-0 rounded-sm border px-3 py-2 text-left text-sm ${selected ? 'border-primary bg-primary/10 text-primary' : 'border-main-border bg-base-100 text-base-content/85'}`}
                    key={value}
                    onClick={() => {
                      form.setFieldValue('mode', 'dates');
                      form.setFieldValue(
                        'start',
                        value < month
                          ? bounds.startDate!
                          : seed.range.startDate!
                      );
                      form.setFieldValue(
                        'end',
                        value < month ||
                          value === seed.range.endDate?.slice(0, 7)
                          ? seed.range.endDate!
                          : bounds.endDate
                      );
                    }}
                    ref={value === month ? selectedMonthRef : undefined}
                    type="button"
                  >
                    <span className="block font-semibold">
                      {fundingMonthLabel(value)}
                    </span>{' '}
                    <span className="mt-1 block text-xs">
                      {!active
                        ? 'Not active'
                        : !selected && inOriginalPeriod
                          ? 'Open time'
                          : same
                            ? 'Same allocation'
                            : selected
                              ? 'Will change'
                              : 'Different allocation'}
                    </span>
                  </button>
                );
              })}
            </div>
            {partlyOutsideAppointment && (
              <p className="mt-3 text-sm text-base-content/85" role="status">
                Appointment dates: {appointment.startDate ?? 'No start limit'}{' '}
                to {appointment.endDate ?? 'no end limit'}. Funding outside
                these dates stays inactive. Use Edit appointment to extend them.
              </p>
            )}
            {outsideAppointment && (
              <p
                className="mt-3 rounded-lg border border-warning bg-warning/10 p-3 text-sm"
                role="status"
              >
                This period has no active appointment dates. Applying funding
                will keep these months inactive. Use Edit appointment to change
                the appointment dates first.
              </p>
            )}
            {seed.mixed && (
              <p className="mt-2 text-sm text-base-content/85">
                Funding changes within {fundingMonthLabel(month)}.{' '}
                {values.mode === 'dates'
                  ? 'An unchanged portion is selected with its exact dates. Expanding the period replaces the other splits too.'
                  : 'Applying replaces the existing splits across the selected period.'}
              </p>
            )}
          </section>
          <section aria-label="Funding split" className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">Funding split</h3>
                <p className="mt-1 text-sm text-base-content/85">
                  Shares are percentages of the appointment. This appointment is{' '}
                  {percentText(appointment.fte)}% FTE.
                </p>
              </div>
              <button
                className="btn btn-sm"
                onClick={() =>
                  form.pushFieldValue('shares', {
                    id: crypto.randomUUID(),
                    // Retain the exact remainder when its display is left unchanged.
                    originalPercent: remainingShare > 0 ? remainingShare : null,
                    originalText:
                      remainingShare > 0 ? percentText(remainingShare) : '',
                    percent:
                      remainingShare > 0 ? percentText(remainingShare) : '',
                    source: '',
                  })
                }
                type="button"
              >
                <PlusIcon aria-hidden="true" className="size-4" /> Add
                allocation
              </button>
            </div>
            <AllocationBar rows={previewRows} />
            <form.Field mode="array" name="shares">
              {(field) => (
                <div className="space-y-6">
                  {field.state.value.map((share, index) => (
                    <div
                      className="grid grid-cols-[minmax(0,1fr)_5rem_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto]"
                      key={share.id}
                    >
                      <form.Field name={`shares[${index}].source`}>
                        {(source) => (
                          <label className="grid min-w-0 gap-1.5 text-sm font-medium">
                            Funding source
                            <span className="relative min-w-0">
                              <select
                                aria-label={`Funding source ${index + 1}`}
                                className={`select block w-full min-w-0 appearance-none truncate pr-10 ${previewRows[index].backgroundColor ? 'pl-9' : ''}`}
                                onBlur={source.handleBlur}
                                onChange={(event) =>
                                  source.handleChange(event.target.value)
                                }
                                title={previewRows[index].label}
                                value={share.source}
                              >
                                <option value="">Choose a source</option>
                                <option value="outside">
                                  Outside this plan
                                </option>
                                {coverageGroups.map(({ label, sources }) => (
                                  <optgroup key={label} label={label}>
                                    {sources.map((item) => (
                                      <option key={item.id} value={item.id}>
                                        {sourceLabel(item)}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                              </select>
                              {previewRows[index].backgroundColor && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute top-1/2 left-3 size-3 -translate-y-1/2 rounded-sm"
                                  style={{
                                    backgroundColor:
                                      previewRows[index].backgroundColor,
                                  }}
                                />
                              )}
                            </span>
                          </label>
                        )}
                      </form.Field>
                      <form.Field name={`shares[${index}].percent`}>
                        {(percent) => (
                          <label className="grid min-w-0 gap-1.5 text-sm font-medium sm:items-baseline">
                            Dist %
                            <input
                              aria-label={`Appointment share ${index + 1} (%)`}
                              className="input min-w-0 w-full sm:col-span-2"
                              inputMode="decimal"
                              onBlur={percent.handleBlur}
                              onChange={(event) =>
                                percent.handleChange(event.target.value)
                              }
                              value={share.percent}
                            />
                            {share.percent.trim() &&
                              Number.isFinite(shares[index].percent) && (
                                <span className="text-xs font-normal text-base-content/85 sm:col-start-2 sm:row-start-1 sm:text-right">
                                  {Number(
                                    (
                                      shares[index].percent *
                                      appointment.fte *
                                      100
                                    ).toFixed(2)
                                  )}
                                  % FTE
                                </span>
                              )}
                          </label>
                        )}
                      </form.Field>
                      <button
                        aria-label={`Remove allocation ${index + 1}`}
                        className="btn btn-ghost btn-square mt-6 text-error"
                        onClick={() => field.removeValue(index)}
                        type="button"
                      >
                        <TrashIcon aria-hidden="true" className="size-5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </form.Field>
            {Number.isFinite(total) && !isBalanced(total) && (
              <div
                className={`alert alert-soft mt-3 ${overAllocated ? 'alert-warning' : 'alert-info'}`}
                role="status"
              >
                <DistributionIcon aria-hidden="true" className="size-5" />
                {values.shares.length === 0 ? (
                  <p>Applying will leave the selected period unallocated.</p>
                ) : (
                  <div>
                    <p>
                      {overAllocated
                        ? `Funding exceeds the appointment by ${percentText(total - 1)}%.`
                        : `${percentText(1 - total)}% of the appointment remains unallocated.`}
                    </p>
                    <p className="font-normal">
                      Total distribution: {percentText(total)}% ·{' '}
                      {percentText(total * appointment.fte)}% FTE
                    </p>
                  </div>
                )}
              </div>
            )}
            {!outsideAppointment && limitedSources.length > 0 && (
              <div
                className="mt-3 rounded-lg border border-warning bg-warning/10 p-3 text-sm"
                role="status"
              >
                <p>
                  These funding sources do not cover the whole selected period:
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {limitedSources.map((source) => (
                    <li key={source.id}>
                      {sourceLabel(source)}:{' '}
                      {source.startDate ?? 'No start limit'} to{' '}
                      {source.endDate ?? 'no end limit'}.{' '}
                      {sourceCoverage(source) === 'Outside selected dates'
                        ? 'No coverage in the selected period. This share stays unfunded throughout the period.'
                        : 'Partial coverage. This share stays unfunded before the source starts or after it ends.'}
                    </li>
                  ))}
                </ul>
                <p className="mt-2">
                  Allocations outside these dates stay in the plan but provide
                  no funding or costs. Entire appointment does not extend
                  funding source dates. Choose another funding source or edit
                  its dates in Funding sources.
                </p>
              </div>
            )}
          </section>
        </div>
        <footer className="flex flex-wrap justify-end gap-3 border-t border-main-border px-5 py-4 sm:px-6">
          {(validationMessage || applyError) && (
            <p
              className="alert alert-error alert-soft w-full text-sm"
              id={errorId}
              role="alert"
            >
              {validationMessage ?? applyError}
            </p>
          )}
          <button className="btn" onClick={onClose} type="button">
            Cancel
          </button>
          <button
            aria-describedby={validationMessage ? errorId : undefined}
            className="btn btn-primary"
            disabled={Boolean(validationMessage)}
            type="submit"
          >
            {replaceLabel}
          </button>
        </footer>
      </form>
    </ProjectionDialog>
  );
}
