import { useEffect, useMemo, useState } from 'react';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { ExportDataButton } from '@/components/ExportDataButton.tsx';
import { FundingComparison } from '@/components/staffingList/FundingComparison.tsx';
import { FundTotalsPanel } from '@/components/staffingList/FundTotalsPanel.tsx';
import { StaffingPicker } from '@/components/staffingList/StaffingPicker.tsx';
import { StaffingTable } from '@/components/staffingList/StaffingTable.tsx';
import { SummaryStrip } from '@/components/staffingList/SummaryStrip.tsx';
import type { FundOption } from '@/components/staffingList/WhatIfControls.tsx';
import { MultiSelectFilter } from '@/shared/MultiSelectFilter.tsx';
import { joinCodeList, parseCodeList } from '@/lib/departmentBalances.ts';
import {
  EMPTY_WHAT_IF,
  STAFFING_EXPORT_COLUMNS,
  filterPositions,
  fundTotals,
  isPositionEdited,
  lineFilterOptions,
  type LineFilters,
  positionsInView,
  resetPosition,
  selectedPositions,
  staffingExportRows,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import {
  isOffHundred,
  plural,
  summarizePositions,
  whatIfChangeCount,
} from '@/lib/staffingListView.ts';
import { pruneStale } from '@/lib/staffingWhatIfStorage.ts';
import type { RouterContext } from '@/main.tsx';
import {
  useSaveStaffingWhatIf,
  useStaffingListQuery,
  useStaffingWhatIfQuery,
  type StaffingLine,
  type StaffingSelection,
} from '@/queries/staffingList.ts';
import { meQueryOptions } from '@/queries/user.ts';
import { canAccessDepartmentReports } from '@/shared/auth/roleAccess.ts';

interface StaffingSearch {
  activities?: string;
  depts?: string;
  employees?: string;
  funds?: string;
  outside?: boolean;
  projects?: string;
}

const FILTER_PICKERS = [
  { key: 'activities', label: 'Activity', placeholder: 'Any activity' },
  { key: 'funds', label: 'Fund', placeholder: 'Any fund' },
  { key: 'projects', label: 'Project', placeholder: 'Any project' },
] as const;

export const Route = createFileRoute('/(authenticated)/reports/staffing-list/')(
  {
    beforeLoad: async ({ context }: { context: RouterContext }) => {
      const user = await context.queryClient.ensureQueryData(meQueryOptions());

      if (!canAccessDepartmentReports(user.roles)) {
        throw redirect({ to: '/' });
      }
    },
    component: RouteComponent,
    validateSearch: (search: Record<string, unknown>): StaffingSearch => ({
      activities: joinCodeList(parseCodeList(search.activities)),
      depts: joinCodeList(parseCodeList(search.depts)),
      employees: joinCodeList(parseCodeList(search.employees)),
      funds: joinCodeList(parseCodeList(search.funds)),
      outside:
        search.outside === true || search.outside === 'true' ? true : undefined,
      projects: joinCodeList(parseCodeList(search.projects)),
    }),
  }
);

function RouteComponent() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [filterText, setFilterText] = useState('');
  const [editedOnly, setEditedOnly] = useState(false);
  const [offHundredOnly, setOffHundredOnly] = useState(false);
  const [showFunding, setShowFunding] = useState(false);

  const departments = useMemo(
    () => parseCodeList(search.depts),
    [search.depts]
  );
  const employees = useMemo(
    () => parseCodeList(search.employees),
    [search.employees]
  );
  const selection = useMemo<StaffingSelection | null>(() => {
    if (departments.length > 0) {
      return { codes: departments, kind: 'departments' };
    }
    return employees.length > 0 ? { ids: employees, kind: 'employees' } : null;
  }, [departments, employees]);
  const mode = selection?.kind ?? 'departments';
  const fundingTab = mode === 'departments' && showFunding;
  const includeOutside = mode === 'employees' || search.outside === true;

  const filters = useMemo<LineFilters>(
    () => ({
      activities: parseCodeList(search.activities),
      funds: parseCodeList(search.funds),
      projects: parseCodeList(search.projects),
    }),
    [search.activities, search.funds, search.projects]
  );
  const keptFilters = {
    activities: search.activities,
    funds: search.funds,
    projects: search.projects,
  };

  const { data, isError, isFetching } = useStaffingListQuery(selection);
  const lines = useMemo(() => data ?? [], [data]);
  const positions = useMemo(() => selectedPositions(lines), [lines]);
  const filterOptions = useMemo(
    () => lineFilterOptions(lines, filters),
    [lines, filters]
  );

  const saved = useStaffingWhatIfQuery();
  const { isError: saveFailed, mutate: save } = useSaveStaffingWhatIf();
  const [draft, setDraft] = useState<{
    data: StaffingLine[] | undefined;
    dropped: number;
    state: WhatIfState | null;
  }>({ data: undefined, dropped: 0, state: null });

  // Start from the saved what-if, and on each load drop edits to shown lines that are gone.
  if (saved.data !== undefined && data !== undefined && draft.data !== data) {
    const pruned = pruneStale(
      draft.state ?? saved.data,
      selectedPositions(data)
    );
    setDraft({ data, dropped: pruned.dropped, state: pruned.state });
  }
  const { dropped } = draft;
  const state = draft.state ?? EMPTY_WHAT_IF;
  const inView = useMemo(
    () => positionsInView(positions, includeOutside, filters, state),
    [positions, includeOutside, filters, state]
  );
  const shown = useMemo(
    () => filterPositions(inView, filterText),
    [inView, filterText]
  );

  // Save whenever the what-if differs from what was loaded; never before it loads, so nothing is wiped.
  useEffect(() => {
    if (draft.state !== null && draft.state !== saved.data) {
      save(draft.state);
    }
  }, [draft.state, saved.data, save]);

  const updateState = (next: WhatIfState) => {
    setDraft((current) => ({ ...current, state: next }));
  };

  const fundOptions = useMemo<FundOption[]>(() => {
    const byCode = new Map<string, FundOption>();
    for (const line of lines) {
      if (line.fundCode && !byCode.has(line.fundCode)) {
        byCode.set(line.fundCode, {
          code: line.fundCode,
          description: line.fundDescription,
        });
      }
    }
    return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
  }, [lines]);
  const listed = useMemo(
    () =>
      shown.filter(
        (p) =>
          (!editedOnly || isPositionEdited(p, state)) &&
          (!offHundredOnly || isOffHundred(p, state))
      ),
    [shown, editedOnly, offHundredOnly, state]
  );
  const summary = useMemo(() => summarizePositions(inView), [inView]);
  const changed = whatIfChangeCount(positions, state);
  const totals = useMemo(
    () => fundTotals(shown, { filters, includeOutside, state }),
    [shown, filters, includeOutside, state]
  );
  const employeeNames = useMemo(
    () => new Map(lines.map((l) => [l.employeeId, l.name])),
    [lines]
  );

  const setSearch = (next: StaffingSearch) => {
    void navigate({ replace: true, search: next });
  };

  return (
    <main className="container">
      <section className="mt-8 mb-6 flex flex-wrap items-start justify-between gap-4">
        <h1 className="h1">Staffing List</h1>
        {changed.changes > 0 ? (
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold">
              {plural(changed.changes, 'what-if change')} ·{' '}
              {plural(changed.positions, 'position')}
            </span>
            <button
              className="btn btn-sm"
              onClick={() =>
                updateState(positions.reduce(resetPosition, state))
              }
              type="button"
            >
              Revert all
            </button>
          </div>
        ) : null}
      </section>

      <section
        aria-label="Report criteria"
        className="mb-6 flex flex-col gap-4"
      >
        <StaffingPicker
          departments={departments}
          employeeNames={employeeNames}
          employees={employees}
          onDepartmentsChange={(codes) =>
            setSearch({
              ...keptFilters,
              depts: joinCodeList(codes),
              outside: search.outside,
            })
          }
          onEmployeesChange={(ids) =>
            setSearch({ ...keptFilters, employees: joinCodeList(ids) })
          }
        />
        {selection === null ? null : (
          <div className="grid gap-4 md:grid-cols-3">
            {FILTER_PICKERS.map(({ key, label, placeholder }) => (
              <div className="flex flex-col gap-2" key={key}>
                <span className="text-sm font-semibold">{label}</span>
                <MultiSelectFilter
                  label={label}
                  onChange={(codes) =>
                    setSearch({ ...search, [key]: joinCodeList(codes) })
                  }
                  options={filterOptions[key]}
                  placeholder={placeholder}
                  searchPlaceholder="Search by code or name…"
                  selected={filters[key]}
                />
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {selection?.kind === 'departments' ? (
            <label className="label cursor-pointer gap-2 text-base-content">
              <input
                checked={includeOutside}
                className="toggle toggle-sm"
                onChange={(e) =>
                  setSearch({
                    ...keptFilters,
                    depts: search.depts,
                    outside: e.target.checked ? true : undefined,
                  })
                }
                type="checkbox"
              />
              <span>
                Include lines paid from funds <strong>outside</strong> these
                departments
              </span>
            </label>
          ) : null}
        </div>
      </section>

      {saveFailed ? (
        <div className="alert alert-error alert-soft mb-4" role="alert">
          Your what-if changes could not be saved.
        </div>
      ) : null}

      {dropped > 0 ? (
        <div className="alert alert-info alert-soft mb-4" role="status">
          {dropped === 1
            ? '1 what-if change no longer matches current funding and was removed.'
            : `${dropped} what-if changes no longer match current funding and were removed.`}
        </div>
      ) : null}

      {selection === null ? (
        <div className="alert alert-info alert-soft" role="status">
          Pick financial departments or employees to see a staffing list.
        </div>
      ) : isError || saved.isError ? (
        <div className="alert alert-error alert-soft" role="alert">
          We could not load the staffing list. Try again in a moment.
        </div>
      ) : (isFetching && lines.length === 0) || draft.state === null ? (
        <div
          aria-label="Loading staffing list"
          className="flex items-center gap-3 py-6 text-base-content/70"
          role="status"
        >
          <span
            aria-hidden="true"
            className="loading loading-spinner loading-sm"
          />
          Loading staffing list…
        </div>
      ) : positions.length === 0 ? (
        <div className="alert alert-info alert-soft" role="status">
          {mode === 'departments'
            ? 'No one is funded in the selected departments.'
            : 'No current funding was found for the selected employees.'}
        </div>
      ) : inView.length === 0 ? (
        <div className="alert alert-info alert-soft" role="status">
          No funding lines match these filters.
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {mode === 'departments' ? (
            <div
              aria-label="Staffing List views"
              className="tabs tabs-border"
              role="tablist"
            >
              <button
                aria-selected={!fundingTab}
                className={`tab ${fundingTab ? '' : 'tab-active'}`}
                onClick={() => setShowFunding(false)}
                role="tab"
                type="button"
              >
                Personnel commitments
              </button>
              <button
                aria-selected={fundingTab}
                className={`tab ${fundingTab ? 'tab-active' : ''}`}
                onClick={() => setShowFunding(true)}
                role="tab"
                type="button"
              >
                Funding comparison
              </button>
            </div>
          ) : null}
          {fundingTab ? (
            <div aria-label="Funding comparison" role="tabpanel">
              <FundingComparison
                departments={departments}
                filters={filters}
                positions={inView}
                state={state}
              />
            </div>
          ) : (
            <div
              aria-label={
                mode === 'departments' ? 'Personnel commitments' : undefined
              }
              className="flex flex-col gap-6"
              role={mode === 'departments' ? 'tabpanel' : undefined}
            >
              <SummaryStrip summary={summary} />
              <div className="grid items-start gap-6 2xl:grid-cols-[minmax(0,1fr)_24rem]">
                <div className="flex min-w-0 flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="input input-bordered flex w-full min-w-0 items-center gap-2 sm:max-w-sm sm:flex-1">
                      <MagnifyingGlassIcon
                        aria-hidden="true"
                        className="size-4 shrink-0 text-base-content/70"
                      />
                      <input
                        aria-label="Filter by name, employee ID, title or job code"
                        className="min-w-0 grow"
                        onChange={(e) => setFilterText(e.target.value)}
                        placeholder="Search positions…"
                        value={filterText}
                      />
                      {filterText ? (
                        <button
                          aria-label="Clear table search"
                          className="btn btn-ghost btn-sm btn-circle"
                          onClick={() => setFilterText('')}
                          type="button"
                        >
                          <XMarkIcon aria-hidden="true" className="size-4" />
                        </button>
                      ) : null}
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        aria-pressed={editedOnly}
                        className={`btn btn-sm ${editedOnly ? 'btn-active' : ''}`}
                        onClick={() => setEditedOnly((v) => !v)}
                        type="button"
                      >
                        Edited
                      </button>
                      <button
                        aria-pressed={offHundredOnly}
                        className={`btn btn-sm ${offHundredOnly ? 'btn-active' : ''}`}
                        onClick={() => setOffHundredOnly((v) => !v)}
                        type="button"
                      >
                        Not at 100%
                      </button>
                      <ExportDataButton
                        columns={STAFFING_EXPORT_COLUMNS}
                        data={staffingExportRows(
                          listed,
                          state,
                          includeOutside,
                          filters
                        )}
                        filename="staffing-list.csv"
                        label="Export list"
                      />
                    </div>
                  </div>
                  <p className="text-sm text-base-content/70">
                    {listed.length} of {inView.length} positions
                  </p>
                  <StaffingTable
                    filters={filters}
                    fundOptions={fundOptions}
                    includeOutside={includeOutside}
                    mode={mode}
                    onChange={updateState}
                    onOpenEmployee={(id) =>
                      setSearch({ ...keptFilters, employees: id })
                    }
                    positions={listed}
                    state={state}
                  />
                </div>
                <FundTotalsPanel
                  includeOutside={includeOutside}
                  mode={mode}
                  totals={totals}
                />
              </div>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
