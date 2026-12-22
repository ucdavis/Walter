import {
  getProjectionForecastWindow,
  salaryRaiseFactor,
} from '@/lib/piProjection.ts';
import { compareAllocationSchedules } from '@/lib/projectionAllocations.ts';
import { DEFAULT_FORECAST_MONTHS } from '@/lib/projectionDetails.ts';
import { sourceKey } from '@/lib/projectionSources.ts';
import type {
  CapturedAppointment,
  ProjectionAppointment,
  ProjectionDraft,
  ProjectionFundingAllocation,
  ProjectionFundingSource,
  ProjectionSeedResponse,
} from '@/queries/projections.ts';

export interface RefreshSummary {
  addedAppointmentIds: number[];
  /** One-time expenses that were in the forecast and now fall before it. */
  elapsedExpenses: { expenseId: number; fundingSourceId: number }[];
  /** The old end month has passed, so the plan got the default length. */
  endMonthReset: boolean;
  missingAppointmentIds: number[];
  /** People whose split stays because it charges a project missing from the source. */
  missingFundingIds: number[];
  missingSourceIds: number[];
  raisedSalaries: { after: number; appointmentId: number; before: number }[];
  /** A null category is a general-pool adjustment. */
  removedAdjustments: {
    amount: number;
    expenditureCategory: string | null;
    fundingSourceId: number;
  }[];
  /** People missing at an earlier refresh. */
  returnedAppointmentIds: number[];
  startedPlannedSourceIds: number[];
  /** Existing people whose split or pay the source could not supply. */
  unavailableFundingIds: number[];
  unavailablePayIds: number[];
}

type Allocations = ProjectionFundingAllocation[] | null;
type SourceIds = Map<number, number>;

const isImported = (source: ProjectionFundingSource) =>
  source.sourceKind === 'Task';
const personKey = (person: ProjectionAppointment) =>
  JSON.stringify([person.employeeId, person.positionNumber]);
/** Captured originals leave out the employee ID. */
const capturedKey = (person: CapturedAppointment) =>
  JSON.stringify([person.name, person.positionNumber]);

/** Uses the plan's source IDs and drops projects outside the plan; outside funding stays. */
function mapAllocations(allocations: Allocations, ids: SourceIds): Allocations {
  return (
    allocations?.flatMap((allocation) => {
      const id =
        allocation.fundingSourceId === null
          ? null
          : ids.get(allocation.fundingSourceId);
      return id === undefined ? [] : [{ ...allocation, fundingSourceId: id }];
    }) ?? null
  );
}

/** Keeps edited dates, or both plan dates when mixing them with source dates would cross. */
function mergeDates(
  plan: { endDate: string | null; startDate: string | null },
  original: { endDate: string | null; startDate: string | null },
  fresh: { endDate: string | null; startDate: string | null }
) {
  const startDate =
    plan.startDate === original.startDate ? fresh.startDate : plan.startDate;
  const endDate =
    plan.endDate === original.endDate ? fresh.endDate : plan.endDate;
  return startDate && endDate && startDate > endDate
    ? { endDate: plan.endDate, startDate: plan.startDate }
    : { endDate, startDate };
}

function mergeSource(
  source: ProjectionFundingSource,
  fresh: ProjectionFundingSource
): ProjectionFundingSource {
  return {
    ...fresh,
    ...mergeDates(
      source,
      {
        endDate: source.capturedEndDate,
        startDate: source.capturedStartDate,
      },
      { endDate: fresh.capturedEndDate, startDate: fresh.capturedStartDate }
    ),
    // Changes made in AE because of the plan would otherwise count twice.
    balanceAdjustment: 0,
    categoryAdjustments: [],
    expenses: source.expenses,
    historicalExpenseOverrides: source.historicalExpenseOverrides,
    id: source.id,
    name: source.name,
    taskName: source.taskName,
  };
}

/** Compares annual cents, as displayed, because editors divide annual pay by 12. */
const samePay = (a: number | null, b: number | null) =>
  a === b ||
  (a !== null && b !== null && Math.round(a * 1200) === Math.round(b * 1200));

const keepsPay = (
  person: ProjectionAppointment,
  original: CapturedAppointment,
  captured: CapturedAppointment
) =>
  captured.monthlySalary === null ||
  (person.monthlySalary !== original.monthlySalary &&
    !samePay(person.monthlySalary, captured.monthlySalary));

function mergePerson(
  person: ProjectionAppointment,
  original: CapturedAppointment,
  fresh: ProjectionAppointment,
  captured: CapturedAppointment,
  keepSplit: boolean
): ProjectionAppointment {
  const pick = <K extends 'cbrRate' | 'fte'>(key: K) =>
    person[key] === original[key] ? captured[key] : person[key];
  return {
    ...fresh,
    ...mergeDates(person, original, captured),
    allocations: keepSplit ? person.allocations : captured.allocations!,
    cbrRate: pick('cbrRate'),
    colaMonth: person.colaMonth,
    colaRate: person.colaRate,
    feeRemissionMonthly: person.feeRemissionMonthly,
    fte: pick('fte'),
    hasUnmatchedFunding: keepSplit
      ? person.hasUnmatchedFunding
      : fresh.hasUnmatchedFunding,
    id: person.id,
    monthlySalary: keepsPay(person, original, captured)
      ? person.monthlySalary
      : captured.monthlySalary,
  };
}

function mergeSources(plan: ProjectionDraft, seed: ProjectionSeedResponse) {
  const fresh = new Map(
    seed.draft.content.fundingSources.map((source) => [
      sourceKey(source),
      source,
    ])
  );
  const missingSourceIds: number[] = [];
  const removedAdjustments: RefreshSummary['removedAdjustments'] = [];
  const fundingSources = plan.content.fundingSources.map((source) => {
    if (!isImported(source)) {
      return source;
    }
    const match = fresh.get(sourceKey(source));
    if (!match) {
      missingSourceIds.push(source.id);
      return source;
    }
    const adjustments = [
      { amount: source.balanceAdjustment, expenditureCategory: null },
      ...source.categoryAdjustments,
    ];
    for (const { amount, expenditureCategory } of adjustments) {
      if (amount !== 0) {
        removedAdjustments.push({
          amount,
          expenditureCategory,
          fundingSourceId: source.id,
        });
      }
    }
    return mergeSource(source, match);
  });
  return { fundingSources, missingSourceIds, removedAdjustments };
}

function mergePeople(
  plan: ProjectionDraft,
  seed: ProjectionSeedResponse,
  fundingSources: ProjectionFundingSource[],
  missingSourceIds: number[]
) {
  const { appointments, comparison } = plan.content;
  const planIds = new Map(
    fundingSources
      .filter(isImported)
      .map((source) => [sourceKey(source), source.id])
  );
  const idsFor = (sources: Parameters<typeof sourceKey>[0][]): SourceIds =>
    new Map(
      sources.flatMap((source) => {
        const id = planIds.get(sourceKey(source));
        return id === undefined ? [] : [[source.id, id] as const];
      })
    );
  const originalIds = idsFor(comparison.fundingSources);
  const freshIds = idsFor(seed.draft.content.fundingSources);
  const captures = new Map(
    seed.draft.content.comparison.appointments.map((captured) => [
      captured.id,
      {
        ...captured,
        allocations: mapAllocations(captured.allocations, freshIds),
      },
    ])
  );
  const unmatched = new Map(
    seed.draft.content.appointments.map((person) => [personKey(person), person])
  );
  const originals = new Map(comparison.appointments.map((a) => [a.id, a]));
  const captured: CapturedAppointment[] = [];
  const missingAppointmentIds: number[] = [];
  const missingFundingIds: number[] = [];
  const returnedAppointmentIds: number[] = [];
  const raisedSalaries: RefreshSummary['raisedSalaries'] = [];
  const unavailableFundingIds: number[] = [];
  const unavailablePayIds: number[] = [];

  /** The base month moves with the capture, so kept pay must carry raises it passes. */
  function carryRaises(person: ProjectionAppointment) {
    const before = person.monthlySalary;
    const factor = salaryRaiseFactor(
      person,
      plan.seededAt.slice(0, 7),
      seed.draft.seededAt.slice(0, 7)
    );
    if (!before || factor === 1) {
      return person;
    }
    const after = before * factor;
    raisedSalaries.push({ after, appointmentId: person.id, before });
    return { ...person, monthlySalary: after };
  }

  const merged = appointments.map((person) => {
    if (!person.isSeeded) {
      return carryRaises(person);
    }
    const stored = originals.get(person.id);
    originals.delete(person.id);
    const fresh = unmatched.get(personKey(person));
    if (!fresh) {
      missingAppointmentIds.push(person.id);
      return carryRaises(person);
    }
    unmatched.delete(personKey(person));
    const capture = captures.get(fresh.id)!;
    captured.push({ ...capture, id: person.id });
    if (capture.monthlySalary === null) {
      unavailablePayIds.push(person.id);
    }
    if (capture.allocations === null) {
      unavailableFundingIds.push(person.id);
    }
    if (!stored) {
      returnedAppointmentIds.push(person.id);
    }
    // Without a stored original, any difference from the source counts as an edit.
    const original = stored
      ? {
          ...stored,
          allocations: mapAllocations(stored.allocations, originalIds),
        }
      : capture;
    const editedSplit =
      compareAllocationSchedules(original.allocations, person.allocations)
        .length > 0;
    // The source reports these shares as outside funding, which would drop their cost.
    const chargesMissing = person.allocations.some(
      ({ fundingSourceId }) =>
        fundingSourceId !== null && missingSourceIds.includes(fundingSourceId)
    );
    if (chargesMissing && capture.allocations !== null) {
      missingFundingIds.push(person.id);
    }
    const next = mergePerson(
      person,
      original,
      fresh,
      capture,
      editedSplit || chargesMissing || capture.allocations === null
    );
    return keepsPay(person, original, capture) ? carryRaises(next) : next;
  });

  // Whatever is left in the originals was removed from the plan on purpose.
  const removed = new Map(
    [...originals.values()].map((a) => [capturedKey(a), a])
  );
  const roster = new Map(
    seed.roster.map((entry) => [entry.appointmentId, entry.fundingSourceIds])
  );
  const addedAppointmentIds: number[] = [];
  let lastAppointmentId = plan.content.lastAppointmentId;
  for (const fresh of unmatched.values()) {
    const capture = captures.get(fresh.id)!;
    const removedOriginal = removed.get(capturedKey(capture));
    if (removedOriginal) {
      removed.delete(capturedKey(capture));
      captured.push({ ...capture, id: removedOriginal.id });
    } else if (roster.get(fresh.id)?.some((id) => freshIds.has(id))) {
      const id = ++lastAppointmentId;
      captured.push({ ...capture, id });
      merged.push({ ...fresh, allocations: capture.allocations ?? [], id });
      addedAppointmentIds.push(id);
    }
  }
  const retained = [...removed.values()];
  const retainedSourceIds = new Set(
    retained.flatMap((a) => a.allocations?.map((f) => f.fundingSourceId) ?? [])
  );
  const currentSources = fundingSources
    .filter(isImported)
    .map(({ id, name, projectNumber, taskNumber }) => ({
      id,
      name,
      projectNumber,
      taskNumber,
    }));
  const currentIds = new Set(currentSources.map(({ id }) => id));
  return {
    appointments: merged,
    comparison: {
      appointments: [...captured, ...retained],
      fundingSources: [
        ...currentSources,
        ...comparison.fundingSources.filter(
          ({ id }) => retainedSourceIds.has(id) && !currentIds.has(id)
        ),
      ],
    },
    lastAppointmentId,
    summary: {
      addedAppointmentIds,
      missingAppointmentIds,
      missingFundingIds,
      raisedSalaries,
      returnedAppointmentIds,
      unavailableFundingIds,
      unavailablePayIds,
    },
  };
}

const monthIndex = (month: string) =>
  Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

/**
 * Combines a saved plan with a later source capture. Edits stay, except budget adjustments on
 * imported projects. A new person's salary may still be null. Inputs are never changed.
 */
export function mergeRefresh<T extends ProjectionDraft>(
  plan: T,
  seed: ProjectionSeedResponse
): { draft: T; summary: RefreshSummary } {
  const { seededAt } = seed.draft;
  const window = getProjectionForecastWindow(plan);
  const startMonth = seededAt.slice(0, 7);
  const remainingMonths =
    monthIndex(window.endMonth) - monthIndex(startMonth) + 1;
  const endMonthReset = remainingMonths < 1;
  const sources = mergeSources(plan, seed);
  const people = mergePeople(
    plan,
    seed,
    sources.fundingSources,
    sources.missingSourceIds
  );
  return {
    draft: structuredClone({
      ...plan,
      content: {
        ...plan.content,
        appointments: people.appointments,
        comparison: people.comparison,
        forecastMonths: endMonthReset
          ? DEFAULT_FORECAST_MONTHS
          : remainingMonths,
        fundingSources: sources.fundingSources,
        lastAppointmentId: people.lastAppointmentId,
      },
      seededAt,
    }),
    summary: {
      ...people.summary,
      elapsedExpenses: plan.content.fundingSources.flatMap((source) =>
        source.expenses
          .filter(({ kind, startMonth: month }) => {
            const expenseMonth = month.slice(0, 7);
            return (
              kind === 'OneTime' &&
              expenseMonth >= window.startMonth &&
              expenseMonth < startMonth
            );
          })
          .map(({ id }) => ({ expenseId: id, fundingSourceId: source.id }))
      ),
      endMonthReset,
      missingSourceIds: sources.missingSourceIds,
      removedAdjustments: sources.removedAdjustments,
      startedPlannedSourceIds: plan.content.fundingSources
        .filter(
          (source) =>
            !isImported(source) &&
            source.startDate !== null &&
            source.startDate < seededAt.slice(0, 10)
        )
        .map(({ id }) => id),
    },
  };
}
