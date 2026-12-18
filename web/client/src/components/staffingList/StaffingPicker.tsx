import { useEffect, useId, useRef, useState } from 'react';
import {
  CheckIcon,
  MagnifyingGlassIcon,
  XMarkIcon,
} from '@heroicons/react/20/solid';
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

type PickerMode = 'departments' | 'employees';
interface PickerOption {
  label: string;
  parent?: boolean;
  value: string;
}

export function StaffingPicker({
  departments,
  employeeNames,
  employees,
  onDepartmentsChange,
  onEmployeesChange,
}: StaffingPickerProps) {
  const [emptyMode, setEmptyMode] = useState<PickerMode>(
    departments.length === 0 && employees.length > 0
      ? 'employees'
      : 'departments'
  );
  // URL selections determine the mode when navigating Back or opening an employee link.
  const mode =
    departments.length > 0
      ? 'departments'
      : employees.length > 0
        ? 'employees'
        : emptyMode;
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [activeValue, setActiveValue] = useState<string | null>(null);
  const [employeeLabels, setEmployeeLabels] = useState(
    new Map<string, string>()
  );
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-options`;
  const debounced = useDebouncedValue(search, 300);
  const byDepartment = mode === 'departments';
  const canSearchEmployees =
    !byDepartment && search.trim().length >= MIN_EMPLOYEE_SEARCH;
  const departmentOptions = useFinancialDepartmentsQuery(byDepartment);
  // Hide stale results and disable selection while a new term is debouncing.
  const employeeSearch = useStaffingEmployeeSearch(
    canSearchEmployees && search === debounced ? debounced : ''
  );
  const loading = byDepartment
    ? departmentOptions.isPending
    : canSearchEmployees && (search !== debounced || employeeSearch.isFetching);
  const error = byDepartment
    ? departmentOptions.isError
    : employeeSearch.isError;
  const options: PickerOption[] = byDepartment
    ? (departmentOptions.data ?? [])
        .filter(({ code, name }) =>
          `${code} ${name}`.toLowerCase().includes(search.trim().toLowerCase())
        )
        .sort(
          (a, b) =>
            Number(b.level === 'Parent') - Number(a.level === 'Parent') ||
            a.code.localeCompare(b.code)
        )
        .map(({ code, level, name }) => ({
          label: `${code} — ${name}`,
          parent: level === 'Parent',
          value: code,
        }))
    : !loading && canSearchEmployees
      ? (employeeSearch.data ?? []).map(({ employeeId, name }) => ({
          label: `${name} (${employeeId})`,
          value: employeeId,
        }))
      : [];
  const selected = byDepartment ? departments : employees;
  const onChange = byDepartment ? onDepartmentsChange : onEmployeesChange;
  const activeIndex = options.findIndex(({ value }) => value === activeValue);
  const ready = !loading && !error && (byDepartment || canSearchEmployees);

  useEffect(() => {
    if (open && activeIndex >= 0) {
      document
        .getElementById(`${listId}-${activeIndex}`)
        ?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, listId, open]);

  const close = () => {
    setOpen(false);
    setSearch('');
    setActiveValue(null);
  };
  const switchMode = (next: PickerMode) => {
    if (next === mode) {
      return;
    }
    close();
    setEmptyMode(next);
    if (next === 'departments') {
      onDepartmentsChange([]);
    } else {
      onEmployeesChange([]);
    }
  };
  const select = (option: PickerOption) => {
    setEmptyMode(mode);
    if (!byDepartment) {
      setEmployeeLabels((current) =>
        new Map(current).set(option.value, option.label)
      );
    }
    onChange(
      selected.includes(option.value)
        ? selected.filter((value) => value !== option.value)
        : [...selected, option.value]
    );
    input.current?.focus();
    close();
  };
  const labelFor = (value: string) => {
    if (byDepartment) {
      const department = departmentOptions.data?.find(
        ({ code }) => code === value
      );
      return department ? `${value} — ${department.name}` : value;
    }
    const name = employeeNames.get(value);
    return name ? `${name} (${value})` : (employeeLabels.get(value) ?? value);
  };

  return (
    <div className="w-full max-w-3xl">
      <fieldset className="mb-3 flex flex-wrap gap-x-6 gap-y-2">
        <legend className="mb-2 text-sm font-semibold">Find staffing by</legend>
        {(
          [
            ['departments', 'Financial departments'],
            ['employees', 'Employees'],
          ] as const
        ).map(([value, label]) => (
          <label className="flex cursor-pointer items-center gap-2" key={value}>
            <input
              checked={mode === value}
              className="radio radio-primary radio-sm"
              name={`${id}-mode`}
              onChange={() => switchMode(value)}
              type="radio"
              value={value}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <div
        className="relative"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            close();
          }
        }}
      >
        <label className="sr-only" htmlFor={id}>
          {byDepartment ? 'Search financial departments' : 'Search employees'}
        </label>
        <div className="input flex w-full items-center gap-2">
          <MagnifyingGlassIcon
            aria-hidden="true"
            className="size-5 shrink-0 text-base-content/70"
          />
          <input
            aria-activedescendant={
              open && ready && activeIndex >= 0
                ? `${listId}-${activeIndex}`
                : undefined
            }
            aria-autocomplete="list"
            aria-controls={open ? listId : undefined}
            aria-expanded={open}
            autoComplete="off"
            className="min-w-0 grow"
            id={id}
            onChange={(event) => {
              setSearch(event.target.value);
              setActiveValue(null);
              setOpen(true);
            }}
            onClick={() => setOpen(true)}
            onFocus={() => setOpen(true)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                close();
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                setOpen(true);
                if (ready && options.length > 0) {
                  const next =
                    event.key === 'ArrowDown'
                      ? (activeIndex + 1) % options.length
                      : (activeIndex <= 0 ? options.length : activeIndex) - 1;
                  setActiveValue(options[next].value);
                }
              } else if (
                event.key === 'Enter' &&
                open &&
                ready &&
                activeIndex >= 0
              ) {
                event.preventDefault();
                select(options[activeIndex]);
              }
            }}
            placeholder={
              byDepartment
                ? 'Search by department code or name…'
                : 'Search by name or employee ID…'
            }
            ref={input}
            role="combobox"
            value={search}
          />
          {loading && (
            <span
              aria-hidden="true"
              className="loading loading-spinner loading-sm shrink-0 text-base-content/70"
            />
          )}
          {search && (
            <button
              aria-label="Clear search"
              className="btn btn-ghost btn-sm btn-circle"
              onClick={() => {
                setSearch('');
                setActiveValue(null);
                input.current?.focus();
              }}
              type="button"
            >
              <XMarkIcon aria-hidden="true" className="size-4" />
            </button>
          )}
        </div>
        {open && (
          <div className="absolute top-full z-40 mt-1 w-full overflow-hidden rounded-box border border-main-border bg-base-100 shadow-lg">
            {loading ? (
              <p
                className="px-4 py-4 text-sm text-base-content/70"
                role="status"
              >
                {byDepartment ? 'Loading departments…' : 'Searching employees…'}
              </p>
            ) : error ? (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <p className="text-sm" role="alert">
                  Could not load {byDepartment ? 'departments' : 'employees'}.
                </p>
                <button
                  className="btn btn-sm"
                  onClick={() =>
                    void (byDepartment
                      ? departmentOptions.refetch()
                      : employeeSearch.refetch())
                  }
                  type="button"
                >
                  Try again
                </button>
              </div>
            ) : !ready ? (
              <p
                className="px-4 py-4 text-sm text-base-content/70"
                role="status"
              >
                Type at least {MIN_EMPLOYEE_SEARCH} characters
              </p>
            ) : options.length === 0 ? (
              <p
                className="px-4 py-4 text-sm text-base-content/70"
                role="status"
              >
                No matching {byDepartment ? 'departments' : 'employees'}.
              </p>
            ) : null}
            <ul
              aria-busy={loading}
              aria-label={byDepartment ? 'Financial departments' : 'Employees'}
              aria-multiselectable="true"
              className="max-h-72 overflow-y-auto p-1 empty:hidden"
              id={listId}
              role="listbox"
            >
              {ready &&
                options.map((option, index) => (
                  <li
                    aria-selected={selected.includes(option.value)}
                    className={`flex cursor-pointer items-center gap-3 rounded px-3 py-2 ${index === activeIndex ? 'bg-base-200' : 'hover:bg-base-200'}`}
                    id={`${listId}-${index}`}
                    key={option.value}
                    onClick={() => select(option)}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseMove={() => setActiveValue(option.value)}
                    role="option"
                  >
                    <CheckIcon
                      aria-hidden="true"
                      className={`size-4 shrink-0 text-primary ${selected.includes(option.value) ? '' : 'invisible'}`}
                    />
                    <span className="min-w-0 flex-1 break-words">
                      {option.label}
                    </span>
                    {option.parent && (
                      <span className="shrink-0 text-sm text-base-content/70">
                        Parent
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>
      {selected.length > 0 && (
        <ul
          aria-label={
            byDepartment
              ? 'Selected financial departments'
              : 'Selected employees'
          }
          className="mt-3 flex flex-wrap gap-2"
        >
          {selected.map((value) => (
            <li
              className="flex max-w-full items-center gap-1 rounded-md border border-main-border bg-base-200 py-1 ps-3 pe-1 text-sm"
              key={value}
            >
              <span className="min-w-0 break-words">{labelFor(value)}</span>
              <button
                aria-label={`Remove ${labelFor(value)}`}
                className="btn btn-ghost btn-sm btn-square shrink-0"
                onClick={() => {
                  setEmptyMode(mode);
                  onChange(selected.filter((item) => item !== value));
                  input.current?.focus();
                  close();
                }}
                type="button"
              >
                <XMarkIcon aria-hidden="true" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
