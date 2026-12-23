import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  AppointmentEditor,
  type AppointmentEditorHandle,
} from '@/components/projections/AppointmentEditor.tsx';
import {
  AllocationEditor,
  type AllocationEditorHandle,
} from '@/components/projections/AllocationEditor.tsx';
import { AppointmentWorkspace } from '@/components/projections/staffing/AppointmentWorkspace.tsx';
import type { AppointmentSelection } from '@/components/projections/staffing/AppointmentsSidebar.tsx';
import {
  replaceAppointmentFunding,
  type FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import { fundingMonthRange } from '@/components/projections/fundingTimelineDates.ts';
import type {
  AppointmentFundingMonth,
  PiProjectionRow,
} from '@/lib/piProjection.ts';
import { buildSourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import {
  addProjectionAppointment,
  editProjectionAppointment,
  removeProjectionAppointment,
  type AppointmentOperation,
  type AppointmentOperationResult,
} from '@/lib/projectionAppointments.ts';
import type {
  PendingAllocationEditor,
  PendingAppointmentEditor,
  ProjectionSession,
} from '@/lib/projectionWorkspace.ts';
import type { ProjectionDraft } from '@/queries/projections.ts';

export interface StaffingEditorHandle {
  read: () => PendingAppointmentEditor | PendingAllocationEditor | null;
}

export function StaffingEditor<T extends ProjectionDraft>({
  appointmentFunding,
  forecastWindow,
  onOperation,
  onViewSource,
  ref,
  results,
  session,
  target,
}: {
  appointmentFunding: AppointmentFundingMonth[];
  forecastWindow: { endMonth: string; startMonth: string };
  onOperation: (
    operation: AppointmentOperation
  ) => AppointmentOperationResult<T>;
  onViewSource?: (id: number) => void;
  ref?: Ref<StaffingEditorHandle>;
  results: { rows: PiProjectionRow[] };
  session: ProjectionSession<T>;
  target?: {
    fundingDate?: string | null;
    fundingMonth: string | null;
    id: number | null;
    onChange: (id: number | null, month?: string) => void;
  };
}) {
  const { draft } = session;
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [selectedId, select] = useState<AppointmentSelection | undefined>(
    target?.id ?? draft.content.appointments[0]?.id
  );
  const [funding, setFunding] = useState<{
    id: number;
    period: FundingPeriod;
  } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<AppointmentEditorHandle>(null);
  const allocationRef = useRef<AllocationEditorHandle>(null);
  const sourceBalances = buildSourceFundingBalances(
    draft.content.fundingSources,
    results.rows
  );
  const appointment = draft.content.appointments.find(
    ({ id }) =>
      id === (funding || target?.fundingMonth ? null : (target?.id ?? editing))
  );
  const fundingTarget = funding
    ? {
        anchorDate: undefined,
        id: funding.id,
        month: funding.period.startDate.slice(0, 7),
      }
    : target && target.id !== null && target.fundingMonth
      ? {
          anchorDate: target.fundingDate,
          id: target.id,
          month: target.fundingMonth,
        }
      : null;
  const fundingAppointment = draft.content.appointments.find(
    ({ id }) => id === fundingTarget?.id
  );
  const removed = draft.content.appointments.find(({ id }) => id === removing);
  useImperativeHandle(ref, () => ({
    read: () =>
      editorRef.current?.read() ?? allocationRef.current?.read() ?? null,
  }));
  function apply(operation: AppointmentOperation) {
    const result = onOperation(operation);
    setError(result.ok ? null : result.error);
    return result;
  }
  return (
    <div className="@container">
      <AppointmentWorkspace
        months={appointmentFunding}
        onAdd={() => setEditing('new')}
        onEdit={(id) => {
          select(id);
          if (target) {
            target.onChange(id);
          } else {
            setEditing(id);
          }
        }}
        onEditDistribution={(id, period) => setFunding({ id, period })}
        onSelect={select}
        onViewSource={onViewSource}
        plan={draft}
        selectedId={target?.id ?? selectedId}
        sourceBalances={sourceBalances}
        window={{
          endDate: fundingMonthRange(forecastWindow.endMonth).endDate,
          startDate: fundingMonthRange(forecastWindow.startMonth).startDate,
        }}
      />
      {error && (
        <p className="mt-4 text-error" role="alert">
          {error}
        </p>
      )}
      {(appointment || editing === 'new') && (
        <AppointmentEditor
          active={removing === null}
          appointment={appointment}
          key={appointment?.id ?? 'new'}
          onApply={(inputs) => {
            const result = apply((current) =>
              appointment
                ? editProjectionAppointment(current, appointment.id, inputs)
                : addProjectionAppointment(current, inputs)
            );
            if (result.ok && result.appointmentId !== undefined) {
              select(result.appointmentId);
            }
            return result;
          }}
          onClose={() =>
            appointment && target ? target.onChange(null) : setEditing(null)
          }
          onRemove={appointment ? () => setRemoving(appointment.id) : undefined}
          ref={editorRef}
          snapshotMonth={draft.seededAt.slice(0, 7)}
        />
      )}
      {fundingAppointment && fundingTarget && (
        <AllocationEditor
          anchorDate={fundingTarget.anchorDate}
          appointment={fundingAppointment}
          forecastWindow={forecastWindow}
          key={`${fundingAppointment.id}:${fundingTarget.month}:${fundingTarget.anchorDate ?? ''}`}
          month={fundingTarget.month}
          onApply={(range, shares) =>
            apply((current) =>
              replaceAppointmentFunding(
                current,
                fundingAppointment.id,
                range,
                shares,
                funding?.period
              )
            )
          }
          onClose={() => (funding ? setFunding(null) : target?.onChange(null))}
          period={funding?.period}
          plan={draft}
          ref={allocationRef}
        />
      )}
      {removed && (
        <ProjectionDialog
          onClose={() => setRemoving(null)}
          title="Remove appointment?"
        >
          <p className="mt-4">
            Remove {removed.name} and its funding allocations? Recorded
            financial actuals remain unchanged.
          </p>
          <div className="modal-action">
            <button
              className="btn btn-ghost"
              onClick={() => setRemoving(null)}
              type="button"
            >
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                const result = apply((current) =>
                  removeProjectionAppointment(current, removed.id)
                );
                if (result.ok) {
                  setRemoving(null);
                  if (target?.id === removed.id) {
                    target.onChange(null);
                  }
                }
              }}
              type="button"
            >
              Remove
            </button>
          </div>
        </ProjectionDialog>
      )}
    </div>
  );
}
