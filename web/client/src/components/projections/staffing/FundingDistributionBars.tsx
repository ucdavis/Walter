import { ExclamationTriangleIcon } from '@heroicons/react/24/solid';
import { projectionSeriesTextColor } from '@/components/projections/projectionFormatting.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import {
  projectionFundingPeriodTooltip,
  projectionFundingWarningTooltip,
} from '@/shared/tooltips.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import type { SourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import { fundColor } from '@/components/projections/staffing/TeamTools.tsx';
import {
  assessment,
  fundName,
  type Fund,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  type Dates,
  pct,
  periodLabel,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

function FundingBar({
  amount,
  fund,
  name,
  onEdit,
  period,
  sources,
  warning,
}: {
  amount: number;
  fund: Fund;
  name: string;
  onEdit: () => void;
  period: Dates;
  sources: Sources;
  warning?: string;
}) {
  const dates = periodLabel(period);
  const empty = fund === 'open';
  const source = fundName(sources, fund);
  const label = `${pct(amount)} ${source}`;
  return (
    <div
      className="relative mx-[min(0.25rem,5%)] flex min-h-8 basis-0"
      style={{ flexGrow: amount }}
    >
      <TooltipLabel
        asChild
        hoverEnabled={false}
        label={
          <button
            aria-haspopup="dialog"
            aria-label={`${label}, edit funding for ${name}, ${dates}`}
            className={`w-full min-w-0 cursor-pointer truncate rounded-sm px-3 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current ${empty ? 'border border-dashed border-base-content/50 bg-base-300 text-base-content' : ''} ${warning ? 'pr-10' : ''}`}
            onClick={onEdit}
            style={{
              backgroundColor: empty ? undefined : fundColor(sources, fund),
              color: empty
                ? undefined
                : fund === null
                  ? 'var(--color-neutral-content)'
                  : projectionSeriesTextColor(
                      sources.findIndex((source) => source.id === fund)
                    ),
            }}
            type="button"
          >
            {label}
          </button>
        }
        tooltip={projectionFundingPeriodTooltip(label, dates)}
      />
      {warning && (
        <TooltipLabel
          asChild
          clickToOpen
          label={
            <button
              aria-label={`Funding warning for ${source}, ${dates}`}
              className="absolute top-1/2 right-2 inline-flex -translate-y-1/2 cursor-help rounded-full bg-base-100 p-0.5 text-warning focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-base-content"
              type="button"
            >
              <ExclamationTriangleIcon aria-hidden="true" className="size-4" />
            </button>
          }
          tooltip={projectionFundingWarningTooltip(source, warning, dates)}
        />
      )}
    </div>
  );
}

export function FundingDistributionBars({
  name,
  onEdit,
  open,
  period,
  sourceBalances,
  sources,
}: {
  name: string;
  onEdit: () => void;
  open: number;
  period: FundingPeriod;
  sourceBalances: SourceFundingBalances;
  sources: Sources;
}) {
  const labels = period.shares.map(
    ({ fundingSourceId, percent }) =>
      pct(percent) + ' ' + fundName(sources, fundingSourceId)
  );
  if (open > 0) {
    labels.push(pct(open) + ' Open time');
  }
  const warnings = new Map<Fund, string>();
  for (const { fundingSourceId: fund } of period.shares) {
    const balance = typeof fund === 'number' && sourceBalances.get(fund);
    if (!balance) {
      continue;
    }
    const warning = assessment({
      ...balance,
      months: new Map(
        [...balance.months].filter(
          ([month]) =>
            month >= period.startDate.slice(0, 7) &&
            month <= period.endDate.slice(0, 7)
        )
      ),
    });
    if (warning) {
      warnings.set(fund, warning);
    }
  }
  const warningDescription = [...warnings]
    .map(([fund, warning]) => `${fundName(sources, fund)}: ${warning}`)
    .join('. ');
  return (
    <div
      aria-label={`${name}, ${periodLabel(period)}: ${labels.join(', ')}${warningDescription ? `. Warning. ${warningDescription}` : ''}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5 overflow-hidden"
      role="group"
    >
      {period.shares.map(({ fundingSourceId, percent }, index) => (
        <FundingBar
          amount={percent}
          fund={fundingSourceId}
          key={index}
          name={name}
          onEdit={onEdit}
          period={period}
          sources={sources}
          warning={warnings.get(fundingSourceId)}
        />
      ))}
      {open > 0 && (
        <FundingBar
          amount={open}
          fund="open"
          name={name}
          onEdit={onEdit}
          period={period}
          sources={sources}
        />
      )}
    </div>
  );
}
