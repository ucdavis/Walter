import type { ComponentType, ReactNode, SVGProps } from 'react';
import {
  BanknotesIcon,
  CalculatorIcon,
  ClockIcon,
  HeartIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import type { summarizePositions } from '@/lib/staffingListView.ts';
import { formatWholeDollars } from '@/components/staffingList/FundTotalsPanel.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

type Summary = ReturnType<typeof summarizePositions>;

export function SummaryCell({
  Icon,
  label,
  tooltip,
  value,
}: {
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  tooltip?: string;
  value: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <Icon aria-hidden="true" className="size-4" />
      <dt className="stat-label-lg">
        {tooltip ? <TooltipLabel label={label} tooltip={tooltip} /> : label}
      </dt>
      <dd className="stat-value-lg break-words tabular-nums">{value}</dd>
    </div>
  );
}

/** Totals over every position in the result, whatever the filters show. */
export function SummaryStrip({ summary }: { summary: Summary }) {
  return (
    <section
      aria-label="Summary"
      className="rounded-md border border-main-border bg-base-200 px-6 py-4"
    >
      <dl className="grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
        <SummaryCell
          Icon={UsersIcon}
          label="Positions"
          value={summary.positions}
        />
        <SummaryCell
          Icon={ClockIcon}
          label="Total FTE"
          value={summary.fte.toFixed(2)}
        />
        <SummaryCell
          Icon={BanknotesIcon}
          label="Annual salary"
          value={formatWholeDollars(summary.annualSalary)}
        />
        <SummaryCell
          Icon={HeartIcon}
          label="CBR"
          tooltip={tooltipDefinitions.staffingAnnualCbr}
          value={formatWholeDollars(summary.annualBenefits)}
        />
        <SummaryCell
          Icon={CalculatorIcon}
          label="Total cost"
          value={formatWholeDollars(summary.totalCost)}
        />
      </dl>
    </section>
  );
}
