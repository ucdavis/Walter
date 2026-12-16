import { useState } from 'react';
import { PencilSquareIcon } from '@heroicons/react/24/outline';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import {
  ScheduleNotes,
  type LiveProps,
} from '@/components/projections/staffing/TimelinePaint.tsx';
import {
  color,
  eligibleShares,
  isBalanced,
  totalShare,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';
import {
  assessment,
  fundName,
  type Fund,
  type Member,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  getAppointmentFundingShortfalls,
  type SourceFundingBalance,
  type SourceFundingBalances,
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

export function Person({
  member,
  props,
}: {
  member: Member;
  props: LiveProps;
}) {
  return (
    <button
      aria-label={'Edit appointment for ' + member.name}
      className="inline-flex items-center gap-1 text-left font-semibold hover:text-primary hover:underline wrap-anywhere"
      id={'edit-appointment-' + member.item.id}
      onClick={() => props.onEdit(member.item.id)}
      type="button"
    >
      {member.name}{' '}
      <PencilSquareIcon
        aria-hidden="true"
        className="size-3.5 shrink-0 text-base-content/65"
      />
    </button>
  );
}

export function TeamNote({
  member,
  props,
}: {
  member: Member;
  props: LiveProps;
}) {
  const { item, periods } = member;
  const [open, setOpen] = useState(false);
  const { months, onViewSource, plan, sourceBalances } = props;
  const sources = plan.content.fundingSources;
  const funding = months.filter((m) => m.appointmentId === item.id);
  const short = getAppointmentFundingShortfalls(funding, sourceBalances)[0];
  const issue = periods.find((p) => {
    const active = eligibleShares(p, sources);
    return active.length !== p.shares.length || !isBalanced(totalShare(active));
  });
  const unknown = funding.some((m) =>
    m.shares.some(
      (s) =>
        s.fundingSourceId !== null &&
        s.percent > 0 &&
        sourceBalances.get(s.fundingSourceId)?.basis === 'unknown'
    )
  );
  const flags = [
    item.monthlySalary === null && 'No salary',
    item.hasUnmatchedFunding && 'Unmatched',
    issue &&
      (totalShare(eligibleShares(issue, sources)) > 1
        ? 'Overlap'
        : totalShare(eligibleShares(issue, sources)) < 1
          ? 'Open time'
          : 'Inactive source'),
    short
      ? short.personnelDeficits.some((d) => d.missingBudget)
        ? 'Missing budget'
        : 'Budget shortfall'
      : unknown && 'Check budget',
  ].filter(Boolean);
  if (!flags.length) {
    return null;
  }
  return (
    <details
      className="text-sm"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-medium text-xs text-amber-950 underline decoration-dotted underline-offset-2">
        {flags.join(' · ')}
      </summary>
      {open && (
        <div className="mt-1 rounded bg-base-100 p-2">
          <ScheduleNotes
            expanded
            item={item}
            months={months}
            onViewSource={onViewSource}
            periods={periods}
            sourceBalances={sourceBalances}
            sources={sources}
          />
        </div>
      )}
    </details>
  );
}

export function Impact({
  after,
  before,
  edits,
  showBalances = true,
}: {
  after: LiveProps;
  before: LiveProps;
  edits: number[];
  showBalances?: boolean;
}) {
  const sources = before.plan.content.fundingSources;
  const others = before.plan.content.appointments.filter(
    (a) => !edits.includes(a.id)
  );
  const warnings = (props: LiveProps, id: number) =>
    getAppointmentFundingShortfalls(
      props.months.filter((m) => m.appointmentId === id),
      props.sourceBalances
    );
  const affected = others.filter((a) => {
    const previous = warnings(before, a.id);
    return warnings(after, a.id).some(
      (w) =>
        !previous.some(
          (p) => p.fundingSourceId === w.fundingSourceId && p.month === w.month
        )
    );
  });
  const changed = sources.filter(
    (s) =>
      money(balanceEnd(before.sourceBalances.get(s.id))?.[1].remaining) !==
      money(balanceEnd(after.sourceBalances.get(s.id))?.[1].remaining)
  );
  return (
    <>
      {showBalances && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <strong>Preview</strong>
          {changed.length
            ? changed.map((s) => (
                <span
                  className="inline-flex flex-wrap items-center gap-x-2"
                  key={s.id}
                >
                  <FundLabel fund={s.id} sources={sources} />
                  <BalanceLabel
                    after={after.sourceBalances.get(s.id)}
                    before={before.sourceBalances.get(s.id)}
                  />
                  <FundWarning balance={after.sourceBalances.get(s.id)} />
                </span>
              ))
            : 'No change to ending balances.'}
        </div>
      )}
      {!!affected.length && (
        <p className="text-sm font-medium text-amber-950">
          New budget warnings also affect{' '}
          {affected.map((a) => a.name).join(', ')}.
        </p>
      )}
    </>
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

// Plot the same month-end balances used in the worksheet, on one scale for both versions.
export function BalanceTrend({
  after,
  before,
  id,
  label,
  large = false,
  months,
  stroke,
}: {
  after: SourceFundingBalances;
  before: SourceFundingBalances;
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
        ' monthly balances. ' +
        months
          .map((m, i) =>
            preview[i] === undefined
              ? ''
              : fundingMonthLabel(m) + ' ' + money(preview[i])
          )
          .filter(Boolean)
          .join(', ')
      }
      className={large ? 'h-36 w-full' : 'h-9 w-full'}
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
