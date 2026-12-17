import { useState } from 'react';
import { ExclamationTriangleIcon } from '@heroicons/react/24/solid';
import { projectionSeriesTextColor } from '@/components/projections/projectionFormatting.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import {
  projectionFundingWarningTooltip,
  tooltipDefinitions,
} from '@/shared/tooltips.ts';
import {
  fundingMonthLabel,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';
import { type FundingPeriod } from '@/lib/projectionAllocations.ts';
import { useFundingHistory } from '@/components/projections/staffing/directFunding.ts';
import {
  band,
  HistoryBar,
  type LiveProps,
} from '@/components/projections/staffing/TimelinePaint.tsx';
import {
  ShareMixer,
  type BlockEdit,
} from '@/components/projections/staffing/ShareMixer.tsx';
import {
  Person,
  Impact,
  TeamNote,
  FundLabel,
  BalanceLabel,
  BalanceTrend,
  FundWarning,
  fundColor,
} from '@/components/projections/staffing/TeamTools.tsx';
import {
  asShares,
  describeSplit,
  fundName,
  pieces,
  previewTeam,
  team,
  type Fund,
  type Member,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  color,
  covers,
  dateError,
  dayLabel,
  pct,
  periodLabel,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

const columns = 'grid grid-cols-[12rem_minmax(0,1fr)_11rem] items-center';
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
function Block({
  choose,
  filter,
  months,
  period,
  person,
  selected,
  sources,
}: {
  choose: (cut?: string) => void;
  filter?: Fund;
  months: string[];
  period: FundingPeriod;
  person: string;
  selected: boolean;
  sources: Sources;
}) {
  const parts = pieces(period, sources);
  const description = describeSplit(period, sources);
  const dim = filter !== undefined && !parts.some((p) => p.fund === filter);
  return (
    <TooltipLabel
      asChild
      label={
        <button
          aria-pressed={selected}
          className={
            'absolute inset-y-1 flex min-w-[3px] flex-col justify-center overflow-hidden rounded-md border-x border-base-100 text-left transition-shadow hover:z-10 hover:ring-2 hover:ring-primary focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary ' +
            (selected ? 'z-10 ring-2 ring-primary ring-offset-1' : '') +
            (dim ? ' grayscale opacity-40' : '')
          }
          onClick={(e) => {
            const box = e.currentTarget.parentElement!.getBoundingClientRect();
            const month =
              months[
                Math.floor(((e.clientX - box.left) / box.width) * months.length)
              ];
            choose(e.detail && month ? month + '-01' : undefined);
          }}
          style={band(period, months)}
          type="button"
        >
          <span className="sr-only">
            {person}, {periodLabel(period)}.{' '}
          </span>
          <BlockLayers period={period} sources={sources} />
        </button>
      }
      tooltip={
        <div className="space-y-1">
          <strong>
            {person} · {periodLabel(period)}
          </strong>
          <p>{description}</p>
          <p>{tooltipDefinitions.projectionFundingBlock}</p>
        </div>
      }
      variant="card"
    />
  );
}

export function TeamBlocks(props: LiveProps) {
  const { plan, sourceBalances, window } = props;
  const sources = plan.content.fundingSources;
  const members = team(plan, window);
  const [selection, select] = useState<BlockEdit>();
  const [filter, setFilter] = useState<Fund>();
  const history = useFundingHistory(props);
  const months = fundingMonths({
    endMonth: window.endDate.slice(0, 7),
    startMonth: window.startDate.slice(0, 7),
  });
  const member = members.find((m) => m.item.id === selection?.id);
  const edit =
    member &&
    selection &&
    member.periods.some(
      (p) => JSON.stringify(p) === JSON.stringify(selection.period)
    )
      ? selection
      : undefined;
  const change = edit && { ...edit.dates, shares: asShares(edit.split) };
  const changed =
    edit &&
    JSON.stringify(asShares(pieces(edit.period, sources))) !==
      JSON.stringify(change?.shares);
  const invalid = edit && dateError(edit.dates, edit.period);
  const unavailable =
    change &&
    sources.find(
      (s) =>
        change.shares.some((p) => p.fundingSourceId === s.id) &&
        !covers(s, change)
    );
  const error =
    invalid ??
    (unavailable
      ? unavailable.name +
        ' is unavailable for some dates. Choose another source or shorten the range.'
      : null);
  const trial =
    member && change && changed && !error
      ? previewTeam(plan, [{ appointment: member.item, changes: [change] }])
      : null;
  const balances = trial?.balances ?? sourceBalances;
  const visible = trial?.draft
    ? {
        ...props,
        months: trial.months,
        plan: trial.draft,
        sourceBalances: balances,
      }
    : props;
  const previewMembers = trial?.draft ? team(trial.draft, window) : members;
  const stripes = {
    backgroundImage:
      'linear-gradient(to right, rgb(100 116 139/.15) 1px, transparent 1px)',
    backgroundSize: 100 / months.length + '% 100%',
  };
  const monthsHeader = (
    <div className="flex text-xs font-medium text-base-content/80">
      {months.map((m) => (
        <span className="flex-1 text-center" key={m}>
          {fundingMonthLabel(m).replace(' 20', ' ’')}
        </span>
      ))}
    </div>
  );
  function choose(m: Member, p: FundingPeriod, cut?: string) {
    if (edit?.id === m.item.id && edit.period.startDate === p.startDate) {
      select({ ...edit, cut });
      return;
    }
    select({
      cut,
      dates: { endDate: p.endDate, startDate: p.startDate },
      id: m.item.id,
      period: p,
      split: pieces(p, sources),
    });
  }
  const cancel = () => select(undefined);
  const layout = { minWidth: 368 + months.length * 51 };
  return (
    <section
      aria-label="Team funding timeline"
      className="@container overflow-clip rounded-xl border border-main-border text-sm"
    >
      <div
        aria-label="Appointment blocks and source balances"
        className="relative overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <div style={layout}>
          <div className={columns + ' bg-base-200 py-2'}>
            <strong className="pl-3">Team · {members.length}</strong>
            {monthsHeader}
            <span className="pl-3 font-semibold">
              {trial?.draft ? 'Preview' : 'Review'}
            </span>
          </div>
          {members.map((m, i) => {
            const selected = m.item.id === edit?.id;
            return (
              <div
                className={
                  columns +
                  ' border-t border-main-border ' +
                  (selected ? 'bg-primary/[.04]' : '')
                }
                key={m.item.id}
              >
                <div className="min-w-0 px-3 py-1">
                  <Person member={m} props={props} />
                  <div className="truncate text-xs text-base-content/75">
                    {pct(m.item.fte)} · {m.item.title}
                  </div>
                </div>
                <div
                  className="relative bg-base-200/60"
                  style={{
                    ...stripes,
                    height: Math.max(
                      52,
                      selected && edit ? edit.split.length * 18 + 10 : 0,
                      ...m.periods.map(
                        (p) => pieces(p, sources).length * 18 + 10
                      )
                    ),
                  }}
                >
                  {m.periods.map((p) => (
                    <Block
                      choose={(cut) => choose(m, p, cut)}
                      filter={filter}
                      key={p.startDate}
                      months={months}
                      period={p}
                      person={m.name}
                      selected={
                        selected && edit.period.startDate === p.startDate
                      }
                      sources={sources}
                    />
                  ))}
                  {selected && edit && !invalid && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-1 z-10 flex flex-col overflow-hidden rounded border-2 border-primary"
                      style={band(edit.dates, months)}
                    >
                      {trial?.draft && change && (
                        <BlockLayers period={change} sources={sources} />
                      )}
                    </div>
                  )}
                  {!m.periods.length && (
                    <p className="p-3">Outside the forecast</p>
                  )}
                </div>
                <div className="px-3 has-[details[open]]:col-span-full">
                  <TeamNote member={previewMembers[i]} props={visible} />
                </div>
                {selected && edit && member && change && (
                  <div className="sticky left-0 col-span-full w-[100cqi]">
                    <ShareMixer
                      apply={() => {
                        if (
                          trial?.draft &&
                          history.apply(
                            member.item,
                            [change],
                            member.name +
                              ' · ' +
                              periodLabel(change) +
                              ' · ' +
                              describeSplit(change, sources)
                          )
                        ) {
                          cancel();
                        }
                      }}
                      cancel={cancel}
                      changed={!!changed}
                      edit={edit}
                      error={error ?? trial?.error}
                      key={edit.id + '-' + edit.period.startDate}
                      name={member.name}
                      sources={sources}
                      update={select}
                    >
                      {trial?.draft && (
                        <Impact
                          after={visible}
                          before={props}
                          edits={[member.item.id]}
                        />
                      )}
                    </ShareMixer>
                  </div>
                )}
              </div>
            );
          })}

          <div
            className={
              columns + ' border-y border-main-border bg-base-200 py-2'
            }
          >
            <strong className="pl-3">Funding sources</strong>
            {monthsHeader}
            <span className="pl-3 font-semibold">Ending balance</span>
          </div>
          {sources.map((s) => (
            <div
              className={
                columns +
                ' border-b border-main-border last:border-0 ' +
                (filter === s.id ? 'bg-primary/5' : '')
              }
              key={s.id}
            >
              <button
                aria-pressed={filter === s.id}
                className="min-w-0 px-3 py-2 text-left font-semibold hover:underline"
                onClick={() => setFilter(filter === s.id ? undefined : s.id)}
                type="button"
              >
                <span className="sr-only">Highlight </span>
                <FundLabel fund={s.id} sources={sources} />
                {s.endDate && s.endDate < window.endDate && (
                  <span className="block text-xs font-normal">
                    Ends {dayLabel(s.endDate)}
                  </span>
                )}
              </button>
              <div className="py-1" style={stripes}>
                <BalanceTrend
                  after={balances}
                  before={sourceBalances}
                  id={s.id}
                  label={s.name}
                  months={months}
                  stroke={color(sources, s.id)}
                />
              </div>
              <div className="px-3 py-1">
                <BalanceLabel
                  after={balances.get(s.id)}
                  before={sourceBalances.get(s.id)}
                />
                <FundWarning balance={balances.get(s.id)} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <p className="border-t border-main-border px-3 py-2 text-xs text-base-content/75">
        Select a source to highlight its blocks. Each chart uses its own scale.{' '}
        {trial?.draft && 'Dashed lines show balances before this change. '}
        Outside funding counts toward 100% at no cost here.
      </p>
      <HistoryBar history={history} onReset={cancel} />
    </section>
  );
}
