import { formatCurrency } from '@/lib/currency.ts';
import {
  getProjectionForecastWindow,
  salaryRaiseFactor,
} from '@/lib/piProjection.ts';
import { compareAllocationSchedules } from '@/lib/projectionAllocations.ts';
import { changeDate } from '@/lib/projectionChanges.ts';
import { samePay, type RefreshSummary } from '@/lib/projectionRefresh.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import {
  orderedTimestamp,
  type ProjectionDraft,
} from '@/queries/projections.ts';

const monthLabel = (month: string) =>
  changeDate(`${month}-01`).replace(/ \d+,/, '');

const raiseMonth = (month: number) =>
  new Date(Date.UTC(2000, month - 1)).toLocaleDateString('en-US', {
    month: 'long',
    timeZone: 'UTC',
  });

/** One line for each thing a refresh cannot settle by itself. */
export function refreshReviewItems(
  before: ProjectionDraft,
  after: ProjectionDraft,
  summary: RefreshSummary
): string[] {
  const people = new Map(before.content.appointments.map((p) => [p.id, p]));
  const sources = new Map(before.content.fundingSources.map((s) => [s.id, s]));
  const person = (id: number) => people.get(id)!;
  const source = (id: number) => sourceLabel(sources.get(id)!);
  const today = after.seededAt.slice(0, 10);
  const firstMonth = today.slice(0, 7);
  const previousFirstMonth = getProjectionForecastWindow(before).startMonth;
  const missingPeople = new Set(summary.missingAppointmentIds);
  const missingSources = new Set(summary.missingSourceIds);
  const unavailablePay = new Set(summary.unavailablePayIds);
  const originals = new Map(
    before.content.comparison.appointments.map((p) => [p.id, p])
  );
  const captured = new Map(
    after.content.comparison.appointments.map((p) => [p.id, p])
  );
  const added = after.content.appointments.filter(({ id }) => !people.has(id));
  const addedEmployees = new Set(added.map(({ employeeId }) => employeeId));
  const changedPosition = (id: number) => {
    const { employeeId } = person(id);
    return employeeId !== null && addedEmployees.has(employeeId);
  };
  const returnedSources = new Set(
    before.content.fundingSources
      .filter(
        ({ capturedAt, id, sourceKind }) =>
          sourceKind === 'Task' &&
          !missingSources.has(id) &&
          orderedTimestamp(capturedAt) < orderedTimestamp(before.seededAt)
      )
      .map(({ id }) => id)
  );
  // People compared with the source at both refreshes.
  const compared = after.content.appointments.flatMap((now) => {
    const original = originals.get(now.id);
    const source = captured.get(now.id);
    return people.has(now.id) && original && source
      ? [{ now, original, source }]
      : [];
  });
  const pastRaises = compared.filter(
    ({ now, original, source }) =>
      now.monthlySalary !== null &&
      samePay(now.monthlySalary, source.monthlySalary) &&
      samePay(original.monthlySalary, source.monthlySalary) &&
      salaryRaiseFactor(now, before.seededAt.slice(0, 7), firstMonth) !== 1
  );
  const newPay = compared.filter(
    ({ now, original, source }) =>
      original.monthlySalary === null &&
      source.monthlySalary !== null &&
      !samePay(now.monthlySalary, source.monthlySalary)
  );
  const newSplits = compared.filter(
    ({ now, original, source }) =>
      source.allocations !== null &&
      (original.allocations === null ||
        now.allocations.some(
          ({ fundingSourceId: id }) => id !== null && returnedSources.has(id)
        )) &&
      compareAllocationSchedules(source.allocations, now.allocations).length > 0
  );
  const startedHires = added.length
    ? before.content.appointments.filter(
        ({ isSeeded, startDate }) =>
          !isSeeded && startDate !== null && startDate <= today
      )
    : [];
  return [
    ...startedHires.map(
      ({ name }) =>
        `${name} is a planned hire who should have started. If they are the same person as someone this refresh adds, remove the planned hire so the cost is not counted twice.`
    ),
    ...added
      .filter(({ id }) => captured.get(id)?.allocations === null)
      .map(
        ({ name }) =>
          `The source has no funding split for ${name}, who is new to this plan. Assign funding in Staffing, or their cost is not counted.`
      ),
    ...summary.missingAppointmentIds.map((id) =>
      changedPosition(id)
        ? `${person(id).name} has a new position in the source, so a new appointment is added. If it replaces the old one, remove the old appointment so the cost is not counted twice.`
        : `${person(id).name} is not in the current source data. Their last known values stay in the plan.`
    ),
    ...summary.missingSourceIds.map(
      (id) =>
        `${source(id)} is not in the current source data. Its last known balance stays in the plan.`
    ),
    ...summary.returnedAppointmentIds.map(
      (id) =>
        `${person(id).name} is back in the source data. Any values that differ stay in the plan and are listed in Plan changes.`
    ),
    ...summary.missingFundingIds.map(
      (id) =>
        `${person(id).name} is paid from a project that is not in the current source data. The plan's split stays.`
    ),
    ...summary.unavailablePayIds.map(
      (id) =>
        `The source has no salary for ${person(id).name}. The plan's salary stays.`
    ),
    ...summary.unavailableFundingIds.map(
      (id) =>
        `The source has no funding split for ${person(id).name}. The plan's split stays.`
    ),
    ...newPay.map(
      ({ now }) =>
        `The source now has a salary for ${now.name}. The plan's salary stays; compare them in Plan changes.`
    ),
    ...newSplits.map(
      ({ now }) =>
        `The source now has a different funding split for ${now.name}. The plan's split stays; compare them in Plan changes.`
    ),
    ...pastRaises.map(
      ({ now }) =>
        `${now.name} was due a raise by ${monthLabel(firstMonth)}, but the source still has ${formatCurrency(now.monthlySalary! * 12)} a year. The plan now uses that pay with no raise until the following ${raiseMonth(now.colaMonth)}. If the raise is still coming, update their salary.`
    ),
    ...summary.raisedSalaries.map((raise) => {
      const { id, isSeeded, name } = person(raise.appointmentId);
      const edited =
        isSeeded && !missingPeople.has(id) && !unavailablePay.has(id);
      return `${name}'s ${edited ? 'edited ' : ''}salary goes from ${formatCurrency(raise.before * 12)} to ${formatCurrency(raise.after * 12)} a year to include a raise since the last refresh.`;
    }),
    ...after.content.fundingSources.flatMap(({ expenses, id, sourceKind }) =>
      expenses
        .filter(({ kind }) => kind === 'OneTime')
        .flatMap(({ description, startMonth }) => {
          const month = startMonth.slice(0, 7);
          if (month >= previousFirstMonth && month < firstMonth) {
            return [
              `${description} is dated before ${monthLabel(firstMonth)}, so it leaves the forecast.`,
            ];
          }
          // Only a refreshed balance can already include this month's spending.
          return month === firstMonth &&
            sourceKind === 'Task' &&
            !missingSources.has(id)
            ? [
                `${description} is planned for ${monthLabel(firstMonth)}. If it has already been charged, remove it so it is not counted twice.`,
              ]
            : [];
        })
    ),
    ...after.content.fundingSources
      .filter(
        ({ sourceKind, startDate }) =>
          sourceKind !== 'Task' && startDate !== null && startDate < today
      )
      .map(
        ({ id }) =>
          `${source(id)} has already started. Its full planned amount still counts, so check that it is not overstated.`
      ),
  ];
}
