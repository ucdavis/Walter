import { useMutation, useQuery } from '@tanstack/react-query';
import { fetchJson, postJson } from '@/lib/api.ts';
import { EMPTY_WHAT_IF, type WhatIfState } from '@/lib/staffingList.ts';
import type { PersonnelRecord } from '@/queries/personnel.ts';
import type { DepartmentBalanceOption } from '@/queries/departmentBalances.ts';

/** One current UCP-391 funding line on the staffing list. */
export interface StaffingLine extends Omit<PersonnelRecord, 'compositeBenefitRate'> {
  /** PeopleSoft combo code. */
  accountCode: string;
  activity: string | null;
  activityDescription: string | null;
  /** Null when the job code has no CBR row. */
  compositeBenefitRate: number | null;
  financialDept: string | null;
  financialDeptDescription: string | null;
  fundCode: string | null;
  fundDescription: string | null;
  /** False when charged outside the picked departments. */
  inSelection: boolean;
}

export type StaffingSelection =
  | { codes: string[]; kind: 'departments' }
  | { ids: string[]; kind: 'employees' };

export interface StaffingEmployeeOption {
  employeeId: string;
  name: string;
}

const HOUR = 60 * 60 * 1000;

export const useStaffingListQuery = (selection: StaffingSelection | null) =>
  useQuery({
    enabled: selection !== null,
    queryFn: () =>
      postJson<StaffingLine[]>(
        '/api/staffinglist/query',
        selection?.kind === 'departments'
          ? { financialDepartments: selection.codes }
          : { employeeIds: selection?.ids ?? [] }
      ),
    queryKey: ['staffing-list', selection] as const,
    staleTime: HOUR,
  });

const WHAT_IF_URL = '/api/staffinglist/what-if';

/** The user's saved what-if, read fresh on each visit; the page owns it after that. */
export const useStaffingWhatIfQuery = () =>
  useQuery({
    // Saves don't update this cache, so drop it on leave or a return visit starts from the old copy.
    gcTime: 0,
    queryFn: async () => (await fetchJson<WhatIfState | undefined>(WHAT_IF_URL)) ?? EMPTY_WHAT_IF,
    queryKey: ['staffing-list-what-if'] as const,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });

export const useSaveStaffingWhatIf = () =>
  useMutation({
    mutationFn: (state: WhatIfState) =>
      fetchJson<void>(WHAT_IF_URL, { body: JSON.stringify(state), method: 'PUT' }),
    // Run saves one at a time so an older what-if can't land after a newer one.
    scope: { id: 'staffing-what-if' },
  });

export const useFinancialDepartmentsQuery = (enabled = true) =>
  useQuery({
    enabled,
    queryFn: () => fetchJson<DepartmentBalanceOption[]>('/api/staffinglist/departments'),
    queryKey: ['staffing-list-departments'] as const,
    staleTime: HOUR,
  });

/** usp_GetSearchablePeople needs at least 3 characters. */
export const MIN_EMPLOYEE_SEARCH = 3;

export const useStaffingEmployeeSearch = (q: string) => {
  const term = q.trim();
  return useQuery({
    enabled: term.length >= MIN_EMPLOYEE_SEARCH,
    queryFn: () =>
      fetchJson<StaffingEmployeeOption[]>(
        `/api/staffinglist/employees?q=${encodeURIComponent(term)}`
      ),
    queryKey: ['staffing-list-employees', term] as const,
    staleTime: HOUR,
  });
};
