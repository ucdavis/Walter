import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import {
  color,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';
import {
  assessment,
  fundName,
  type Fund,
} from '@/components/projections/staffing/teamFunding.ts';
import type {
  SourceFundingBalance,
  SourceFundingBalances,
} from '@/lib/projectionFundingBalances.ts';

export function fundColor(sources: Sources, fund: Fund) {
  return fund === 'open' ? '#ad6802' : color(sources, fund);
}

export function FundLabel({
  fund,
  sources,
  truncate = false,
}: {
  fund: Fund;
  sources: Sources;
  truncate?: boolean;
}) {
  return (
    <span
      className={
        'inline-flex min-w-0 items-center gap-1.5 ' +
        (truncate ? 'max-w-full' : 'wrap-anywhere')
      }
    >
      <span
        aria-hidden="true"
        className="size-2.5 shrink-0 rounded-sm"
        style={{ backgroundColor: fundColor(sources, fund) }}
      />
      <span
        className={
          truncate
            ? 'truncate underline decoration-dotted underline-offset-4'
            : undefined
        }
      >
        {fundName(sources, fund)}
      </span>
    </span>
  );
}

export function balanceEnd(balance?: SourceFundingBalance) {
  return balance && [...balance.months].at(-1);
}

export function BalanceLabel({
  after,
  before,
}: {
  after?: SourceFundingBalance;
  before?: SourceFundingBalance;
}) {
  const end = balanceEnd(after ?? before);
  const start = balanceEnd(before);
  if (!end) {
    return <span className="text-sm">No forecast available</span>;
  }
  return (
    <span className="relative tabular-nums">
      {start && money(start[1].remaining) !== money(end[1].remaining) && (
        <span className="text-base-content/80">
          {money(start[1].remaining)} →{' '}
        </span>
      )}
      <strong className={end[1].remaining < 0 ? 'text-error' : ''}>
        {money(end[1].remaining)}
      </strong>
      <span className="sr-only"> left in {fundingMonthLabel(end[0])}</span>
    </span>
  );
}

export function FundWarning({ balance }: { balance?: SourceFundingBalance }) {
  const message = balance && assessment(balance);
  return message ? (
    <span className="block text-xs font-medium text-amber-950">{message}</span>
  ) : null;
}

// Plot the same month-end balances used in the worksheet on one source-specific scale.
export function BalanceTrend({
  after,
  before,
  compact = false,
  description,
  id,
  label,
  large = false,
  months,
  stroke,
}: {
  after: SourceFundingBalances;
  before: SourceFundingBalances;
  compact?: boolean;
  description?: string;
  id: number;
  label: string;
  large?: boolean;
  months: string[];
  stroke: string;
}) {
  const points = (balances: SourceFundingBalances) =>
    months.map((m) => balances.get(id)?.months.get(m)?.remaining);
  const draft = points(before);
  const preview = points(after);
  const values = [...draft, ...preview].filter(
    (v): v is number => v !== undefined
  );
  if (!values.length) {
    return null;
  }
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const y = (amount: number) => 94 - (88 * (amount - min)) / (max - min || 1);
  const x = (i: number) => ((i + 0.5) / months.length) * 600;
  const path = (data: typeof draft) =>
    data
      .map((v, i) =>
        v === undefined
          ? ''
          : (i === 0 || data[i - 1] === undefined ? 'M' : 'L') +
            x(i) +
            ' ' +
            y(v)
      )
      .join(' ');
  const changed = preview.some((v, i) => v !== draft[i]);
  return (
    <svg
      aria-label={
        label +
        ' monthly balances' +
        (description ? ' (' + description + ')' : '') +
        '. ' +
        months
          .map((m, i) =>
            preview[i] === undefined
              ? ''
              : fundingMonthLabel(m) + ' ' + money(preview[i])
          )
          .filter(Boolean)
          .join(', ')
      }
      className={large ? 'h-36 w-full' : compact ? 'h-7 w-full' : 'h-9 w-full'}
      preserveAspectRatio="none"
      role="img"
      viewBox="0 0 600 100"
    >
      {min < 0 && (
        <rect fill="#fff1f2" height={100 - y(0)} width={600} y={y(0)} />
      )}
      <line
        stroke="#94a3b8"
        strokeDasharray="3 4"
        vectorEffect="non-scaling-stroke"
        x1="0"
        x2="600"
        y1={y(0)}
        y2={y(0)}
      />
      {changed && (
        <path
          d={path(draft)}
          fill="none"
          stroke="#64748b"
          strokeDasharray="5 4"
          strokeWidth="1.5"
          vectorEffect="non-scaling-stroke"
        />
      )}
      <path
        d={path(preview)}
        fill="none"
        stroke={stroke}
        strokeWidth={large ? 3 : 2}
        vectorEffect="non-scaling-stroke"
      />
      {preview.map(
        (v, i) =>
          v !== undefined && (
            <path
              d={'M' + x(i) + ' ' + y(v) + 'h0.01'}
              key={i}
              stroke={v < 0 ? '#b91c1c' : stroke}
              strokeLinecap="round"
              strokeWidth={large ? 6 : 4}
              vectorEffect="non-scaling-stroke"
            />
          )
      )}
    </svg>
  );
}
