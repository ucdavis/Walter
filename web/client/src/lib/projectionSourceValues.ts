import { validateAppointmentInputs } from '@/lib/projectionAppointments.ts';
import { currentSourceIds } from '@/lib/projectionChanges.ts';
import type { SourceOperationResult } from '@/lib/projectionSources.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type {
  CapturedAppointment,
  ProjectionDraft,
  ProjectionFundingAllocation,
} from '@/queries/projections.ts';

export type SourceValueTarget =
  | {
      appointmentId: number;
      field: keyof CapturedAppointment;
      kind: 'appointment';
    }
  | { appointmentId: number; kind: 'allocations' }
  | { fundingSourceId: number; kind: 'budget' }
  | { fundingSourceId: number; kind: 'dates' };

const noValue = (system: string) =>
  ({ error: `${system} has no value to use.`, ok: false }) as const;

export const SPLIT_OUTSIDE_PLAN =
  'The UCPath split uses a project that is not in this plan.';

/** The source split with the plan's project IDs, or null if it needs a project outside the plan. */
export function sourceSplit(
  content: ProjectionDraft['content'],
  allocations: ProjectionFundingAllocation[]
): ProjectionFundingAllocation[] | null {
  const ids = currentSourceIds(content);
  const inPlan = new Set(content.fundingSources.map(({ id }) => id));
  const split = allocations.map((allocation) => ({
    ...allocation,
    fundingSourceId:
      allocation.fundingSourceId === null
        ? null
        : ids.get(allocation.fundingSourceId)!,
  }));
  return split.every(({ fundingSourceId: id }) => id === null || inPlan.has(id))
    ? split
    : null;
}

/** Puts one edit back to its captured source value. Changes the draft only. */
export function restoreSourceValue<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  target: SourceValueTarget
): SourceOperationResult<T> {
  const { content } = session.draft;
  function apply(changes: Partial<ProjectionDraft['content']>) {
    return {
      ok: true as const,
      session: {
        ...session,
        draft: { ...session.draft, content: { ...content, ...changes } },
        revision: session.revision + 1,
      },
    };
  }

  if (target.kind === 'budget' || target.kind === 'dates') {
    const source = content.fundingSources.find(
      ({ id }) => id === target.fundingSourceId
    );
    if (!source || source.sourceKind !== 'Task') {
      return noValue('The source');
    }
    const restored = {
      ...source,
      ...(target.kind === 'budget'
        ? { balanceAdjustment: 0, categoryAdjustments: [] }
        : {
            endDate: source.capturedEndDate,
            startDate: source.capturedStartDate,
          }),
    };
    return apply({
      fundingSources: content.fundingSources.map((candidate) =>
        candidate === source ? restored : candidate
      ),
    });
  }

  const person = content.appointments.find(
    ({ id }) => id === target.appointmentId
  );
  const original = content.comparison.appointments.find(
    ({ id }) => id === target.appointmentId
  );
  if (
    !person ||
    !original ||
    (target.kind === 'allocations'
      ? original.allocations === null
      : target.field === 'monthlySalary' && original.monthlySalary === null)
  ) {
    return noValue('UCPath');
  }
  let restored = person;
  if (target.kind === 'allocations') {
    const allocations = sourceSplit(content, original.allocations!);
    if (!allocations) {
      return { error: SPLIT_OUTSIDE_PLAN, ok: false };
    }
    restored = { ...person, allocations };
  } else {
    restored = { ...person, [target.field]: original[target.field] };
    const error = validateAppointmentInputs(restored, !person.isSeeded);
    if (error) {
      return { error, ok: false };
    }
  }
  return apply({
    appointments: content.appointments.map((candidate) =>
      candidate === person ? restored : candidate
    ),
  });
}
