import { ExclamationTriangleIcon } from '@heroicons/react/24/solid';
import { projectionSeriesTextColor } from '@/components/projections/projectionFormatting.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { projectionFundingWarningTooltip } from '@/shared/tooltips.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import { fundColor } from '@/components/projections/staffing/TeamTools.tsx';
import {
  fundName,
  pieces,
  type Fund,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  pct,
  periodLabel,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

export function BlockLayers({
  period,
  solid = false,
  sources,
  warnings,
}: {
  period: FundingPeriod;
  solid?: boolean;
  sources: Sources;
  warnings?: ReadonlyMap<Fund, string>;
}) {
  const parts = pieces(period, sources);
  return (
    <>
      {parts.map(({ amount, fund }, index) => {
        const c = fundColor(sources, fund);
        const empty = solid && fund === 'open';
        const warning = warnings?.get(fund);
        return (
          <span
            className={
              'flex w-full basis-0 items-center overflow-hidden font-semibold whitespace-nowrap ' +
              (solid
                ? 'min-h-8 gap-2 rounded-sm px-3 text-sm'
                : 'min-h-0 border-l-4 px-2 text-xs text-slate-950') +
              (empty ? ' border border-dashed border-base-content/50' : '')
            }
            key={index}
            style={{
              backgroundColor: solid
                ? empty
                  ? 'var(--color-base-300)'
                  : c
                : 'color-mix(in srgb,' + c + ' 18%,white)',
              backgroundImage:
                !solid && fund === 'open'
                  ? 'repeating-linear-gradient(135deg,transparent 0 6px,rgb(180 120 0 / 12%) 6px 10px)'
                  : undefined,
              borderColor: empty ? undefined : c,
              color: solid
                ? empty
                  ? 'var(--color-base-content)'
                  : fund === null
                    ? 'var(--color-neutral-content)'
                    : projectionSeriesTextColor(
                        sources.findIndex((source) => source.id === fund)
                      )
                : undefined,
              flexGrow: amount,
            }}
          >
            <span className="truncate">
              {fund === 'open' && !solid ? '+ ' : ''}
              {pct(amount)} {fundName(sources, fund)}
            </span>
            {warning && (
              <TooltipLabel
                asChild
                clickToOpen
                label={
                  <button
                    aria-label={`Funding warning for ${fundName(sources, fund)}, ${periodLabel(period)}`}
                    className="ml-auto inline-flex shrink-0 cursor-help rounded-full bg-base-100 p-0.5 text-warning focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-base-content"
                    type="button"
                  >
                    <ExclamationTriangleIcon
                      aria-hidden="true"
                      className="size-4"
                    />
                  </button>
                }
                tooltip={projectionFundingWarningTooltip(
                  fundName(sources, fund),
                  warning,
                  periodLabel(period)
                )}
              />
            )}
          </span>
        );
      })}
    </>
  );
}
