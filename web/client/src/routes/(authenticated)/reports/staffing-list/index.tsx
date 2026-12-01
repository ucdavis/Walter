import { useEffect, useMemo, useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { format, parseISO } from 'date-fns';
import { ExportDataButton } from '@/components/ExportDataButton.tsx';
import { FundTotalsPanel } from '@/components/staffingList/FundTotalsPanel.tsx';
import { StaffingPicker } from '@/components/staffingList/StaffingPicker.tsx';
import { StaffingTable } from '@/components/staffingList/StaffingTable.tsx';
import { SummaryStrip } from '@/components/staffingList/SummaryStrip.tsx';
import type { FundOption } from '@/components/staffingList/WhatIfControls.tsx';
import { joinCodeList, parseCodeList } from '@/lib/departmentBalances.ts';
import {
  EMPTY_WHAT_IF,
  FUND_TOTALS_EXPORT_COLUMNS,
  STAFFING_EXPORT_COLUMNS,
  filterPositions,
  fundTotals,
  groupPositions,
  staffingExportRows,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import {
  PILLS,
  SORTS,
  applyPill,
  plural,
  sortPositions,
  summarizePositions,
  whatIfChangeCount,
  type PillFilter,
  type SortKey,
} from '@/lib/staffingListView.ts';
import { loadWhatIf, pruneStale, saveWhatIf, whatIfStorageKey } from '@/lib/staffingWhatIfStorage.ts';
import type { RouterContext } from '@/main.tsx';
import {
  useStaffingListQuery,
  type StaffingLine,
  type StaffingSelection,
} from '@/queries/staffingList.ts';
import { meQueryOptions } from '@/queries/user.ts';
import { canAccessStaffingList } from '@/shared/auth/roleAccess.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

interface StaffingSearch {
  depts?: string;
  employees?: string;
  outside?: boolean;
}

export const Route = createFileRoute('/(authenticated)/reports/staffing-list/')({
  beforeLoad: async ({ context }: { context: RouterContext }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());

    if (!canAccessStaffingList(user.roles)) {
      throw redirect({ to: '/' });
    }
  },
  component: RouteComponent,
  validateSearch: (search: Record<string, unknown>): StaffingSearch => ({
    depts: joinCodeList(parseCodeList(search.depts)),
    employees: joinCodeList(parseCodeList(search.employees)),
    outside: search.outside === true || search.outside === 'true' ? true : undefined,
  }),
});

const formatLoadedAt = (value: string | null | undefined) => {
  if (!value) {
    return null;
  }
  try {
    return format(parseISO(value), 'MMM d, yyyy h:mm a');
  } catch {
    return null;
  }
};

function RouteComponent() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [filterText, setFilterText] = useState('');
  const [pill, setPill] = useState<PillFilter>('all');
  const [sort, setSort] = useState<SortKey>('name');

  const departments = useMemo(() => parseCodeList(search.depts), [search.depts]);
  const employees = useMemo(() => parseCodeList(search.employees), [search.employees]);
  const selection = useMemo<StaffingSelection | null>(() => {
    if (departments.length > 0) {
      return { codes: departments, kind: 'departments' };
    }
    return employees.length > 0 ? { ids: employees, kind: 'employees' } : null;
  }, [departments, employees]);
  const mode = selection?.kind ?? 'departments';
  const includeOutside = mode === 'employees' || search.outside === true;

  const { data, isError, isFetching, refetch } = useStaffingListQuery(selection);
  const lines = useMemo(() => data ?? [], [data]);
  const positions = useMemo(() => groupPositions(lines), [lines]);
  const shown = useMemo(() => filterPositions(positions, filterText), [positions, filterText]);

  const userId = useUser().id;
  const storageKey = selection ? whatIfStorageKey(userId, selection) : null;
  const [draft, setDraft] = useState<{
    data: StaffingLine[] | undefined;
    dropped: number;
    key: string | null;
    state: WhatIfState;
  }>({ data: undefined, dropped: 0, key: null, state: EMPTY_WHAT_IF });

  // Restore the saved draft when the selection or its data changes, dropping edits to lines that are gone.
  if (draft.key !== storageKey || draft.data !== data) {
    const pruned =
      storageKey && data !== undefined
        ? pruneStale(loadWhatIf(storageKey), groupPositions(data))
        : { dropped: 0, state: EMPTY_WHAT_IF };
    setDraft({ data, dropped: pruned.dropped, key: storageKey, state: pruned.state });
  }
  const { dropped, state } = draft;

  // Only save once data is loaded, so an empty pre-load state never wipes the saved draft.
  useEffect(() => {
    if (draft.key && draft.data !== undefined) {
      saveWhatIf(draft.key, draft.state);
    }
  }, [draft]);

  const updateState = (next: WhatIfState) => {
    setDraft((current) => ({ ...current, state: next }));
  };

  const fundOptions = useMemo<FundOption[]>(() => {
    const byCode = new Map<string, FundOption>();
    for (const line of lines) {
      if (line.fundCode && !byCode.has(line.fundCode)) {
        byCode.set(line.fundCode, { code: line.fundCode, description: line.fundDescription });
      }
    }
    return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [lines]);
  const listed = useMemo(
    () => sortPositions(applyPill(shown, pill, state), sort, state),
    [shown, pill, sort, state]
  );
  const summary = useMemo(() => summarizePositions(positions), [positions]);
  const unsaved = whatIfChangeCount(positions, state);
  const totals = useMemo(
    () => fundTotals(shown, { includeOutside, state }),
    [shown, includeOutside, state]
  );
  const employeeNames = useMemo(
    () => new Map(lines.map((l) => [l.employeeId, l.name])),
    [lines]
  );
  const loadedAt = formatLoadedAt(lines[0]?.loadedAt);

  const setSearch = (next: StaffingSearch) => {
    void navigate({ replace: true, search: next });
  };

  return (
    <main className="container">
      <section className="mt-8 mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="h1">Staffing List</h1>
          <p className="mt-2 max-w-3xl text-base-content/70">
            Everyone funded by the departments you pick, what they cost, and how their pay is
            split across funds.
          </p>
          <p className="mt-1 text-sm text-base-content/60">
            This what-if is a private draft on this computer. It changes nothing in UCPath.
          </p>
        </div>
        {unsaved.changes > 0 ? (
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold">
              {plural(unsaved.changes, 'unsaved change')} · {plural(unsaved.positions, 'position')}
            </span>
            <button
              className="btn btn-outline btn-sm"
              onClick={() => updateState(EMPTY_WHAT_IF)}
              type="button"
            >
              Discard
            </button>
          </div>
        ) : null}
      </section>

      <section className="mb-6 flex flex-col gap-3 rounded-lg border border-base-300 bg-base-100 p-4">
        <StaffingPicker
          departments={departments}
          employeeNames={employeeNames}
          employees={employees}
          onDepartmentsChange={(codes) =>
            setSearch({ depts: joinCodeList(codes), outside: search.outside })
          }
          onEmployeesChange={(ids) => setSearch({ employees: joinCodeList(ids) })}
        />
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {selection?.kind === 'departments' ? (
            <label className="label cursor-pointer gap-2 text-base-content">
              <input
                checked={includeOutside}
                className="toggle toggle-sm"
                onChange={(e) =>
                  setSearch({
                    depts: search.depts,
                    outside: e.target.checked ? true : undefined,
                  })
                }
                type="checkbox"
              />
              <span>
                Include lines paid from funds <strong>outside</strong> these departments
              </span>
            </label>
          ) : null}
          {loadedAt ? (
            <span className="text-base-content/60">
              Funding entries as of {loadedAt} ·{' '}
              <button className="link" onClick={() => void refetch()} type="button">
                Refresh
              </button>
            </span>
          ) : null}
        </div>
      </section>

      {dropped > 0 ? (
        <p className="mb-4 text-sm font-semibold" role="status">
          {dropped === 1
            ? '1 what-if change no longer matches current funding and was removed.'
            : `${dropped} what-if changes no longer match current funding and were removed.`}
        </p>
      ) : null}

      {selection === null ? (
        <p className="text-base-content/70">
          Pick financial departments or employees to see a staffing list.
        </p>
      ) : isError ? (
        <div className="alert alert-error alert-soft" role="alert">
          We could not load the staffing list. Try again in a moment.
        </div>
      ) : isFetching && lines.length === 0 ? (
        <span aria-label="Loading staffing list" className="loading loading-spinner" />
      ) : positions.length === 0 ? (
        <p className="text-base-content/70">
          {mode === 'departments'
            ? 'No one is funded in the selected departments.'
            : 'No current funding was found for the selected employees.'}
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          <SummaryStrip summary={summary} />
          <div className="flex flex-wrap items-start gap-6">
            <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  aria-label="Filter by name, employee ID, title or job code"
                  className="input input-sm input-bordered w-72"
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter by name, employee ID, title or job code"
                  value={filterText}
                />
                <div className="flex flex-wrap gap-1">
                  {PILLS.map((p) => (
                    <button
                      aria-pressed={pill === p.key}
                      className={`btn btn-xs ${pill === p.key ? 'btn-neutral' : 'btn-outline'}`}
                      key={p.key}
                      onClick={() => setPill(p.key)}
                      type="button"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  Sort
                  <select
                    className="select select-sm select-bordered"
                    onChange={(e) => setSort(e.target.value as SortKey)}
                    value={sort}
                  >
                    {SORTS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm text-base-content/60">
                <span>
                  {listed.length} of {positions.length} positions
                </span>
                <ExportDataButton
                  className="btn-ghost ml-auto"
                  columns={STAFFING_EXPORT_COLUMNS}
                  data={staffingExportRows(listed, state, includeOutside)}
                  filename="staffing-list.csv"
                  label="Export list"
                />
                <ExportDataButton
                  className="btn-ghost"
                  columns={FUND_TOTALS_EXPORT_COLUMNS}
                  data={totals.rows}
                  filename="staffing-list-fund-totals.csv"
                  label="Export fund totals"
                />
              </div>
              <StaffingTable
                fundOptions={fundOptions}
                mode={mode}
                onChange={updateState}
                onOpenEmployee={(id) => setSearch({ employees: id })}
                positions={listed}
                state={state}
              />
            </div>
            <FundTotalsPanel includeOutside={includeOutside} mode={mode} totals={totals} />
          </div>
        </div>
      )}
    </main>
  );
}
