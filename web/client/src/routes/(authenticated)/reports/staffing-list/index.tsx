import { useEffect, useMemo, useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { format, parseISO } from 'date-fns';
import { ExportDataButton } from '@/components/ExportDataButton.tsx';
import { FundTotalsPanel } from '@/components/staffingList/FundTotalsPanel.tsx';
import { StaffingPicker } from '@/components/staffingList/StaffingPicker.tsx';
import { StaffingTable } from '@/components/staffingList/StaffingTable.tsx';
import {
  LineWhatIfCells,
  PositionWhatIf,
  type FundOption,
} from '@/components/staffingList/WhatIfControls.tsx';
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

  const { data, isError, isFetching } = useStaffingListQuery(selection);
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
      <section className="mt-8 mb-6">
        <h1 className="h1">Staffing List</h1>
        <p className="mt-2 max-w-3xl text-base-content/70">
          Everyone funded by the departments you pick, what they cost, and how their pay is
          split across funds.
        </p>
      </section>

      <section className="border-main-border mb-6 rounded-sm border bg-base-100 p-4">
        <StaffingPicker
          departments={departments}
          employeeNames={employeeNames}
          employees={employees}
          onDepartmentsChange={(codes) =>
            setSearch({ depts: joinCodeList(codes), outside: search.outside })
          }
          onEmployeesChange={(ids) => setSearch({ employees: joinCodeList(ids) })}
        />
      </section>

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
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_26rem]">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <input
                aria-label="Filter by name, employee ID, title or job code"
                className="input input-sm input-bordered w-72"
                onChange={(e) => setFilterText(e.target.value)}
                placeholder="Filter by name, employee ID, title or job code"
                value={filterText}
              />
              {mode === 'departments' ? (
                <label className="label cursor-pointer gap-2">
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
                  <span>Include funding outside selected departments</span>
                </label>
              ) : null}
              <span className="text-sm text-base-content/60">
                {shown.length} of {positions.length} positions
                {loadedAt ? ` · Funding entries as of ${loadedAt}` : ''}
              </span>
            </div>
            <StaffingTable
              includeOutside={includeOutside}
              mode={mode}
              onOpenEmployee={(id) => setSearch({ employees: id })}
              positions={shown}
              renderLineWhatIf={(position, line) => (
                <LineWhatIfCells
                  line={line}
                  onChange={updateState}
                  position={position}
                  state={state}
                />
              )}
              renderWhatIf={(position) => (
                <PositionWhatIf
                  fundOptions={fundOptions}
                  onChange={updateState}
                  position={position}
                  state={state}
                />
              )}
              state={state}
            />
          </div>
          <FundTotalsPanel includeOutside={includeOutside} mode={mode} totals={totals}>
            <p className="w-full text-sm text-base-content/70">
              This what-if is a private draft on this computer. It changes nothing in UCPath.
            </p>
            {dropped > 0 ? (
              <p className="w-full text-sm text-warning" role="status">
                {dropped === 1
                  ? '1 what-if change no longer matches current funding and was removed.'
                  : `${dropped} what-if changes no longer match current funding and were removed.`}
              </p>
            ) : null}
            <button
              className="btn btn-sm"
              disabled={state.added.length === 0 && Object.keys(state.percents).length === 0}
              onClick={() => updateState(EMPTY_WHAT_IF)}
              type="button"
            >
              Reset all
            </button>
            <ExportDataButton
              columns={STAFFING_EXPORT_COLUMNS}
              data={staffingExportRows(shown, state, includeOutside)}
              filename="staffing-list.csv"
              label="Export list"
            />
            <ExportDataButton
              columns={FUND_TOTALS_EXPORT_COLUMNS}
              data={totals.rows}
              filename="staffing-list-fund-totals.csv"
              label="Export fund totals"
            />
          </FundTotalsPanel>
        </div>
      )}
    </main>
  );
}
