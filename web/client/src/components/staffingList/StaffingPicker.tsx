import { useMemo, useState } from 'react';
import { MultiSelectFilter, type FilterOption } from '@/shared/MultiSelectFilter.tsx';
import { useDebouncedValue } from '@/lib/useDebouncedValue.ts';
import {
  MIN_EMPLOYEE_SEARCH,
  useFinancialDepartmentsQuery,
  useStaffingEmployeeSearch,
} from '@/queries/staffingList.ts';

interface StaffingPickerProps {
  departments: string[];
  /** Names of employees already known from the loaded list, so their chips show names. */
  employeeNames: Map<string, string>;
  employees: string[];
  onDepartmentsChange: (codes: string[]) => void;
  onEmployeesChange: (ids: string[]) => void;
}

const employeeLabel = (name: string, id: string) => `${name} (${id})`;

export function StaffingPicker({
  departments,
  employeeNames,
  employees,
  onDepartmentsChange,
  onEmployeesChange,
}: StaffingPickerProps) {
  const [search, setSearch] = useState('');
  const debounced = useDebouncedValue(search, 300);
  const departmentOptions = useFinancialDepartmentsQuery();
  const employeeSearch = useStaffingEmployeeSearch(debounced);

  const deptOptions = useMemo<FilterOption[]>(() => {
    const options = (departmentOptions.data ?? []).map((d) => ({
      group: d.level === 'Parent' ? 'Parent' : 'Child',
      label: `${d.code} - ${d.name}`,
      value: d.code,
    }));
    return [
      ...options.filter((o) => o.group === 'Parent'),
      ...options.filter((o) => o.group === 'Child'),
    ];
  }, [departmentOptions.data]);

  const employeeOptions = useMemo<FilterOption[]>(() => {
    const found = (employeeSearch.data ?? []).map((e) => ({
      label: employeeLabel(e.name, e.employeeId),
      value: e.employeeId,
    }));
    const foundIds = new Set(found.map((o) => o.value));
    const picked = employees
      .filter((id) => !foundIds.has(id))
      .map((id) => ({ label: employeeLabel(employeeNames.get(id) ?? id, id), value: id }));
    return [...picked, ...found];
  }, [employeeSearch.data, employees, employeeNames]);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-2">
        <label className="text-sm uppercase font-sans font-bold">Financial Department</label>
        <MultiSelectFilter
          label="Financial Department"
          loading={departmentOptions.isPending}
          onChange={onDepartmentsChange}
          options={deptOptions}
          placeholder="Pick financial departments…"
          searchPlaceholder="Search by code or name…"
          selected={departments}
        />
      </div>
      <div className="flex flex-col gap-2">
        <label className="text-sm uppercase font-sans font-bold">Or Employees</label>
        <MultiSelectFilter
          emptyText={
            debounced.trim().length < MIN_EMPLOYEE_SEARCH
              ? `Type at least ${MIN_EMPLOYEE_SEARCH} characters`
              : 'No matches'
          }
          label="Employees"
          loading={employeeSearch.isFetching}
          onChange={onEmployeesChange}
          onSearchChange={setSearch}
          options={employeeOptions}
          placeholder="Pick employees…"
          searchPlaceholder="Search by name or employee ID…"
          selected={employees}
          shouldFilter={false}
        />
      </div>
    </div>
  );
}
