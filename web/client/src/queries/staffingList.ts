import { useQuery } from '@tanstack/react-query';
import { fetchJson, postJson } from '@/lib/api.ts';
import type { PersonnelRecord } from '@/queries/personnel.ts';
import type { DepartmentBalanceOption } from '@/queries/departmentBalances.ts';

/** One current UCP-391 funding line on the staffing list. */
export interface StaffingLine extends Omit<PersonnelRecord, 'compositeBenefitRate'> {
  /** PeopleSoft combo code. */
  accountCode: string;
  activity: string | null;
  /** Null when the job code has no CBR row. */
  compositeBenefitRate: number | null;
  financialDept: string | null;
  financialDeptDescription: string | null;
  fundCode: string | null;
  fundDescription: string | null;
  /** False when charged outside the picked departments. */
  inSelection: boolean;
  loadedAt: string | null;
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

export const useFinancialDepartmentsQuery = () =>
  useQuery({
    queryFn: () => fetchJson<DepartmentBalanceOption[]>('/api/staffinglist/departments'),
    queryKey: ['staffing-list-departments'] as const,
    staleTime: HOUR,
  });

export const useStaffingEmployeeSearch = (q: string) => {
  const term = q.trim();
  return useQuery({
    enabled: term.length >= 2,
    queryFn: () =>
      fetchJson<StaffingEmployeeOption[]>(
        `/api/staffinglist/employees?q=${encodeURIComponent(term)}`
      ),
    queryKey: ['staffing-list-employees', term] as const,
    staleTime: HOUR,
  });
};
