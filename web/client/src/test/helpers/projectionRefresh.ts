import type {
  Projection,
  ProjectionDraft,
  ProjectionFundingSource,
  ProjectionSeedResponse,
} from '@/queries/projections.ts';
import { createSalaryExample } from '@/test/fixtures/projections.ts';

export function createRefreshExample(): Projection {
  const plan = createSalaryExample();
  plan.content.appointments[0].employeeId = 'E1';
  return plan;
}

/** A later capture of the same data. Its IDs differ from the plan's, as a real capture's do. */
export function seedFor(
  plan: ProjectionDraft,
  at = '2026-03-10T00:00:00Z'
): ProjectionSeedResponse {
  const { content, name } = structuredClone(plan);
  const sourceIds = new Map([
    [1, 12],
    [2, 11],
  ]);
  for (const source of [
    ...content.fundingSources,
    ...content.comparison.fundingSources,
  ]) {
    source.id = sourceIds.get(source.id)!;
  }
  for (const source of content.fundingSources) {
    source.capturedAt = at;
  }
  for (const person of [
    ...content.appointments,
    ...content.comparison.appointments,
  ]) {
    person.id = 1;
    for (const allocation of person.allocations ?? []) {
      allocation.fundingSourceId = sourceIds.get(allocation.fundingSourceId!)!;
    }
  }
  return {
    draft: {
      content: { ...content, lastAppointmentId: 1, lastFundingSourceId: 12 },
      name,
      seededAt: at,
    },
    roster: [{ appointmentId: 1, fundingSourceIds: [12, 11] }],
  };
}

export function addSeedSource(
  seed: ProjectionSeedResponse,
  id: number,
  projectNumber: string
): ProjectionFundingSource {
  const { content } = seed.draft;
  const source = {
    ...structuredClone(content.fundingSources[0]),
    id,
    name: projectNumber,
    projectName: projectNumber,
    projectNumber,
  };
  content.fundingSources.push(source);
  content.comparison.fundingSources.push({
    id,
    name: projectNumber,
    projectNumber,
    taskNumber: null,
  });
  return source;
}

export function addSeedPerson(
  seed: ProjectionSeedResponse,
  {
    employeeId,
    id,
    monthlySalary = 5000,
    sourceId,
  }: {
    employeeId: string;
    id: number;
    monthlySalary?: number | null;
    sourceId: number;
  }
) {
  const { content } = seed.draft;
  const person = {
    ...structuredClone(content.appointments[0]),
    allocations: [
      { endDate: null, fundingSourceId: sourceId, percent: 1, startDate: null },
    ],
    employeeId,
    id,
    monthlySalary,
    name: `Person ${employeeId}`,
    positionNumber: `POSITION-${employeeId}`,
  };
  content.appointments.push(person);
  const {
    employeeId: _employeeId,
    hasUnmatchedFunding: _hasUnmatchedFunding,
    isSeeded: _isSeeded,
    ...captured
  } = structuredClone(person);
  content.comparison.appointments.push(captured);
  seed.roster.push({ appointmentId: id, fundingSourceIds: [sourceId] });
}
