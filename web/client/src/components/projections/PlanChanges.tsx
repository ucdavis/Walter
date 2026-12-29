import {
  ArrowPathIcon,
  BanknotesIcon,
  DocumentTextIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ChartStringCopyButton,
  FinjectorLink,
} from '@/components/project/FinjectorLink.tsx';
import { projectExpenditureCategoryColor } from '@/components/project/projectChartColors.ts';
import { ChangeTable } from '@/components/projections/ChangeTable.tsx';
import { formatCurrency } from '@/lib/currency.ts';
import { getSourceFundingBasis } from '@/lib/projectionBudgets.ts';
import {
  allocationPeriodLabel,
  buildPlanChanges,
  changeDate,
  changePercent,
  type AssumptionChange,
  type FundingChange,
  type StaffingChange,
} from '@/lib/projectionChanges.ts';
import type { SourceOperationResult } from '@/lib/projectionSources.ts';
import {
  sourceSplit,
  SPLIT_OUTSIDE_PLAN,
  type SourceValueTarget,
} from '@/lib/projectionSourceValues.ts';
import { RefreshReview } from '@/components/projections/RefreshReview.tsx';
import type {
  CapturedFundingSource,
  ProjectionDraft,
} from '@/queries/projections.ts';

/** Where focus goes after a value is restored; the entry may be gone by then. */
const entryId = (target: SourceValueTarget) =>
  'appointmentId' in target
    ? `plan-change-person-${target.appointmentId}`
    : `plan-change-source-${target.fundingSourceId}`;

const UseSourceContext = createContext<{
  failure: { error: string; target: string } | null;
  restore: (target: SourceValueTarget) => void;
}>({ failure: null, restore: () => {} });

function UseSourceButton({
  label,
  target,
  what,
}: {
  label: string;
  target: SourceValueTarget;
  what: string;
}) {
  const { failure, restore } = useContext(UseSourceContext);
  return (
    <>
      <button
        aria-label={`${label}: ${what}`}
        className="btn btn-sm"
        onClick={() => restore(target)}
        type="button"
      >
        {label}
      </button>
      {failure?.target === JSON.stringify(target) && (
        <p
          className="mt-1 ml-auto max-w-56 text-sm whitespace-normal text-error"
          role="alert"
        >
          {failure.error}
        </p>
      )}
    </>
  );
}

function MissingBadge({ system }: { system: string }) {
  return (
    <span className="badge badge-soft badge-warning badge-sm">
      Not in {system}
    </span>
  );
}

function Assumptions({
  added,
  appointmentId,
  label,
  rows,
  subject,
  system = 'PPM',
}: {
  added: boolean;
  /** Supplied when each value can be put back on its own. */
  appointmentId?: number;
  label: string;
  rows: AssumptionChange[];
  subject?: string;
  system?: string;
}) {
  if (!rows.length) {
    return null;
  }
  return (
    <div className="mt-3">
      <ChangeTable
        afterHeading="Your plan"
        beforeHeading={added ? undefined : system}
        label={label}
        rows={rows.map((row) => ({
          // A missing salary is unknown, while a missing date is a real source value.
          action: appointmentId !== undefined &&
            row.field &&
            !(row.field === 'monthlySalary' && row.original === null) && (
              <UseSourceButton
                label="Use UCPath"
                target={{
                  appointmentId,
                  field: row.field,
                  kind: 'appointment',
                }}
                what={`${row.label} for ${subject}`}
              />
            ),
          after: row.planned,
          before: row.original,
          label: row.label,
        }))}
      />
    </div>
  );
}

function ChartStringActions({ source }: { source?: CapturedFundingSource }) {
  const segments = {
    org: source?.projectOwningOrgCode,
    project: source?.projectNumber,
    task: source?.taskNumber,
  };
  return (
    <>
      <FinjectorLink {...segments} />
      <ChartStringCopyButton {...segments} />
    </>
  );
}

function StaffingEntry({
  change,
  content,
  sourceNames,
  sources,
}: {
  change: StaffingChange;
  content: ProjectionDraft['content'];
  sourceNames: Map<number, string>;
  sources: Map<number, CapturedFundingSource>;
}) {
  const {
    allocationCaptureUnavailable,
    allocations,
    appointment,
    assumptions,
    kind,
  } = change;
  const name = appointment.name || `Appointment ${appointment.id}`;
  const splitFits =
    appointment.allocations !== null &&
    sourceSplit(content, appointment.allocations) !== null;
  return (
    <article className="min-w-0 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4
            className="scroll-mt-24 font-semibold wrap-anywhere"
            id={entryId({ appointmentId: appointment.id, kind: 'allocations' })}
            tabIndex={-1}
          >
            {name}
          </h4>
          <p className="mt-0.5 text-sm wrap-anywhere text-base-content/70">
            {[
              appointment.title,
              appointment.jobCode && 'Job ' + appointment.jobCode,
              appointment.positionNumber &&
                'Position ' + appointment.positionNumber,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {kind === 'added' && (
          <span className="badge badge-soft badge-primary badge-sm">
            New appointment
          </span>
        )}
        {kind === 'missing' && <MissingBadge system="UCPath" />}
        {kind === 'excluded' && (
          <span className="badge badge-ghost badge-sm">
            Excluded from this plan
          </span>
        )}
      </div>
      <Assumptions
        added={kind === 'added'}
        appointmentId={kind === 'changed' ? appointment.id : undefined}
        label="Assumption"
        rows={assumptions}
        subject={name}
        system="UCPath"
      />
      {allocationCaptureUnavailable && (
        <p className="mt-3 text-sm text-base-content/70">
          Original funding allocations were unavailable at capture.
        </p>
      )}
      {allocations.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-primary">
            Funding allocation
          </summary>
          {allocations.map((period) => (
            <div className="mt-3" key={period.startDate ?? 'start'}>
              <p className="mb-2 text-sm font-medium text-base-content/85">
                {allocationPeriodLabel(period)}
              </p>
              <ChangeTable
                afterHeading="Your plan"
                beforeHeading={kind === 'added' ? undefined : 'UCPath'}
                label={allocationPeriodLabel(period)}
                regionLabel={`Funding allocation ${allocationPeriodLabel(period)}`}
                rowHeading="Funding source"
                rows={period.shares.map((share) => ({
                  after: changePercent(share.planned),
                  before:
                    share.original === null
                      ? 'Unavailable'
                      : changePercent(share.original),
                  label:
                    share.fundingSourceId === null
                      ? 'Outside this plan'
                      : sourceNames.get(share.fundingSourceId)!,
                  labelActions: share.fundingSourceId !== null && (
                    <ChartStringActions
                      source={sources.get(share.fundingSourceId)}
                    />
                  ),
                }))}
              />
            </div>
          ))}
        </details>
      )}
      {kind === 'changed' &&
        allocations.length > 0 &&
        appointment.allocations && (
          <div className="mt-3 flex items-center justify-between gap-3">
            <p className="text-sm">
              Funding split differs from UCPath.
              {!splitFits && ` ${SPLIT_OUTSIDE_PLAN}`}
            </p>
            {splitFits && (
              <div className="text-right">
                <UseSourceButton
                  label="Use UCPath"
                  target={{
                    appointmentId: appointment.id,
                    kind: 'allocations',
                  }}
                  what={`funding split for ${name}`}
                />
              </div>
            )}
          </div>
        )}
    </article>
  );
}

function budgetSummary(change: FundingChange) {
  if (change.plannedSource) {
    return 'Proposed funding';
  }
  if (change.total.adjustment > 0) {
    return 'Overall funding increased';
  }
  if (change.total.adjustment < 0) {
    return 'Overall funding decreased';
  }
  if (change.categories.some((row) => row.adjustment !== 0)) {
    return 'Budget redistributed across categories';
  }
  return change.categories.length
    ? 'Category budget established'
    : 'Available funding';
}

function fractionDigits(amount: number) {
  // Ignore binary floating-point tails from adding or subtracting balances.
  const [coefficient, exponent = '0'] = Number(amount.toPrecision(15))
    .toString()
    .split('e');
  return (coefficient.split('.')[1]?.length ?? 0) - Number(exponent);
}

function FundingEntry({
  change,
  planCaptureDate,
}: {
  change: FundingChange;
  planCaptureDate: string;
}) {
  const { categories, dates, missing, plannedSource, source, total } = change;
  const comparable = !plannedSource && !missing;
  const budgetChanged = categories.length > 0 || total.adjustment !== 0;
  const datesChanged = dates.some(
    ({ original, planned }) => original !== planned
  );
  const captureDate = changeDate(change.capturedAt);
  const maximumFractionDigits =
    getSourceFundingBasis(source) === 'categories'
      ? undefined
      : Math.min(
          28,
          Math.max(
            2,
            fractionDigits(total.original ?? 0),
            fractionDigits(total.revised),
            total.adjustment === 0
              ? 0
              : -Math.floor(Math.log10(Math.abs(total.adjustment)))
          )
        );
  const money = useMemo(
    () =>
      maximumFractionDigits === undefined
        ? formatCurrency
        : new Intl.NumberFormat('en-US', {
            currency: 'USD',
            maximumFractionDigits,
            style: 'currency',
          }).format,
    [maximumFractionDigits]
  );
  return (
    <article className="min-w-0 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4
            className="scroll-mt-24 font-semibold wrap-anywhere"
            id={entryId({ fundingSourceId: source.id, kind: 'budget' })}
            tabIndex={-1}
          >
            {source.name}
          </h4>
          <p className="mt-0.5 text-sm wrap-anywhere text-base-content/70">
            {[
              source.projectNumber && 'Project ' + source.projectNumber,
              source.taskNumber && 'Task ' + source.taskNumber,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {missing && <MissingBadge system="PPM" />}
        {plannedSource && (
          <span className="badge badge-soft badge-primary badge-sm">
            New planned funding source
          </span>
        )}
      </div>
      {!plannedSource && captureDate !== planCaptureDate && (
        <p className="mt-1 text-sm text-base-content/70">
          PPM data captured {captureDate}
        </p>
      )}
      <p className="mt-3 text-sm font-medium text-base-content/85">
        {budgetSummary(change)}
      </p>
      <div
        aria-label="Budget comparison"
        className="mt-2 overflow-x-auto rounded-lg border border-main-border"
        role="region"
        tabIndex={0}
      >
        <table
          aria-label={budgetSummary(change)}
          className="table expenditure-category-table w-full min-w-xl tabular-nums"
        >
          <thead className="bg-base-200 text-base-content/85">
            <tr>
              <th className="w-2/5" scope="col">
                Category
              </th>
              {!plannedSource && (
                <th className="text-right" scope="col">
                  PPM budget
                </th>
              )}
              <th className="text-right" scope="col">
                {plannedSource ? 'Proposed budget' : 'Your budget'}
              </th>
              {!plannedSource && (
                <th className="text-right" scope="col">
                  Net adjustment
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {[...categories, total].map((row) => (
              <tr
                className={
                  row === total
                    ? 'border-b border-main-border bg-base-200 font-semibold last:border-b-0'
                    : 'border-b border-main-border last:border-b-0'
                }
                key={row.category}
                style={
                  row === total
                    ? undefined
                    : ({
                        '--category-border-color':
                          projectExpenditureCategoryColor(row.category),
                      } as CSSProperties)
                }
              >
                <th
                  className={`wrap-anywhere ${row === total ? 'font-semibold' : 'font-normal'}`}
                  scope="row"
                >
                  {row.category}
                </th>
                {!plannedSource && (
                  <td className="text-right whitespace-nowrap">
                    {row.original === null ? 'No budget' : money(row.original)}
                  </td>
                )}
                <td className="text-right font-semibold whitespace-nowrap">
                  {money(row.revised)}
                </td>
                {!plannedSource && (
                  <td className="text-right whitespace-nowrap">
                    {row.adjustment > 0 ? '+' : ''}
                    {money(row.adjustment)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {comparable && budgetChanged && (
        <div className="mt-2 text-right">
          <UseSourceButton
            label="Use PPM"
            target={{ fundingSourceId: source.id, kind: 'budget' }}
            what={`budget for ${source.name}`}
          />
        </div>
      )}
      <Assumptions added={plannedSource} label="Funding dates" rows={dates} />
      {comparable && datesChanged && (
        <div className="mt-2 text-right">
          <UseSourceButton
            label="Use PPM"
            target={{ fundingSourceId: source.id, kind: 'dates' }}
            what={`dates for ${source.name}`}
          />
        </div>
      )}
    </article>
  );
}

export function PlanChanges({
  draft,
  onDismissReview,
  onRefresh,
  onUseSource,
  refreshDisabledReason,
  review,
}: {
  draft: ProjectionDraft;
  onDismissReview: () => void;
  onRefresh?: () => void;
  onUseSource: (target: SourceValueTarget) => SourceOperationResult;
  refreshDisabledReason: string | null;
  /** Set after a refresh, until dismissed. */
  review: string[] | null;
}) {
  const headingId = useId();
  const reasonId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [restored, setRestored] = useState<{
    error: string | null;
    target: SourceValueTarget;
  } | null>(null);
  useEffect(() => {
    if (restored && !restored.error) {
      const entry = document.getElementById(entryId(restored.target));
      if (entry) {
        entry.focus();
      } else {
        headingRef.current?.focus({ preventScroll: true });
      }
    }
  }, [restored]);
  const useSource = useMemo(
    () => ({
      failure: restored?.error
        ? { error: restored.error, target: JSON.stringify(restored.target) }
        : null,
      restore: (target: SourceValueTarget) => {
        const result = onUseSource(target);
        setRestored({ error: result.ok ? null : result.error, target });
      },
    }),
    [onUseSource, restored]
  );
  const report = useMemo(() => buildPlanChanges(draft), [draft]);
  const planCaptureDate = changeDate(draft.seededAt);
  const count = report.staffing.length;
  const sources = report.fundingSourceCount;
  return (
    <UseSourceContext value={useSource}>
      <section aria-labelledby={headingId}>
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2
              className="flex items-center gap-2 text-xl font-semibold"
              id={headingId}
              ref={headingRef}
              tabIndex={-1}
            >
              <DocumentTextIcon
                aria-hidden="true"
                className="size-5 shrink-0"
              />
              Plan changes
            </h2>
            <p className="mt-1 text-sm text-base-content/80">
              See where this plan differs from its source data.
            </p>
          </div>
          <div className="text-sm text-base-content/70">
            <p>Source data as of {planCaptureDate}</p>
            <p className="mt-1">
              {count} {count === 1 ? 'appointment' : 'appointments'} and{' '}
              {sources} funding {sources === 1 ? 'source' : 'sources'} affected
            </p>
            {onRefresh && (
              <button
                aria-describedby={refreshDisabledReason ? reasonId : undefined}
                className="btn mt-3 gap-2 text-base text-base-content"
                disabled={Boolean(refreshDisabledReason)}
                onClick={onRefresh}
                type="button"
              >
                <ArrowPathIcon aria-hidden="true" className="size-5 shrink-0" />
                Refresh from source
              </button>
            )}
            {onRefresh && refreshDisabledReason && (
              <p className="mt-1" id={reasonId}>
                {refreshDisabledReason}
              </p>
            )}
          </div>
        </header>
        {review && (
          <div className="mb-6 grid gap-3">
            <div className="flex items-center justify-between gap-3">
              <p className="font-semibold" role="status">
                Plan refreshed
              </p>
              <button
                className="btn btn-sm"
                onClick={() => {
                  onDismissReview();
                  headingRef.current?.focus({ preventScroll: true });
                }}
                type="button"
              >
                Dismiss
              </button>
            </div>
            <RefreshReview items={review} />
          </div>
        )}
        {!count && !report.funding.length && (
          <div className="rounded-lg border border-main-border bg-base-200 px-6 py-10 text-center">
            <h3 className="font-semibold">This plan matches its source data</h3>
            <p className="mt-2 text-sm text-base-content/80">
              Staffing and funding that differ from the source will appear here.
            </p>
          </div>
        )}
        {count > 0 && (
          <section>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold">
              <UserGroupIcon aria-hidden="true" className="size-5" />
              Staffing
            </h3>
            <div className="divide-y divide-main-border">
              {report.staffing.map((change) => (
                <StaffingEntry
                  change={change}
                  content={draft.content}
                  key={change.appointment.id}
                  sourceNames={report.sourceNames}
                  sources={report.sources}
                />
              ))}
            </div>
          </section>
        )}
        {report.funding.length > 0 && (
          <section className={count ? 'mt-8' : undefined}>
            <h3 className="mb-4 flex items-center gap-2 text-lg font-semibold">
              <BanknotesIcon aria-hidden="true" className="size-5" />
              Funding
            </h3>
            <div className="divide-y divide-main-border">
              {report.funding.map((change) => (
                <FundingEntry
                  change={change}
                  key={change.source.id}
                  planCaptureDate={planCaptureDate}
                />
              ))}
            </div>
          </section>
        )}
      </section>
    </UseSourceContext>
  );
}
