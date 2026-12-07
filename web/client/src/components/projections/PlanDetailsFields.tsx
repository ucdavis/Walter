import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import {
  FORECAST_MONTH_OPTIONS,
  MAX_PLAN_NOTES_LENGTH,
} from '@/lib/projectionDetails.ts';

const lastMonthLabel = (startMonth: string, months: number) => {
  const date = new Date(`${startMonth}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months - 1);
  return fundingMonthLabel(date.toISOString().slice(0, 7));
};

export function PlanDurationField({
  onChange,
  startMonth,
  value,
}: {
  onChange: (months: number) => void;
  /** First projected month (YYYY-MM); when known, options show where the plan ends. */
  startMonth?: string;
  value: number;
}) {
  return (
    <label className="flex flex-col gap-2 text-sm font-medium">
      How far ahead to look
      <select
        className="select w-full text-base font-normal"
        onChange={(event) => onChange(Number(event.target.value))}
        value={value}
      >
        {FORECAST_MONTH_OPTIONS.map((months) => (
          <option key={months} value={months}>
            {months} months
            {startMonth && ` (through ${lastMonthLabel(startMonth, months)})`}
          </option>
        ))}
      </select>
    </label>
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
