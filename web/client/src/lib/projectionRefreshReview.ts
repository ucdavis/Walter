import { formatCurrency } from '@/lib/currency.ts';
import { getProjectionForecastWindow } from '@/lib/piProjection.ts';
import { changeDate } from '@/lib/projectionChanges.ts';
import type { RefreshSummary } from '@/lib/projectionRefresh.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import type { ProjectionDraft } from '@/queries/projections.ts';

const monthLabel = (month: string) =>
  changeDate(`${month}-01`).replace(/ \d+,/, '');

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
  const addsPeople = after.content.appointments.some(
    ({ id }) => !people.has(id)
  );
  const startedHires = addsPeople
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
    ...summary.missingAppointmentIds.map(
      (id) =>
        `${person(id).name} is not in the current source data. Their last known values stay in the plan.`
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
