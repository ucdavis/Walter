import {
  useId,
  useImperativeHandle,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import type { AllocationEditorHandle } from '@/components/projections/AllocationEditor.tsx';
import type {
  ProjectionAppointment,
  ProjectionDraft,
} from '@/queries/projections.ts';
import type {
  AppointmentOperation,
  AppointmentOperationResult,
} from '@/lib/projectionAppointments.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import { computePiProjection } from '@/lib/piProjection.ts';
import { fundingMonthRange } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import { buildSourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import { BudgetNotes } from '@/components/projections/staffing/FundingHelp.tsx';
import {
  changeFunding,
  sourceName,
  type Dates,
} from '@/components/projections/staffing/staffing.ts';

export interface ChangeProps {
  appointment: ProjectionAppointment;
  editorRef: Ref<AllocationEditorHandle>;
  onApply: (operation: AppointmentOperation) => AppointmentOperationResult;
  onClose: () => void;
  periods: FundingPeriod[];
  plan: ProjectionDraft;
}

export function DateFields({
  dates,
  limit,
  onChange,
}: {
  dates: Dates;
  limit: Dates;
  onChange: (dates: Dates) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(['startDate', 'endDate'] as const).map((key) => (
        <label className="grid min-w-0 gap-1 text-sm font-semibold" key={key}>
          {key === 'startDate' ? 'Start date' : 'End date'}
          <input
            className="input w-full min-w-0 font-normal"
            max={limit.endDate}
            min={limit.startDate}
            onChange={(e) => onChange({ ...dates, [key]: e.target.value })}
            type="date"
            value={dates[key]}
          />
        </label>
      ))}
    </div>
  );
}

function PreviewBudget({
  appointment,
  changes,
  plan,
}: Pick<ChangeProps, 'plan' | 'appointment'> & { changes: FundingPeriod[] }) {
  const preview = changeFunding(
    appointment.id,
    changes
  )(createProjectionSession(plan));
  if (!preview.ok) {
    return null;
  }
  const results = computePiProjection(preview.session.draft);
  const sources = plan.content.fundingSources;
  // Only warn about sources assigned during the edited days. A different split
  // earlier in the same month may still have its own source-level warning.
  const months = results.appointmentFunding
    .filter((m) => m.appointmentId === appointment.id)
    .map((m) => {
      const month = fundingMonthRange(m.month);
      return {
        ...m,
        shares: m.shares.filter((share) => {
          const source = sources.find((s) => s.id === share.fundingSourceId);
          return (
            source &&
            changes.some((c) => {
              const start = [
                c.startDate,
                month.startDate,
                source.startDate ?? '',
              ]
                .sort()
                .at(-1)!;
              const end = [
                c.endDate,
                month.endDate,
                source.endDate ?? '9999-12-31',
              ].sort()[0];
              return (
                start <= end &&
                c.shares.some(
                  (s) => s.fundingSourceId === source.id && s.percent > 0
                )
              );
            })
          );
        }),
      };
    });
  const before = computePiProjection(plan);
  const cost = (result: typeof results, id: number) =>
    result.appointmentCosts
      .filter(
        (item) =>
          item.appointmentId === appointment.id && item.fundingSourceId === id
      )
      .reduce(
        (total, item) => total + item.salary + item.fringe + item.fees,
        0
      );
  const deltas = sources
    .map((s) => ({
      amount: cost(results, s.id) - cost(before, s.id),
      id: s.id,
    }))
    .filter((d) => Math.abs(d.amount) >= 0.5);
  return (
    <>
      {deltas.length > 0 && (
        <div className="text-sm">
          <p className="font-semibold">Change in estimated appointment costs</p>
          <ul>
            {deltas.map((d) => (
              <li key={d.id}>
                {sourceName(sources, d.id)} · {money(Math.abs(d.amount))}{' '}
                {d.amount > 0 ? 'more' : 'less'}
              </li>
            ))}
          </ul>
          <p className="text-xs text-base-content/75">
            Across the forecast, before reconciling costs already booked.
          </p>
        </div>
      )}
      <BudgetNotes
        months={months}
        sourceBalances={buildSourceFundingBalances(sources, results.rows)}
        sources={sources}
      />
    </>
  );
}

export function ChangeDialog({
  appointment,
  changes,
  children,
  dirty,
  editorRef,
  error,
  nextLabel,
  onApply,
  onBack,
  onClose,
  onNext,
  plan,
  title,
  wide,
}: ChangeProps & {
  changes: FundingPeriod[];
  children: ReactNode;
  dirty: boolean;
  error: string | null;
  nextLabel?: string;
  onBack?: () => void;
  onNext?: () => void;
  title: string;
  wide?: boolean;
}) {
  const repeatedName = plan.content.appointments.some(
    (a) => a.id !== appointment.id && a.name === appointment.name
  );
  const position = repeatedName
    ? appointment.positionNumber ||
      appointment.title ||
      'Appointment ' + appointment.id
    : null;
  const [applyError, setApplyError] = useState<string | null>(null);
  const errorId = useId();
  useImperativeHandle(editorRef, () => ({
    read: () => ({
      appointmentId: appointment.id,
      hasChanges: dirty,
      kind: 'allocation',
      validationMessage: error,
    }),
  }));
  return (
    <ProjectionDialog
      onClose={onClose}
      title={[title, appointment.name, position].filter(Boolean).join(' · ')}
      wide={wide}
    >
      <div className="space-y-4">
        {children}
        {!onNext && !error && changes.length > 0 && (
          <>
            <PreviewBudget
              appointment={appointment}
              changes={changes}
              plan={plan}
            />
            <p className="text-sm text-base-content/80">
              Apply updates this draft. Use Save plan to keep it. Payroll is
              unchanged.
            </p>
          </>
        )}
        {(error || applyError) && (
          <p
            className="text-sm font-semibold text-error"
            id={errorId}
            role="alert"
          >
            {error ?? applyError}
          </p>
        )}
        <div className="modal-action flex flex-wrap items-center gap-2 max-sm:[&_.btn]:btn-sm">
          <button
            className="btn btn-ghost mr-auto"
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          {onBack && (
            <button className="btn" onClick={onBack} type="button">
              Back
            </button>
          )}
          <button
            aria-describedby={error ? errorId : undefined}
            className="btn btn-primary"
            disabled={!!error || (!onNext && !changes.length)}
            onClick={() => {
              if (onNext) {
                onNext();
                return;
              }
              const result = onApply(changeFunding(appointment.id, changes));
              if (result.ok) {
                onClose();
              } else {
                setApplyError(result.error);
              }
            }}
            type="button"
          >
            {nextLabel ?? 'Apply to draft'}
          </button>
        </div>
      </div>
    </ProjectionDialog>
  );
}
