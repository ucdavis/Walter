import { CardTimeline } from '@/components/projections/staffing/CardTimeline.tsx';
import { AssistantWorkspace } from '@/components/projections/staffing/AssistantWorkspace.tsx';
import { TeamBlocks } from '@/components/projections/staffing/TeamBlocks.tsx';
import { FundingBoard } from '@/components/projections/staffing/FundingBoard.tsx';
import { TeamScenario } from '@/components/projections/staffing/TeamScenario.tsx';
import { TimelinePaint } from '@/components/projections/staffing/TimelinePaint.tsx';
import { CompareChoices } from '@/components/projections/staffing/CompareChoices.tsx';
import { AppointmentWorkspace } from '@/components/projections/staffing/AppointmentWorkspace.tsx';
import { useState } from 'react';
import {
  ArrowRightIcon,
  ChatBubbleLeftRightIcon,
  ViewColumnsIcon,
  Bars3BottomLeftIcon,
  ChartBarIcon,
  PaintBrushIcon,
  ScaleIcon,
  CalendarDaysIcon,
  TableCellsIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import type {
  AppointmentFundingMonth,
  ProjectionForecastWindow,
} from '@/lib/piProjection.ts';
import type { SourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import { staffingPeriods } from '@/lib/projectionAllocations.ts';
import { fundingMonthRange } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency } from '@/components/projections/projectionFormatting.ts';
import { GuidedEditor } from '@/components/projections/staffing/GuidedEditor.tsx';
import {
  Calendar,
  CalendarEditor,
  type Selection,
} from '@/components/projections/staffing/CalendarEditor.tsx';
import {
  Worksheet,
  WorksheetEditor,
} from '@/components/projections/staffing/Worksheet.tsx';
import {
  BudgetNotes,
  CoverageNote,
  ShareList,
  SplitBar,
} from '@/components/projections/staffing/FundingHelp.tsx';
import {
  assistantViews,
  isAssistantView,
  type AssistantView,
  type WarningReview,
  color,
  coverageText,
  dayLabel,
  eligibleShares,
  isBalanced,
  pct,
  periodLabel,
  sourceName,
  totalShare,
  type StaffingView,
} from '@/components/projections/staffing/staffing.ts';
import type { ChangeProps } from '@/components/projections/staffing/ChangeDialog.tsx';

const views = [
  {
    help: 'Select an appointment to review its funding timeline, edit distributions, and see alerts and balances for its funding sources.',
    icon: UserGroupIcon,
    label: 'Option 1',
    value: 'option1',
  },
  {
    help: 'Choose a period to change who pays, then review the split before applying it.',
    icon: UserGroupIcon,
    label: 'A · Guided',
    value: 'guided',
  },
  {
    help: 'Select a month or part of a month to move some or all of a share. You can extend the move to the next funding change.',
    icon: CalendarDaysIcon,
    label: 'B · Calendar',
    value: 'calendar',
  },
  {
    help: 'Edit several periods together. Each row shows the shares assigned to one appointment for those dates.',
    icon: TableCellsIcon,
    label: 'C · Worksheet',
    value: 'worksheet',
  },
  {
    help: 'Pick a source and drag across months to preview a change. You can also click one month and Shift-click another.',
    icon: PaintBrushIcon,
    label: 'D · Paint',
    value: 'paint',
  },
  {
    help: 'Choose a person and a share. See how each option affects the budget before choosing who pays.',
    icon: ScaleIcon,
    label: 'E · Compare',
    value: 'choices',
  },
  {
    help: 'Choose a block to split the funding or change who pays. The charts below follow the same months.',
    icon: Bars3BottomLeftIcon,
    label: 'F · Blocks',
    value: 'blocks',
  },
  {
    help: 'Drag a share to another column, or select it and choose a destination. Each card shows when the change will end.',
    icon: ViewColumnsIcon,
    label: 'G · Board',
    value: 'board',
  },
  {
    help: 'Try a funding change across the team. Include or exclude people to see the effect before applying it.',
    icon: ChartBarIcon,
    label: 'H · What if',
    value: 'scenario',
  },
] as const;

export function ViewSwitcher({
  onChange,
  view,
}: {
  onChange: (view?: StaffingView) => void;
  view?: StaffingView;
}) {
  const assisted = isAssistantView(view);
  const chatViews = (Object.keys(assistantViews) as AssistantView[]).sort(
    (a, b) => assistantViews[a].label.localeCompare(assistantViews[b].label)
  );
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <span className="sr-only">Staffing views</span>
      <div
        aria-label="Staffing views"
        className="flex flex-wrap gap-1 rounded-md bg-base-200 p-1"
        role="group"
      >
        <button
          aria-pressed={!view}
          className={'btn btn-sm ' + (!view ? 'btn-primary' : 'btn-ghost')}
          onClick={() => onChange()}
          type="button"
        >
          Current
        </button>
        {assisted &&
          chatViews.map((value) => (
            <button
              aria-pressed={value === view}
              className={
                'btn btn-sm ' + (value === view ? 'btn-primary' : 'btn-ghost')
              }
              key={value}
              onClick={() => onChange(value)}
              type="button"
            >
              {assistantViews[value].label}
            </button>
          ))}
        {!assisted &&
          views.map(({ icon: Icon, label, value }) => (
            <button
              aria-pressed={view === value}
              className={
                'btn btn-sm ' + (view === value ? 'btn-primary' : 'btn-ghost')
              }
              key={value}
              onClick={() => onChange(value)}
              type="button"
            >
              <Icon aria-hidden="true" className="hidden size-4 lg:block" />
              {label}
            </button>
          ))}
      </div>
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-medium text-base-content/75">
          <ChatBubbleLeftRightIcon aria-hidden="true" className="size-4" />
          Simulated assistant
        </span>
        {assisted ? (
          <select
            aria-label="Earlier staffing views"
            className="select select-sm w-auto"
            onChange={(e) =>
              onChange(views.find((v) => v.value === e.target.value)?.value)
            }
            value=""
          >
            <option disabled value="">
              Earlier views
            </option>
            {views.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label}
              </option>
            ))}
          </select>
        ) : (
          chatViews.map((value) => (
            <button
              className="btn btn-sm btn-ghost text-primary"
              key={value}
              onClick={() => onChange(value)}
              type="button"
            >
              {assistantViews[value].label}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

export function ViewIntro({ view }: { view: StaffingView }) {
  if (isAssistantView(view)) {
    return (
      <h2 className="text-xl font-semibold">{assistantViews[view].title}</h2>
    );
  }
  return (
    <div>
      <h2 className="text-xl font-semibold">
        {
          {
            blocks: 'People and funding over time',
            board: 'Who pays for whom?',
            calendar: 'Funding by month',
            choices: 'Compare funding options',
            guided: 'Who pays for each appointment?',
            option1: 'Appointment funding',
            paint: 'Paint the funding timeline',
            scenario: 'What if we change funding?',
            worksheet: 'Funding worksheet',
          }[view]
        }
      </h2>
      <p className="mt-1 max-w-3xl text-sm">
        {views.find((item) => item.value === view)?.help}
      </p>
    </div>
  );
}

export function StaffingViews({
  editorRef,
  forecastWindow,
  months,
  onAdd,
  onApply,
  onEdit,
  onEditDistribution,
  onViewSource,
  plan,
  sourceBalances,
  view,
  warningReview,
}: Pick<ChangeProps, 'plan' | 'onApply' | 'editorRef'> & {
  forecastWindow: ProjectionForecastWindow;
  months: AppointmentFundingMonth[];
  onAdd: () => void;
  onEdit: (id: number) => void;
  onEditDistribution: (id: number) => void;
  onViewSource?: (id: number) => void;
  sourceBalances: SourceFundingBalances;
  view: StaffingView;
  warningReview?: WarningReview;
}) {
  const [selection, setSelection] = useState<
    (Selection & { id: number }) | null
  >(null);
  const { appointments, fundingSources: sources } = plan.content;
  const window = {
    endDate: fundingMonthRange(forecastWindow.endMonth).endDate,
    startDate: fundingMonthRange(forecastWindow.startMonth).startDate,
  };
  const liveProps = {
    months,
    onApply,
    onEdit,
    onViewSource,
    plan,
    sourceBalances,
    window,
  };
  if (view === 'option1') {
    return (
      <AppointmentWorkspace
        {...liveProps}
        onAdd={onAdd}
        onEditDistribution={onEditDistribution}
      />
    );
  }
  if (view === 'cards' && warningReview) {
    return <CardTimeline {...liveProps} review={warningReview} />;
  }
  if (isAssistantView(view)) {
    return <AssistantWorkspace {...liveProps} view={view} />;
  }
  if (view === 'blocks') {
    return <TeamBlocks {...liveProps} />;
  }
  if (view === 'board') {
    return <FundingBoard {...liveProps} />;
  }
  if (view === 'scenario') {
    return <TeamScenario {...liveProps} />;
  }
  if (view === 'paint') {
    return <TimelinePaint {...liveProps} />;
  }
  if (view === 'choices') {
    return <CompareChoices {...liveProps} />;
  }
  return (
    <div className="space-y-4">
      {view === 'calendar' && (
        <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm">
          {[...sources.map((s) => s.id), null].map((id) => (
            <li className="flex items-center gap-1.5" key={id ?? 'outside'}>
              <span
                aria-hidden="true"
                className="size-3 rounded-sm"
                style={{ backgroundColor: color(sources, id) }}
              />
              {sourceName(sources, id)}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className="size-3 rounded-sm bg-base-300" />
            Unassigned
          </li>
        </ul>
      )}
      {appointments.map((appointment) => {
        const { id, name } = appointment;
        const periods = staffingPeriods(appointment, sources, window);
        const draftProps = {
          appointment,
          editorRef,
          onApply,
          onClose: () => setSelection(null),
          periods,
          plan,
        };
        const outside = periods.some((p) =>
          p.shares.some((s) => s.fundingSourceId === null && s.percent > 0)
        );
        return (
          <article
            aria-label={name + ' funding'}
            className="min-w-0 space-y-3 rounded-lg border border-main-border p-4"
            key={id}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="flex flex-wrap items-baseline gap-x-3 text-lg font-semibold wrap-anywhere">
                  {name}
                  <span className="text-sm font-normal text-base-content/80">
                    {[
                      appointment.title,
                      appointment.positionNumber &&
                      appointments.some(
                        (other) => other.name === name && other.id !== id
                      )
                        ? 'Position ' + appointment.positionNumber
                        : null,
                      view === 'worksheet'
                        ? appointment.fte + ' FTE'
                        : pct(appointment.fte) + ' of full time',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </h3>
                {view === 'worksheet' && (
                  <p className="text-sm">
                    {appointment.monthlySalary === null
                      ? 'Salary needed'
                      : formatProjectionCurrency(
                          appointment.monthlySalary * 12
                        ) + ' full-time annual salary'}{' '}
                    · {pct(appointment.cbrRate)} benefit rate ·{' '}
                    {pct(appointment.vacationAccrualRate)} vacation accrual
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  aria-haspopup="dialog"
                  aria-label={'Edit appointment for ' + name}
                  className="btn btn-ghost btn-sm text-primary"
                  id={'edit-appointment-' + id}
                  onClick={() => onEdit(id)}
                  type="button"
                >
                  Edit appointment
                </button>
                {view === 'worksheet' && periods.length > 0 && (
                  <button
                    aria-haspopup="dialog"
                    aria-label={'Edit worksheet for ' + name}
                    className="btn btn-primary btn-sm"
                    onClick={() =>
                      setSelection({
                        dates: periods[0],
                        id,
                        period: periods[0],
                      })
                    }
                    type="button"
                  >
                    Edit worksheet
                  </button>
                )}
              </div>
            </div>
            {appointment.hasUnmatchedFunding && (
              <p className="text-sm">
                Walter couldn’t match an imported task to a source. Check the
                unassigned dates and add the source under Funding if needed.
              </p>
            )}
            {appointment.monthlySalary === null && (
              <p className="text-sm text-error">
                Use Edit appointment to enter the salary before saving. Salary
                costs are missing from this forecast.
              </p>
            )}
            {!periods.length ? (
              <p className="text-sm">
                No active days in this forecast.{' '}
                {appointment.startDate && appointment.startDate > window.endDate
                  ? 'Starts ' + dayLabel(appointment.startDate)
                  : 'Ended ' + dayLabel(appointment.endDate!)}
                . Check the dates in Edit appointment.
              </p>
            ) : view === 'guided' ? (
              <div className="divide-y divide-main-border border-y border-main-border">
                {periods.map((period, index) => {
                  const shares = eligibleShares(period, sources);
                  const total = totalShare(shares);
                  const label = periodLabel(period);
                  return (
                    <div
                      className="grid items-center gap-3 py-3 @2xl:grid-cols-[14rem_minmax(0,1fr)_auto]"
                      key={period.startDate}
                    >
                      <div>
                        <p className="text-sm font-semibold">{label}</p>
                        <p
                          className={
                            'mt-1 text-sm font-medium ' +
                            (isBalanced(total) ? 'text-success' : 'text-error')
                          }
                        >
                          {coverageText(total)}
                        </p>
                      </div>
                      <div className="min-w-0 space-y-2">
                        <SplitBar shares={shares} sources={sources} />
                        <ShareList shares={shares} sources={sources} />
                        <CoverageNote
                          period={period}
                          previous={periods[index - 1]}
                          showTotal={false}
                          sources={sources}
                        />
                      </div>
                      <button
                        aria-haspopup="dialog"
                        aria-label={'Change funding for ' + name + ', ' + label}
                        className={
                          'btn btn-sm ' +
                          (isBalanced(total) ? '' : 'btn-primary')
                        }
                        onClick={() =>
                          setSelection({ dates: period, id, period })
                        }
                        type="button"
                      >
                        Change funding{' '}
                        <ArrowRightIcon aria-hidden="true" className="size-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <>
                {view === 'calendar' ? (
                  <Calendar
                    forecastWindow={forecastWindow}
                    name={name}
                    onSelect={(s) => setSelection({ ...s, id })}
                    periods={periods}
                    sources={sources}
                  />
                ) : (
                  <Worksheet name={name} periods={periods} sources={sources} />
                )}
                {periods
                  .filter(
                    (p) =>
                      !isBalanced(totalShare(eligibleShares(p, sources))) ||
                      p.shares.some(
                        (s) =>
                          s.percent > 0 &&
                          !eligibleShares(p, sources).includes(s)
                      )
                  )
                  .map((p) => (
                    <div
                      className="border-l-4 border-warning pl-3 text-sm"
                      key={p.startDate}
                    >
                      <span className="font-semibold">{periodLabel(p)}</span>
                      <CoverageNote
                        period={p}
                        previous={periods[periods.indexOf(p) - 1]}
                        sources={sources}
                      />
                    </div>
                  ))}
              </>
            )}
            {outside && (
              <p className="text-sm text-base-content/80">
                Outside this plan means another budget pays that share. It
                counts toward 100% and adds $0 to this plan.
              </p>
            )}
            <BudgetNotes
              months={months.filter((m) => m.appointmentId === id)}
              onViewSource={onViewSource}
              sourceBalances={sourceBalances}
              sources={sources}
            />
            {selection?.id === id &&
              (view === 'guided' ? (
                <GuidedEditor {...draftProps} period={selection.period} />
              ) : view === 'calendar' ? (
                <CalendarEditor
                  {...draftProps}
                  dates={selection.dates}
                  period={selection.period}
                />
              ) : (
                <WorksheetEditor {...draftProps} />
              ))}
          </article>
        );
      })}
    </div>
  );
}
