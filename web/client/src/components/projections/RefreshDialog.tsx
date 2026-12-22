import { useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChangeTable } from '@/components/projections/ChangeTable.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import { useProjectionSession } from '@/components/projections/ProjectionSession.tsx';
import { formatCurrency } from '@/lib/currency.ts';
import {
  computePiProjection,
  getProjectionForecastWindow,
} from '@/lib/piProjection.ts';
import { compareAllocationSchedules } from '@/lib/projectionAllocations.ts';
import { validateProjectionAppointments } from '@/lib/projectionAppointments.ts';
import { appointmentAssumptions, changeDate } from '@/lib/projectionChanges.ts';
import { mergeRefresh, type RefreshSummary } from '@/lib/projectionRefresh.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import { getFundingSourceOutlook } from '@/lib/projectionWorkspace.ts';
import type {
  ProjectionDraft,
  ProjectionSeedResponse,
} from '@/queries/projections.ts';

const columns = { afterHeading: 'After refresh', beforeHeading: 'Now' };

function monthlySalary(annual: string | undefined) {
  const value = annual?.trim() ?? '';
  return /^\d+(\.\d{1,2})?$/.test(value) ? Number(value) / 12 : null;
}

const byId = <T extends { id: number }>(rows: T[]) =>
  new Map(rows.map((row) => [row.id, row]));

/** One line for each thing a refresh cannot settle by itself. */
function reviewItems(
  before: ProjectionDraft,
  after: ProjectionDraft,
  summary: RefreshSummary
) {
  const people = byId(before.content.appointments);
  const sources = byId(before.content.fundingSources);
  const person = (id: number) => people.get(id)!;
  const source = (id: number) => sourceLabel(sources.get(id)!);
  const firstMonth = fundingMonthLabel(after.seededAt.slice(0, 7));
  const missing = new Set(summary.missingAppointmentIds);
  const unavailablePay = new Set(summary.unavailablePayIds);
  return [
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
      const edited = isSeeded && !missing.has(id) && !unavailablePay.has(id);
      return `${name}'s ${edited ? 'edited ' : ''}salary goes from ${formatCurrency(raise.before * 12)} to ${formatCurrency(raise.after * 12)} a year to include a raise since the last refresh.`;
    }),
    ...summary.elapsedExpenses.map(({ expenseId, fundingSourceId }) => {
      const { description } = sources
        .get(fundingSourceId)!
        .expenses.find(({ id }) => id === expenseId)!;
      return `${description} is dated before ${firstMonth}, so it leaves the forecast.`;
    }),
    ...summary.startedPlannedSourceIds.map(
      (id) =>
        `${source(id)} has already started. Its full planned amount still counts, so check that it is not overstated.`
    ),
  ];
}

function RefreshPreview({
  onClose,
  seed,
}: {
  onClose: () => void;
  seed: ProjectionSeedResponse;
}) {
  const { refresh, refreshing, session } = useProjectionSession();
  const { baseline: before } = session;
  const [failed, setFailed] = useState(false);
  const [salaries, setSalaries] = useState<Record<number, string>>({});
  const id = useId();
  const merged = useMemo(() => mergeRefresh(before, seed), [before, seed]);
  const { summary } = merged;
  const needsPay = merged.draft.content.appointments.filter(
    (person) => person.monthlySalary === null
  );
  const after = useMemo(
    () => ({
      ...merged.draft,
      content: {
        ...merged.draft.content,
        appointments: merged.draft.content.appointments.map((person) =>
          person.monthlySalary === null
            ? { ...person, monthlySalary: monthlySalary(salaries[person.id]) }
            : person
        ),
      },
    }),
    [merged, salaries]
  );
  const balances = useMemo(() => {
    const rowsBefore = computePiProjection(before).rows;
    const rowsAfter = computePiProjection(after).rows;
    const end = (rows: typeof rowsBefore, sourceId: number) => {
      const last = getFundingSourceOutlook(rows, sourceId).at(-1);
      return last ? formatCurrency(last.remaining) : null;
    };
    return after.content.fundingSources.map((source) => ({
      after: end(rowsAfter, source.id),
      before: end(rowsBefore, source.id),
      label: sourceLabel(source),
    }));
  }, [after, before]);

  const review = reviewItems(before, after, summary);
  const window = getProjectionForecastWindow(after);
  const added = new Set(summary.addedAppointmentIds);
  const previous = byId(before.content.appointments);
  const changedPeople = after.content.appointments.flatMap((person) => {
    const original = previous.get(person.id);
    if (!original) {
      return [];
    }
    const rows = appointmentAssumptions(original, person).map((row) => ({
      after: row.planned,
      before: row.original,
      label: row.label,
    }));
    const splitChanged =
      compareAllocationSchedules(original.allocations, person.allocations)
        .length > 0;
    return rows.length || splitChanged ? [{ person, rows, splitChanged }] : [];
  });
  const adjusted = after.content.fundingSources.flatMap((source) => {
    const rows = summary.removedAdjustments
      .filter(({ fundingSourceId }) => fundingSourceId === source.id)
      .map(({ amount, expenditureCategory }) => ({
        after: 'Source budget',
        before: (amount > 0 ? '+' : '') + formatCurrency(amount),
        label: expenditureCategory ?? 'Available balance',
      }));
    return rows.length ? [{ label: sourceLabel(source), rows }] : [];
  });
  const problem = validateProjectionAppointments(after);

  async function submit() {
    // A conflict opens its own dialog; a failed request can be retried here.
    setFailed(false);
    if ((await refresh(after)) === 'failed') {
      setFailed(true);
    } else {
      onClose();
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      <p>
        Source data as of {changeDate(after.seededAt)}. The plan will run from{' '}
        {fundingMonthLabel(window.startMonth)} through{' '}
        {fundingMonthLabel(window.endMonth)}.
        {summary.endMonthReset &&
          ' The old end month has passed, so the plan now runs 12 months.'}
      </p>
      {review.length > 0 && (
        <section className="rounded-lg border border-warning p-4">
          <h3 className="font-semibold" id={`${id}-review`}>
            Needs review
          </h3>
          <ul
            aria-labelledby={`${id}-review`}
            className="mt-2 list-disc space-y-1 pl-5 text-sm"
          >
            {review.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </section>
      )}
      {adjusted.length > 0 && (
        <section>
          <h3 className="font-semibold">
            Budget adjustments that will be removed
          </h3>
          {adjusted.map(({ label, rows }, index) => (
            <div className="mt-3" key={index}>
              <ChangeTable
                {...columns}
                label={`Budget adjustments for ${label}`}
                rowHeading={label}
                rows={rows}
              />
            </div>
          ))}
        </section>
      )}
      {(added.size > 0 || changedPeople.length > 0) && (
        <section>
          <h3 className="font-semibold">People</h3>
          {added.size > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {after.content.appointments
                .filter((person) => added.has(person.id))
                .map((person) => (
                  <li key={person.id}>{person.name} will be added.</li>
                ))}
            </ul>
          )}
          {needsPay.map((person) => (
            <label
              className="mt-3 flex max-w-sm flex-col gap-1.5 text-sm font-medium"
              key={person.id}
            >
              Annual salary for {person.name}
              <input
                aria-invalid={monthlySalary(salaries[person.id]) === null}
                className="input input-bordered w-full"
                inputMode="decimal"
                onChange={({ target }) =>
                  setSalaries((current) => ({
                    ...current,
                    [person.id]: target.value,
                  }))
                }
                required
                type="text"
                value={salaries[person.id] ?? ''}
              />
            </label>
          ))}
          {changedPeople.map(({ person, rows, splitChanged }) => (
            <div className="mt-3" key={person.id}>
              {rows.length === 0 && (
                <p className="text-sm font-semibold">{person.name}</p>
              )}
              <ChangeTable {...columns} label={person.name} rows={rows} />
              {splitChanged && (
                <p className="mt-1 text-sm">
                  Funding split will be updated from the source.
                </p>
              )}
            </div>
          ))}
        </section>
      )}
      {balances.length > 0 && (
        <section>
          <h3 className="mb-3 font-semibold">Projects</h3>
          <ChangeTable
            {...columns}
            label="Balance at end of plan"
            rows={balances}
          />
        </section>
      )}
      {problem && (
        <p className="text-error" id={`${id}-problem`}>
          {problem}
        </p>
      )}
      {failed && (
        <p className="text-error" role="alert">
          Refresh was not confirmed. Your plan here is unchanged. Try again.
        </p>
      )}
      <div className="modal-action mt-0">
        <button
          className="btn btn-ghost"
          disabled={refreshing}
          onClick={onClose}
          type="button"
        >
          Cancel
        </button>
        <button
          aria-describedby={problem ? `${id}-problem` : undefined}
          className="btn btn-primary"
          disabled={refreshing || Boolean(problem)}
          onClick={() => void submit()}
          type="button"
        >
          {refreshing ? 'Refreshing...' : 'Refresh plan'}
        </button>
      </div>
    </div>
  );
}

/** Loads source data once, so what is saved is exactly what was previewed. */
export function RefreshDialog({ onClose }: { onClose: () => void }) {
  const { loadSource, refreshing } = useProjectionSession();
  const id = useId();
  const source = useQuery({
    gcTime: 0,
    queryFn: loadSource,
    queryKey: ['projections', 'refresh-source', id],
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: Infinity,
  });
  return (
    <ProjectionDialog
      onClose={() => {
        if (!refreshing) {
          onClose();
        }
      }}
      title="Refresh from source"
    >
      {source.data ? (
        <RefreshPreview onClose={onClose} seed={source.data} />
      ) : source.isError && !source.isFetching ? (
        <>
          <p className="text-error" role="alert">
            Source data could not be loaded. Your plan is unchanged.
          </p>
          <div className="modal-action">
            <button className="btn btn-ghost" onClick={onClose} type="button">
              Cancel
            </button>
            <button
              className="btn btn-primary"
              onClick={() => void source.refetch()}
              type="button"
            >
              Try again
            </button>
          </div>
        </>
      ) : (
        <p role="status">Loading source data...</p>
      )}
    </ProjectionDialog>
  );
}
