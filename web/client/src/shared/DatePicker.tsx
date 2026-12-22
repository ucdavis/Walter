import { useViewerVisible } from '@/shared/auth/ViewerBoundary.tsx';
import { useId, useState, type Ref } from 'react';
import { format } from 'date-fns';
import {
  DayPicker,
  labelDayButton,
  type MonthCaptionProps,
  useDayPicker,
} from '@daypicker/react';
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
  useMergeRefs,
  useRole,
} from '@floating-ui/react';
import { CalendarDaysIcon } from '@heroicons/react/24/outline';
import { parseProjectDate } from '@/lib/date.ts';
import '@daypicker/react/style.css';

function DatePickerCaption({
  calendarMonth,
  displayIndex: _displayIndex,
  ...props
}: MonthCaptionProps) {
  const { goToMonth } = useDayPicker();
  const month = calendarMonth.date;

  return (
    <div {...props}>
      <div className="flex items-center gap-2">
        <select
          aria-label="Calendar month"
          className="select select-sm w-28 border-main-border bg-base-100"
          onChange={(event) => {
            const nextMonth = new Date(month);
            nextMonth.setMonth(Number(event.target.value));
            goToMonth(nextMonth);
          }}
          value={month.getMonth()}
        >
          {Array.from({ length: 12 }, (_, index) => (
            <option key={index} value={index}>
              {format(new Date(2000, index, 1), 'MMMM')}
            </option>
          ))}
        </select>
        <input
          aria-label="Calendar year"
          className="input input-sm w-20 border-main-border bg-base-100"
          defaultValue={month.getFullYear()}
          key={month.getFullYear()}
          min={1}
          onBlur={(event) => {
            const year = Number(event.target.value);
            const nextMonth = new Date(month);
            nextMonth.setFullYear(year);
            // Year navigation has no product cutoff; reject invalid calendar values.
            if (
              Number.isInteger(year) &&
              year > 0 &&
              !Number.isNaN(nextMonth.getTime())
            ) {
              goToMonth(nextMonth);
            } else {
              event.target.value = String(month.getFullYear());
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          type="number"
        />
      </div>
    </div>
  );
}

interface DatePickerProps {
  className?: string;
  disabled?: boolean;
  id?: string;
  label: string;
  max?: string;
  min?: string;
  onBlur?: () => void;
  onChange: (value: string) => void;
  placeholder?: string;
  ref?: Ref<HTMLButtonElement>;
  value: string;
}

export function DatePicker({
  className = 'w-full sm:w-48',
  disabled = false,
  id: providedId,
  label,
  max,
  min,
  onBlur,
  onChange,
  placeholder = 'Any date',
  ref,
  value,
}: DatePickerProps) {
  const generatedId = useId();
  const id = providedId ?? generatedId;
  const [expanded, setOpen] = useState(false);
  const open = useViewerVisible() && expanded;
  const [portalRoot, setPortalRoot] = useState<HTMLElement>();
  const selected = parseProjectDate(value) ?? undefined;
  const minDate = parseProjectDate(min ?? '');
  const maxDate = parseProjectDate(max ?? '');
  const {
    context,
    floatingStyles,
    refs: { domReference, setFloating, setReference },
  } = useFloating({
    middleware: [offset(8), flip({ padding: 8 }), shift({ padding: 8 })],
    onOpenChange: (next) => {
      if (next) {
        // Native modal dialogs make portals outside their top layer inert.
        setPortalRoot(domReference.current?.closest('dialog') ?? undefined);
      }
      setOpen(next);
    },
    open,
    placement: 'bottom-start',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
  });
  const buttonRef = useMergeRefs([setReference, ref]);
  const click = useClick(context, { enabled: !disabled });
  const dismiss = useDismiss(context, { bubbles: { escapeKey: false } });
  const role = useRole(context, { role: 'dialog' });
  const { getFloatingProps, getReferenceProps } = useInteractions([
    click,
    dismiss,
    role,
  ]);

  return (
    <div className={className}>
      <label
        className="mb-2 block text-sm font-medium text-base-content"
        htmlFor={id}
        id={`${id}-label`}
      >
        {label}
      </label>
      <button
        aria-labelledby={`${id}-label ${id}-value`}
        className="input min-h-11 w-full cursor-pointer justify-between gap-2 border-main-border bg-base-100 text-base focus:border-primary focus:outline-primary"
        disabled={disabled}
        id={id}
        ref={buttonRef}
        type="button"
        value={value}
        {...getReferenceProps({ onBlur })}
      >
        <span
          className={selected ? 'text-base-content' : 'text-base-content/70'}
          id={`${id}-value`}
        >
          {selected ? format(selected, 'MM/dd/yyyy') : placeholder}
        </span>
        <CalendarDaysIcon
          aria-hidden="true"
          className="size-5 shrink-0 text-base-content/70"
        />
      </button>
      {open ? (
        <FloatingPortal root={portalRoot}>
          <FloatingFocusManager context={context} modal={false}>
            <div
              aria-label={`Choose ${label.toLowerCase()}${/\bdate\b/i.test(label) ? '' : ' date'}`}
              className="z-[100] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] overflow-auto rounded-box border border-main-border bg-base-100 p-3 text-base-content shadow-lg"
              ref={setFloating}
              style={floatingStyles}
              {...getFloatingProps({
                onKeyDownCapture(event) {
                  // Escape closes the calendar before its parent editor.
                  if (event.key === 'Escape') {
                    event.preventDefault();
                  }
                },
              })}
            >
              <DayPicker
                autoFocus
                className="font-sans [--rdp-accent-background-color:var(--color-base-200)] [--rdp-accent-color:var(--color-primary)] [--rdp-day_button-height:2.5rem] [--rdp-day_button-width:2.5rem] [--rdp-day-height:2.5rem] [--rdp-day-width:2.5rem]"
                classNames={{
                  day_button:
                    'size-10 rounded-field text-sm hover:bg-base-200 focus-visible:outline-2 focus-visible:outline-primary',
                  selected:
                    'rounded-field bg-primary text-primary-content font-semibold',
                  today: 'font-semibold',
                }}
                components={{ MonthCaption: DatePickerCaption }}
                defaultMonth={selected ?? maxDate ?? minDate ?? undefined}
                disabled={[
                  ...(minDate ? [{ before: minDate }] : []),
                  ...(maxDate ? [{ after: maxDate }] : []),
                ]}
                labels={{
                  labelDayButton: (date, modifiers, options, dateLib) =>
                    labelDayButton(
                      date,
                      modifiers,
                      options,
                      dateLib
                    ).replaceAll(/\b(\d+)(st|nd|rd|th)\b/g, '$1'),
                }}
                mode="single"
                navLayout="after"
                onSelect={(date: Date | undefined) => {
                  // Filter dates stay local date-only strings, without a UTC conversion.
                  onChange(date ? format(date, 'yyyy-MM-dd') : '');
                  setOpen(false);
                }}
                selected={selected}
              />
              <div className="mt-3 flex justify-end border-t border-main-border pt-2">
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    onChange('');
                    setOpen(false);
                  }}
                  type="button"
                >
                  Clear date
                </button>
              </div>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      ) : null}
    </div>
  );
}
