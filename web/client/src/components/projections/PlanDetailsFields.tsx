import { useId } from 'react';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { MonthPicker } from '@/shared/MonthPicker.tsx';
import {
  MAX_FORECAST_MONTHS,
  MAX_PLAN_NOTES_LENGTH,
} from '@/lib/projectionDetails.ts';

const monthIndex = (month: string) =>
  Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

const monthValue = (index: number) => {
  if (!Number.isInteger(index) || index < 12 || index > 9999 * 12 + 11) {
    return '';
  }
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
};

export function PlanEndMonthField({
  onChange,
  startMonth,
  value,
}: {
  onChange: (months: number) => void;
  /** Original capture month (YYYY-MM), included in the 36-month limit. */
  startMonth?: string;
  value: number;
}) {
  const descriptionId = useId();
  const start = startMonth ? monthIndex(startMonth) : Number.NaN;
  const maxMonth = monthValue(
    Math.min(start + MAX_FORECAST_MONTHS - 1, 9999 * 12 + 11)
  );
  return (
    <div className="min-w-0 space-y-2">
      <MonthPicker
        descriptionId={startMonth ? descriptionId : undefined}
        disabled={!startMonth}
        label="Forecast through"
        max={maxMonth}
        min={startMonth}
        onChange={(month) => onChange(monthIndex(month) - start + 1)}
        value={monthValue(start + value - 1)}
      />
      {startMonth && (
        <p className="text-sm text-base-content/70" id={descriptionId}>
          Choose an end month from {fundingMonthLabel(startMonth)} through{' '}
          {fundingMonthLabel(maxMonth)}.
        </p>
      )}
    </div>
  );
}

export function PlanNotesField({
  disabled,
  label = 'Plan notes (optional)',
  onChange,
  rows = 4,
  value,
}: {
  disabled?: boolean;
  label?: string;
  onChange: (notes: string) => void;
  rows?: number;
  value: string;
}) {
  return (
    <div className="space-y-2">
      <label className="flex flex-col gap-2 text-sm font-medium">
        {label}
        <textarea
          className="textarea min-h-10 w-full text-base font-normal"
          disabled={disabled}
          maxLength={MAX_PLAN_NOTES_LENGTH}
          onChange={(event) => onChange(event.target.value)}
          rows={rows}
          value={value}
        />
      </label>
      <p className="text-sm text-base-content/70">
        Visible to everyone who can view this plan. Up to{' '}
        {MAX_PLAN_NOTES_LENGTH.toLocaleString()} characters.
      </p>
    </div>
  );
}
