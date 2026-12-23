import {
  compareAllocationSchedules,
  type AllocationChangePeriod,
} from '@/lib/projectionAllocations.ts';
import { sumCategoryBudgets } from '@/lib/projectionBudgets.ts';
import { buildSourceFundingBalance } from '@/lib/projectionFundingBalances.ts';
import {
  sourceCapturedBalance,
  sourceKey,
  sourcePlanningBalance,
} from '@/lib/projectionSources.ts';
import { formatCurrency } from '@/lib/currency.ts';
import {
  orderedTimestamp,
  type CapturedAppointment,
  type ProjectionDraft,
  type ProjectionFundingAllocation,
  type ProjectionFundingSource,
} from '@/queries/projections.ts';

export const changePercent = (n: number) =>
  n.toLocaleString('en-US', { maximumFractionDigits: 12, style: 'percent' });
const calendar = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
  year: 'numeric',
});
export const changeDate = (date: string) => calendar.format(new Date(date));
const monthName = (month: number) =>
  new Date(Date.UTC(2000, month - 1)).toLocaleDateString('en-US', {
    month: 'long',
    timeZone: 'UTC',
  });

export function allocationPeriodLabel({
  endDate,
  startDate,
}: AllocationChangePeriod) {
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

export interface AssumptionChange {
  /** Set for appointment values, which can be put back to the source one at a time. */
  field?: keyof CapturedAppointment;
  label: string;
  original: string | null;
  planned: string | null;
}

/** Planning values UCPath does not supply; imported people start with Walter's defaults. */
export const WALTER_DEFAULT_FIELDS: ReadonlySet<keyof CapturedAppointment> =
  new Set(['colaMonth', 'colaRate', 'feeRemissionMonthly'] as const);

export function appointmentAssumptions(
  original: CapturedAppointment | undefined,
  planned: CapturedAppointment
) {
  const rows: AssumptionChange[] = [];
  function add<K extends keyof CapturedAppointment>(
    key: K,
    label: string,
    format: (value: NonNullable<CapturedAppointment[K]>) => string
  ) {
    const from = original?.[key];
    const to = planned[key];
    const originalValue = from == null ? null : format(from);
    const plannedValue = to == null ? null : format(to);
    if (originalValue !== plannedValue) {
      rows.push({
        field: key,
        label,
        original: originalValue,
        planned: plannedValue,
      });
    }
  }
  add('startDate', 'Appointment start date', changeDate);
  add('endDate', 'Appointment end date', changeDate);
  add(
    'monthlySalary',
    'Full-time base salary assumption',
    (n) => formatCurrency(n * 12) + ' / year'
  );
  add('fte', 'Appointment FTE', changePercent);
  add('cbrRate', 'Composite benefit rate', changePercent);
  add('vacationAccrualRate', 'Vacation accrual rate', changePercent);
  add('feeRemissionMonthly', 'Monthly fee remission', (n) => formatCurrency(n));
  add('colaRate', 'Annual salary adjustment', changePercent);
  add('colaMonth', 'Annual adjustment month', monthName);
  add('rateSet', 'Benefit rate set', (value) => value);
  return rows;
}

/** Missing: imported earlier, but not in the latest source data. */
type ChangeKind = 'added' | 'changed' | 'excluded' | 'missing';

export interface StaffingChange {
  allocationCaptureUnavailable: boolean;
  allocations: ReturnType<typeof compareAllocationSchedules>;
  appointment: CapturedAppointment;
  assumptions: AssumptionChange[];
  kind: ChangeKind;
}

export interface BudgetChange {
  adjustment: number;
  category: string;
  original: number | null;
  revised: number;
}

export interface FundingChange {
  capturedAt: string;
  categories: BudgetChange[];
  dates: AssumptionChange[];
  /** Imported earlier, but not in the latest source data. */
  missing: boolean;
  plannedSource: boolean;
  source: ProjectionFundingSource;
  total: BudgetChange;
}

function compareFunding(
  source: ProjectionFundingSource,
  seededAt: string
): FundingChange | null {
  const plannedSource = source.sourceKind === 'Planned';
  const missing =
    !plannedSource &&
    orderedTimestamp(source.capturedAt) < orderedTimestamp(seededAt);
  function dateRow(
    label: string,
    captured: string | null,
    planned: string | null
  ) {
    return {
      label,
      original: plannedSource || !captured ? null : changeDate(captured),
      planned: planned ? changeDate(planned) : null,
    };
  }

  const categories: BudgetChange[] = [];
  const { basis, categories: balances } = buildSourceFundingBalance(source, []);
  // Balances are available amounts; adding spent and committed back gives the total budget.
  const used = (category?: string) =>
    source.budgets
      .filter((row) => !category || row.expenditureCategory === category)
      .reduce(
        (sum, { committed, spentToDate }) =>
          sum + Math.round(spentToDate * 100) + Math.round(committed * 100),
        0
      ) / 100;
  let original = 0;
  for (const row of balances) {
    original += row.capturedAvailable;
    // The general-pool adjustment belongs to the source total, not to a financial category.
    if (row.isBalanceAdjustment) {
      continue;
    }
    const established = !row.budgetRecorded && row.hasBudget;
    if (row.adjustment || established || (plannedSource && row.hasBudget)) {
      categories.push({
        adjustment: row.adjustment,
        category: row.expenditureCategory,
        original: row.budgetRecorded
          ? row.capturedAvailable + used(row.expenditureCategory)
          : null,
        revised: row.revisedAvailable + used(row.expenditureCategory),
      });
    }
  }
  let hasBalanceAdjustment = source.balanceAdjustment !== 0;
  let adjustment =
    sumCategoryBudgets(source.categoryAdjustments) + source.balanceAdjustment;
  let revised = original + adjustment;
  if (!plannedSource && basis === 'general') {
    const capturedCents = source.budgets.reduce(
      (total, { budget, committed, spentToDate }) =>
        total +
        Math.round(budget * 100) -
        Math.round(spentToDate * 100) -
        Math.round(committed * 100),
      0
    );
    original = capturedCents / 100;
    hasBalanceAdjustment &&=
      source.balanceAdjustment !== original - sourceCapturedBalance(source);
    revised = hasBalanceAdjustment ? sourcePlanningBalance(source) : original;
    adjustment = revised - original;
  }
  if (
    !plannedSource &&
    !missing &&
    !categories.length &&
    !hasBalanceAdjustment &&
    source.capturedStartDate === source.startDate &&
    source.capturedEndDate === source.endDate
  ) {
    return null;
  }
  return {
    capturedAt: source.capturedAt,
    categories,
    dates: [
      dateRow('Funding start date', source.capturedStartDate, source.startDate),
      dateRow('Funding end date', source.capturedEndDate, source.endDate),
    ],
    missing,
    plannedSource,
    source,
    total: {
      adjustment,
      category: 'Source total',
      original: original + used(),
      revised: revised + used(),
    },
  };
}

/** Maps captured and current source IDs to one ID per project, preferring the plan's. */
export function currentSourceIds({
  comparison,
  fundingSources,
}: ProjectionDraft['content']) {
  const allSources = [...comparison.fundingSources, ...fundingSources];
  const byKey = new Map(
    allSources.map((source) => [sourceKey(source), source.id])
  );
  return new Map(
    allSources.map((source) => [source.id, byKey.get(sourceKey(source))!])
  );
}

/** Derive the final report only from the original capture and applied workspace content. */
export function buildPlanChanges(plan: ProjectionDraft) {
  const { appointments, comparison, fundingSources } = plan.content;
  const allSources = [...comparison.fundingSources, ...fundingSources];
  const sourcesByKey = new Map(
    allSources.map((source) => [sourceKey(source), source])
  );
  const sourceIds = currentSourceIds(plan.content);
  function canonicalAllocations(
    allocations: ProjectionFundingAllocation[] | null
  ) {
    return allocations === null
      ? null
      : allocations.map((allocation) => ({
          ...allocation,
          fundingSourceId:
            allocation.fundingSourceId === null
              ? null
              : sourceIds.get(allocation.fundingSourceId)!,
        }));
  }
  const originals = new Map(comparison.appointments.map((a) => [a.id, a]));
  const staffing: StaffingChange[] = [];
  for (const appointment of appointments) {
    const original = originals.get(appointment.id);
    originals.delete(appointment.id);
    if (!original && appointment.isSeeded) {
      staffing.push({
        allocationCaptureUnavailable: false,
        allocations: [],
        appointment,
        assumptions: [],
        kind: 'missing',
      });
      continue;
    }
    const assumptions = appointmentAssumptions(original, appointment);
    const originalAllocations = original ? original.allocations : [];
    const allocations = compareAllocationSchedules(
      canonicalAllocations(originalAllocations),
      appointment.allocations
    );
    if (!original || assumptions.length || allocations.length) {
      staffing.push({
        allocationCaptureUnavailable: originalAllocations === null,
        allocations,
        appointment: original ?? appointment,
        assumptions,
        kind: original ? 'changed' : 'added',
      });
    }
  }
  for (const appointment of originals.values()) {
    staffing.push({
      allocationCaptureUnavailable: appointment.allocations === null,
      allocations: compareAllocationSchedules(
        canonicalAllocations(appointment.allocations),
        []
      ),
      appointment,
      assumptions: [],
      kind: 'excluded',
    });
  }

  const funding: FundingChange[] = [];
  for (const source of fundingSources) {
    const change = compareFunding(source, plan.seededAt);
    if (change) {
      funding.push(change);
    }
  }
  const sourceNames = new Map(
    [...sourcesByKey.values()].map((s) => [
      s.id,
      [s.name, s.projectNumber, s.taskNumber && 'Task ' + s.taskNumber]
        .filter(Boolean)
        .join(' · '),
    ])
  );
  const affectedSources = new Set(funding.map((c) => c.source.id));
  for (const change of staffing) {
    for (const period of change.allocations) {
      for (const share of period.shares) {
        if (share.fundingSourceId !== null) {
          affectedSources.add(share.fundingSourceId);
        }
      }
    }
  }
  return {
    funding,
    fundingSourceCount: affectedSources.size,
    sourceNames,
    staffing,
  };
}

/** Imported people whose funding split can be compared with the source and differs from it. */
export function buildFundingDifferences(plan: ProjectionDraft) {
  const { sourceNames, staffing } = buildPlanChanges(plan);
  return {
    people: staffing.filter(
      ({ allocationCaptureUnavailable, allocations, kind }) =>
        kind === 'changed' &&
        !allocationCaptureUnavailable &&
        allocations.length > 0
    ),
    sourceNames,
  };
}
