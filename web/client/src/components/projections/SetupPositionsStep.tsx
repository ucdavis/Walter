import { PlusIcon } from '@heroicons/react/24/outline';
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import {
  AppointmentEditor,
  type AppointmentEditorHandle,
} from '@/components/projections/AppointmentEditor.tsx';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import { formatProjectionCurrency as formatCurrency } from '@/components/projections/projectionFormatting.ts';
import { formatDate } from '@/lib/date.ts';
import {
  addProjectionAppointment,
  editProjectionAppointment,
  removeProjectionAppointment,
  type AppointmentOperation,
  type AppointmentOperationResult,
} from '@/lib/projectionAppointments.ts';
import type {
  PendingAppointmentEditor,
  ProjectionSession,
} from '@/lib/projectionWorkspace.ts';
import type { ProjectionDraft } from '@/queries/projections.ts';

const percent = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
  style: 'percent',
});

export interface SetupPositionsStepHandle {
  read: () => PendingAppointmentEditor | null;
}

/** Setup-only position list: salary and benefit details, no funding splits. */
export function SetupPositionsStep<T extends ProjectionDraft>({
  onOperation,
  ref,
  session,
}: {
  onOperation: (
    operation: AppointmentOperation
  ) => AppointmentOperationResult<T>;
  ref?: Ref<SetupPositionsStepHandle>;
  session: ProjectionSession<T>;
}) {
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<AppointmentEditorHandle>(null);
  const { appointments } = session.draft.content;
  const appointment = appointments.find(({ id }) => id === editing);
  const removed = appointments.find(({ id }) => id === removing);
  useImperativeHandle(ref, () => ({
    read: () => editorRef.current?.read() ?? null,
  }));
  function apply(operation: AppointmentOperation) {
    const result = onOperation(operation);
    setError(result.ok ? null : result.error);
    return result;
  }
  return (
    <div>
      {appointments.length === 0 ? (
        <p className="rounded-lg border border-main-border p-4">
          No one is paid from these funding sources yet. Add a position if you
          plan to hire.
        </p>
      ) : (
        <ul className="grid gap-3">
          {appointments.map((item) => (
            <li
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-main-border p-4"
              key={item.id}
            >
              <div className="min-w-0">
                <h3 className="text-base font-semibold">{item.name}</h3>
                {item.title && (
                  <p className="text-sm text-base-content/70">{item.title}</p>
                )}
                <p className="mt-1 text-sm text-base-content/85">
                  <span
                    className={`mr-6 inline-block ${item.monthlySalary === null ? 'font-medium text-error' : ''}`}
                  >
                    {item.monthlySalary === null
                      ? 'Salary needed'
                      : `${formatCurrency(item.monthlySalary * 12)} per year`}
                  </span>
                  <span className="mr-6 inline-block">
                    {percent.format(item.cbrRate)} CBR
                  </span>
                  <span className="mr-6 inline-block">
                    {percent.format(item.fte)} time
                  </span>
                  <span className="inline-block">
                    {item.endDate
                      ? `Ends ${formatDate(item.endDate)}`
                      : 'No Position End Date'}
                  </span>
                </p>
                {item.allocations.length === 0 && (
                  <p className="mt-1 text-sm text-base-content/70">
                    Not charged to any funding yet. You can choose which funding
                    pays for this position after the plan is created.
                  </p>
                )}
              </div>
              <button
                aria-label={`Edit ${item.name}`}
                className="btn btn-sm"
                id={`edit-appointment-${item.id}`}
                onClick={() => setEditing(item.id)}
                type="button"
              >
                Edit
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        className="btn mt-4"
        id="add-hypothetical-hire"
        onClick={() => setEditing('new')}
        type="button"
      >
        <PlusIcon aria-hidden="true" className="size-5" />
        Add a planned hire
      </button>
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
          onApply={(inputs) =>
            apply((current) =>
              appointment
                ? editProjectionAppointment(current, appointment.id, inputs)
                : addProjectionAppointment(current, inputs)
            )
          }
          onClose={() => setEditing(null)}
          onRemove={appointment ? () => setRemoving(appointment.id) : undefined}
          ref={editorRef}
          snapshotMonth={session.draft.seededAt.slice(0, 7)}
        />
      )}
      {removed && (
        <ProjectionDialog
          onClose={() => setRemoving(null)}
          title="Remove position?"
        >
          <p className="mt-4">
            Leave {removed.name} out of this plan? Anything already spent on
            this position stays in the numbers.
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
                  setEditing(null);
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
