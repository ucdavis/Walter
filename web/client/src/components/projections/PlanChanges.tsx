import {
  BanknotesIcon,
  DocumentTextIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import { useId, useMemo, type CSSProperties } from 'react';
import {
  ChartStringCopyButton,
  FinjectorLink,
} from '@/components/project/FinjectorLink.tsx';
import { projectExpenditureCategoryColor } from '@/components/project/projectChartColors.ts';
import { formatCurrency } from '@/lib/currency.ts';
import { getSourceFundingBasis } from '@/lib/projectionBudgets.ts';
import {
  buildPlanChanges,
  changeDate,
  changePercent,
  type AssumptionChange,
  type FundingChange,
  type StaffingChange,
} from '@/lib/projectionChanges.ts';
import type { AllocationChangePeriod } from '@/lib/projectionAllocations.ts';
import type {
  CapturedFundingSource,
  ProjectionDraft,
} from '@/queries/projections.ts';

function Assumptions({
  added,
  label,
  rows,
}: {
  added: boolean;
  label: string;
  rows: AssumptionChange[];
}) {
  if (!rows.length) {
    return null;
  }
  return (
    <div
      aria-label={`${label} comparison`}
      className="mt-3 overflow-x-auto rounded-lg border border-main-border"
      role="region"
      tabIndex={0}
    >
      <table aria-label={label} className="table w-full min-w-md tabular-nums">
        <thead className="bg-base-200 text-base-content/85">
          <tr>
            <th className="w-1/2" scope="col">
              {label}
            </th>
            {!added && (
              <th className="text-right" scope="col">
                Original
              </th>
            )}
            <th className="text-right" scope="col">
              Planned
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              className="border-b border-main-border last:border-b-0"
              key={row.label}
            >
              <th className="font-normal" scope="row">
                {row.label}
              </th>
              {!added && (
                <td className="text-right whitespace-nowrap">
                  {row.original ?? '—'}
                </td>
              )}
              <td className="text-right font-semibold whitespace-nowrap">
                {row.planned ?? '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function periodLabel({ endDate, startDate }: AllocationChangePeriod) {
  if (startDate && endDate) {
    return changeDate(startDate) + ' – ' + changeDate(endDate);
  }
  if (startDate) {
    return 'From ' + changeDate(startDate);
  }
  if (endDate) {
    return 'Through ' + changeDate(endDate);
  }
  return 'All appointment dates';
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
  sourceNames,
  sources,
}: {
  change: StaffingChange;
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
  return (
    <article className="min-w-0 py-5 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-semibold wrap-anywhere">
            {appointment.name || `Appointment ${appointment.id}`}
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
        {kind === 'excluded' && (
          <span className="badge badge-ghost badge-sm">
            Excluded from this plan
          </span>
        )}
      </div>
      <Assumptions
        added={kind === 'added'}
        label="Assumption"
        rows={assumptions}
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
                {periodLabel(period)}
              </p>
              <div
                aria-label={`Funding allocation ${periodLabel(period)}`}
                className="overflow-x-auto rounded-lg border border-main-border"
                role="region"
                tabIndex={0}
              >
                <table
                  aria-label={periodLabel(period)}
                  className="table w-full min-w-md tabular-nums"
                >
                  <thead className="bg-base-200 text-base-content/85">
                    <tr>
                      <th className="w-1/2" scope="col">
                        Funding source
                      </th>
                      {kind !== 'added' && (
                        <th className="text-right" scope="col">
                          Original
                        </th>
                      )}
                      <th className="text-right" scope="col">
                        Planned
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {period.shares.map((share) => (
                      <tr
                        className="border-b border-main-border last:border-b-0"
                        key={share.fundingSourceId ?? 'outside'}
                      >
                        <th className="font-normal wrap-anywhere" scope="row">
                          {share.fundingSourceId === null ? (
                            'Outside this plan'
                          ) : (
                            <span className="flex flex-wrap items-center gap-x-1">
                              {sourceNames.get(share.fundingSourceId)}
                              <ChartStringActions
                                source={sources.get(share.fundingSourceId)}
                              />
                            </span>
                          )}
                        </th>
                        {kind !== 'added' && (
                          <td className="text-right whitespace-nowrap">
                            {share.original === null
                              ? 'Unavailable'
                              : changePercent(share.original)}
                          </td>
                        )}
                        <td className="text-right font-semibold whitespace-nowrap">
                          {changePercent(share.planned)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </details>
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
  const { categories, dates, plannedSource, source, total } = change;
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
          <h4 className="font-semibold wrap-anywhere">{source.name}</h4>
          <p className="mt-0.5 text-sm wrap-anywhere text-base-content/70">
            {[
              source.projectNumber && 'Project ' + source.projectNumber,
              source.taskNumber && 'Task ' + source.taskNumber,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {plannedSource && (
          <span className="badge badge-soft badge-primary badge-sm">
            New planned funding source
          </span>
        )}
      </div>
      {!plannedSource && captureDate !== planCaptureDate && (
        <p className="mt-1 text-sm text-base-content/70">
          Source inputs captured {captureDate}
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
                  Original budget
                </th>
              )}
              <th className="text-right" scope="col">
                {plannedSource ? 'Proposed budget' : 'Revised budget'}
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
      <Assumptions added={plannedSource} label="Funding dates" rows={dates} />
    </article>
  );
}

export function PlanChanges({ draft }: { draft: ProjectionDraft }) {
  const headingId = useId();
  const report = useMemo(() => buildPlanChanges(draft), [draft]);
  const planCaptureDate = changeDate(draft.seededAt);
  const count = report.staffing.length;
  const sources = report.fundingSourceCount;
  return (
    <section aria-labelledby={headingId}>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            className="flex items-center gap-2 text-xl font-semibold"
            id={headingId}
          >
            <DocumentTextIcon aria-hidden="true" className="size-5 shrink-0" />
            Plan changes
          </h2>
          <p className="mt-1 text-sm text-base-content/80">
            Review staffing and funding edits against the captured inputs.
          </p>
        </div>
        <div className="text-sm text-base-content/70">
          <p>Plan inputs captured {planCaptureDate}</p>
          <p className="mt-1">
            {count} {count === 1 ? 'appointment' : 'appointments'} and {sources}{' '}
            funding {sources === 1 ? 'source' : 'sources'} affected
          </p>
        </div>
      </header>
      {!count && !report.funding.length && (
        <div className="rounded-lg border border-main-border bg-base-200 px-6 py-10 text-center">
          <h3 className="font-semibold">No changes from captured inputs</h3>
          <p className="mt-2 text-sm text-base-content/80">
            Staffing and funding match the captured inputs. Applied edits will
            appear here.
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
  );
}
