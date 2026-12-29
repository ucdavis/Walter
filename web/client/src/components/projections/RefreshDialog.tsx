import { useId, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChangeTable } from '@/components/projections/ChangeTable.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import { useProjectionSession } from '@/components/projections/ProjectionSession.tsx';
import { RefreshReview } from '@/components/projections/RefreshReview.tsx';
import { formatCurrency } from '@/lib/currency.ts';
import {
  computePiProjection,
  getProjectionForecastWindow,
} from '@/lib/piProjection.ts';
import { compareAllocationSchedules } from '@/lib/projectionAllocations.ts';
import { validateProjectionAppointments } from '@/lib/projectionAppointments.ts';
import {
  appointmentAssumptions,
  buildFundingDifferences,
  changeDate,
} from '@/lib/projectionChanges.ts';
import { mergeRefresh } from '@/lib/projectionRefresh.ts';
import {
  oldBalanceWarnings,
  refreshReviewItems,
} from '@/lib/projectionRefreshReview.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import { getFundingSourceOutlook } from '@/lib/projectionWorkspace.ts';
import type { ProjectionSeedResponse } from '@/queries/projections.ts';

const columns = { afterHeading: 'After refresh', beforeHeading: 'Now' };

/** Null when blank or not a valid amount. */
function monthlySalary(annual = '') {
  const value = annual.trim();
  return /^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(value)
    ? Number(value.replaceAll(',', '')) / 12
    : null;
}

const byId = <T extends { id: number }>(rows: T[]) =>
  new Map(rows.map((row) => [row.id, row]));

function RefreshPreview({
  onClose,
  onRefreshed,
  seed,
}: {
  onClose: () => void;
  onRefreshed: (review: string[]) => void;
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
  const oldBalances = useMemo(
    () => oldBalanceWarnings(before, summary),
    [before, summary]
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
      note: oldBalances.find(({ sourceId }) => sourceId === source.id)?.note,
    }));
  }, [after, before, oldBalances]);

  const review = refreshReviewItems(before, after, summary);
  const differentSplits = buildFundingDifferences(after).people;
  const window = getProjectionForecastWindow(after);
  const previous = byId(before.content.appointments);
  const added = after.content.appointments.filter(
    ({ id }) => !previous.has(id)
  );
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
  const missingSources = new Set(summary.missingSourceIds);
  const adjusted = before.content.fundingSources.flatMap((source) => {
    if (source.sourceKind !== 'Task' || missingSources.has(source.id)) {
      return [];
    }
    const rows = [
      { amount: source.balanceAdjustment, expenditureCategory: null },
      ...source.categoryAdjustments,
    ]
      .filter(({ amount }) => amount !== 0)
      .map(({ amount, expenditureCategory }) => ({
        after: 'PPM budget',
        before: (amount > 0 ? '+' : '') + formatCurrency(amount),
        label: expenditureCategory ?? 'Available balance',
      }));
    return rows.length ? [{ label: sourceLabel(source), rows }] : [];
  });
  const invalidPay = (personId: number) =>
    Boolean(salaries[personId]?.trim()) &&
    monthlySalary(salaries[personId]) === null;
  const problem = needsPay.some(({ id: personId }) => invalidPay(personId))
    ? 'Enter a salary of zero or more, with up to two decimal places.'
    : validateProjectionAppointments(after);

  async function submit() {
    // A conflict opens its own dialog; a failed request can be retried here.
    setFailed(false);
    const outcome = await refresh(after);
    if (outcome === 'failed') {
      setFailed(true);
      return;
    }
    if (outcome === 'saved') {
      onRefreshed([
        ...oldBalances.map(({ text, title }) => `${title}. ${text}`),
        ...review,
      ]);
    }
    onClose();
  }

  return (
    <div className="grid grid-cols-1 gap-6">
      {oldBalances.map(({ sourceId, text, title }) => (
        <section
          className="rounded-lg border border-error bg-error/10 p-4"
          key={sourceId}
        >
          <h3 className="font-semibold text-error">{title}</h3>
          <p className="mt-1 text-sm">{text}</p>
        </section>
      ))}
      <p>
        Source data as of {changeDate(after.seededAt)}. The plan will run from{' '}
        {fundingMonthLabel(window.startMonth)} through{' '}
        {fundingMonthLabel(window.endMonth)}.
        {window.endMonth !== getProjectionForecastWindow(before).endMonth &&
          ' The old end month has passed, so the plan now runs 12 months.'}
      </p>
      <div>
        <p>
          Funding splits you edited in this plan don&apos;t change. To use the
          UCPath split instead, go to Staffing after refreshing.
        </p>
        {differentSplits.length > 0 && (
          <>
            <p className="mt-2 text-sm font-semibold" id={`${id}-splits`}>
              Still different from UCPath
            </p>
            <ul
              aria-labelledby={`${id}-splits`}
              className="mt-1 list-disc space-y-1 pl-5 text-sm"
            >
              {differentSplits.map(({ appointment }) => (
                <li key={appointment.id}>{appointment.name}</li>
              ))}
            </ul>
          </>
        )}
      </div>
      <RefreshReview items={review} />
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
      {(added.length > 0 || changedPeople.length > 0) && (
        <section>
          <h3 className="font-semibold">People</h3>
          {added.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {added.map((person) => (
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
                aria-describedby={
                  invalidPay(person.id) ? `${id}-problem` : undefined
                }
                aria-invalid={invalidPay(person.id)}
                aria-required
                className="input input-bordered w-full"
                inputMode="decimal"
                onChange={({ target }) =>
                  setSalaries((current) => ({
                    ...current,
                    [person.id]: target.value,
                  }))
                }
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
                  Funding split will be updated from UCPath.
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
export function RefreshDialog({
  onClose,
  onRefreshed,
}: {
  onClose: () => void;
  /** Receives the lines that still need review. */
  onRefreshed: (review: string[]) => void;
}) {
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
        <RefreshPreview
          onClose={onClose}
          onRefreshed={onRefreshed}
          seed={source.data}
        />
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
