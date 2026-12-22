import { useViewerVisible } from '@/shared/auth/ViewerBoundary.tsx';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from '@floating-ui/react';
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
} from '@heroicons/react/24/outline';

// Keep month values local and date-only, including years below 100.
function parseMonth(value: string) {
  if (!/^(?!0{4})\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    return null;
  }
  const date = new Date(2000, Number(value.slice(5)) - 1, 1);
  date.setFullYear(Number(value.slice(0, 4)));
  return date;
}

interface MonthPickerProps {
  descriptionId?: string;
  disabled?: boolean;
  id?: string;
  label: string;
  max?: string;
  min?: string;
  onBlur?: () => void;
  onChange: (value: string) => void;
  placeholder?: string;
  readOnly?: boolean;
  value: string;
}

export function MonthPicker({
  descriptionId,
  disabled = false,
  id: providedId,
  label,
  max,
  min,
  onBlur,
  onChange,
  placeholder = 'Choose a month',
  readOnly = false,
  value,
}: MonthPickerProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const selected = parseMonth(value);
  const minDate = parseMonth(min ?? '') ?? parseMonth('0001-01')!;
  const maxDate = parseMonth(max ?? '') ?? parseMonth('9999-12')!;
  const clamp = (date: Date) =>
    date < minDate ? minDate : date > maxDate ? maxDate : date;
  const [expanded, setOpen] = useState(false);
  const open = useViewerVisible() && expanded;
  const [portalRoot, setPortalRoot] = useState<HTMLElement>();
  const [activeMonth, setActiveMonth] = useState(() =>
    clamp(selected ?? new Date())
  );
  const monthFocusRef = useRef<HTMLButtonElement>(null);
  const focusOnNavigate = useRef(false);
  useLayoutEffect(() => {
    if (focusOnNavigate.current) {
      monthFocusRef.current?.focus();
      focusOnNavigate.current = false;
    }
  }, [activeMonth]);
  const year = activeMonth.getFullYear();
  const changeOpen = (next: boolean) => {
    if (next) {
      setActiveMonth(clamp(selected ?? new Date()));
      setPortalRoot(domReference.current?.closest('dialog') ?? undefined);
    }
    setOpen(next);
  };
  const {
    context,
    floatingStyles,
    refs: { domReference, setFloating, setReference },
  } = useFloating({
    middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })],
    onOpenChange: changeOpen,
    open,
    placement: 'bottom-start',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
  });
  const click = useClick(context, { enabled: !disabled && !readOnly });
  const dismiss = useDismiss(context, { bubbles: { escapeKey: false } });
  const role = useRole(context, { role: 'dialog' });
  const { getFloatingProps, getReferenceProps } = useInteractions([
    click,
    dismiss,
    role,
  ]);
  const goToYear = (nextYear: number) => {
    if (!Number.isInteger(nextYear) || nextYear < 1 || nextYear > 9999) {
      return;
    }
    const date = new Date(activeMonth);
    date.setFullYear(nextYear);
    setActiveMonth(clamp(date));
  };

  return (
    <div className="min-w-0 w-full">
      <label
        className="mb-2 block text-sm font-medium text-base-content"
        htmlFor={id}
        id={`${id}-label`}
      >
        {label}
      </label>
      <button
        aria-describedby={descriptionId}
        aria-labelledby={`${id}-label ${id}-value`}
        className="input min-h-11 w-full cursor-pointer justify-between gap-2 border-main-border bg-base-100 text-base font-normal focus:border-primary focus:outline-primary disabled:cursor-default"
        data-max-month={max}
        data-min-month={min}
        disabled={disabled || readOnly}
        id={id}
        onBlur={onBlur}
        ref={setReference}
        type="button"
        value={value}
        {...getReferenceProps()}
      >
        <span
          className={selected ? 'text-base-content' : 'text-base-content/70'}
          id={`${id}-value`}
        >
          {selected ? format(selected, 'MMM yyyy') : placeholder}
        </span>
        <CalendarDaysIcon
          aria-hidden="true"
          className="size-5 shrink-0 text-base-content/70"
        />
      </button>
      {open && (
        // A native modal makes body portals inert; keep its popup in the top layer.
        <FloatingPortal root={portalRoot}>
          <FloatingFocusManager
            context={context}
            initialFocus={monthFocusRef}
            modal={false}
          >
            <div
              aria-label={`Choose ${label.toLowerCase()}`}
              className="z-[100] max-h-[calc(100dvh-1rem)] w-72 max-w-[calc(100vw-1rem)] overflow-auto rounded-box border border-main-border bg-base-100 p-3 text-base-content shadow-lg"
              ref={setFloating}
              style={floatingStyles}
              {...getFloatingProps({
                onKeyDownCapture(event) {
                  // Escape dismisses this popup before the native parent modal.
                  if (event.key === 'Escape') {
                    event.preventDefault();
                  }
                },
              })}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <input
                  aria-label="Calendar year"
                  className="input input-sm w-24 border-main-border bg-base-100"
                  defaultValue={year}
                  key={year}
                  max={maxDate.getFullYear()}
                  min={minDate.getFullYear()}
                  onBlur={(event) => {
                    goToYear(Number(event.target.value));
                    event.target.value = String(year);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                  type="number"
                />
                <div className="flex gap-1">
                  <button
                    aria-label="Previous year"
                    className="btn btn-ghost btn-sm btn-square"
                    disabled={year <= minDate.getFullYear()}
                    onClick={() => goToYear(year - 1)}
                    type="button"
                  >
                    <ChevronLeftIcon aria-hidden="true" className="size-5" />
                  </button>
                  <button
                    aria-label="Next year"
                    className="btn btn-ghost btn-sm btn-square"
                    disabled={year >= maxDate.getFullYear()}
                    onClick={() => goToYear(year + 1)}
                    type="button"
                  >
                    <ChevronRightIcon aria-hidden="true" className="size-5" />
                  </button>
                </div>
              </div>
              <div
                aria-label={`Months in ${year}`}
                className="space-y-1"
                role="grid"
              >
                {Array.from({ length: 4 }, (_, row) => (
                  <div className="grid grid-cols-3 gap-1" key={row} role="row">
                    {Array.from({ length: 3 }, (_, column) => {
                      const index = row * 3 + column;
                      const month = new Date(2000, index, 1);
                      month.setFullYear(year);
                      const monthValue = format(month, 'yyyy-MM');
                      const isSelected = monthValue === value;
                      return (
                        <div
                          aria-selected={isSelected}
                          key={index}
                          role="gridcell"
                        >
                          <button
                            aria-label={format(month, 'MMM yyyy')}
                            className={`min-h-11 w-full rounded-field text-sm focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-base-content/70 disabled:line-through ${isSelected ? 'bg-primary font-semibold text-primary-content' : 'hover:bg-base-200 disabled:hover:bg-base-100'}`}
                            disabled={month < minDate || month > maxDate}
                            onClick={() => {
                              onChange(monthValue);
                              setOpen(false);
                            }}
                            onKeyDown={(event) => {
                              const moves: Record<string, number> = {
                                ArrowDown: 3,
                                ArrowLeft: -1,
                                ArrowRight: 1,
                                ArrowUp: -3,
                                End: 2 - (index % 3),
                                Home: -(index % 3),
                                PageDown: 12,
                                PageUp: -12,
                              };
                              const move = moves[event.key];
                              if (move === undefined) {
                                return;
                              }
                              event.preventDefault();
                              const next = new Date(month);
                              next.setMonth(index + move);
                              focusOnNavigate.current = true;
                              setActiveMonth(clamp(next));
                            }}
                            ref={
                              index === activeMonth.getMonth()
                                ? monthFocusRef
                                : undefined
                            }
                            tabIndex={index === activeMonth.getMonth() ? 0 : -1}
                            type="button"
                          >
                            {format(month, 'MMM')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </div>
  );
}
