import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatCurrency } from '@/lib/currency.ts';
import { computePiProjection } from '@/lib/piProjection.ts';
import type {
  AddAppointmentEdit,
  PlanEdit,
  PlanEditOutcome,
} from '@/lib/planEdits.ts';
import {
  compareAllocationSchedules,
  type AllocationRange,
} from '@/lib/projectionAllocations.ts';
import {
  appointmentAssumptions,
  changeDate,
  changePercent,
} from '@/lib/projectionChanges.ts';
import { buildSourceFundingBalance } from '@/lib/projectionFundingBalances.ts';
import {
  fundingWarningLabel,
  getAppointmentFundingWarnings,
} from '@/lib/projectionFundingWarnings.ts';
import { buildProjectionOutlook } from '@/lib/projectionOutlook.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import type {
  ProjectionAppointment,
  ProjectionDraft,
  ProjectionExpense,
  ProjectionFundingAllocation,
  ProjectionFundingSource,
} from '@/queries/projections.ts';

export interface ReviewRow {
  after: string | null;
  before: string | null;
  label: string;
  note?: 'Walter default';
}
export interface EditReview {
  kind: 'added' | 'changed' | 'removed';
  rows: ReviewRow[];
  title: string;
}
export interface BeforeAfter<T> {
  after: T;
  before: T;
}
export interface CategoryEffect {
  endRemaining: BeforeAfter<number | null>;
  expenditureCategory: string;
  firstDeficitMonth: BeforeAfter<string | null>;
}
export interface SourceEffect {
  categories: CategoryEffect[];
  endBalance: BeforeAfter<number | null>;
  firstShortfallMonth: BeforeAfter<string | null>;
  fundingSourceId: number;
  label: string;
}
export interface WarningChange {
  change: 'added' | 'cleared';
  text: string;
}
export interface ProposalReview {
  edits: EditReview[];
  sources: SourceEffect[];
  warnings: WarningChange[];
}

// Assumption rows a new appointment can take from Walter's defaults, by edit field.
const DEFAULT_FIELDS: Record<
  string,
  'cbrRate' | 'colaMonth' | 'colaRate' | 'fte' | undefined
> = {
  'Annual adjustment month': 'colaMonth',
  'Annual salary adjustment': 'colaRate',
  'Appointment FTE': 'fte',
  'Composite benefit rate': 'cbrRate',
};

const findAppointment = (draft: ProjectionDraft, appointmentId: number) =>
  draft.content.appointments.find(({ id }) => id === appointmentId);

const findSource = (draft: ProjectionDraft, fundingSourceId: number) =>
  draft.content.fundingSources.find(({ id }) => id === fundingSourceId);

const findExpense = (
  draft: ProjectionDraft,
  fundingSourceId: number,
  expenseId: number
) =>
  findSource(draft, fundingSourceId)?.expenses.find(
    ({ id }) => id === expenseId
  );

const appointmentName = (appointment: ProjectionAppointment | undefined) =>
  appointment?.name || 'appointment';

function periodLabel({ endDate, startDate }: AllocationRange) {
  if (startDate && endDate) {
    return `${changeDate(startDate)} to ${changeDate(endDate)}`;
  }
  if (startDate) {
    return `from ${changeDate(startDate)}`;
  }
  return endDate ? `through ${changeDate(endDate)}` : 'all dates';
}

const monthName = (month: number) =>
  new Date(Date.UTC(2000, month - 1)).toLocaleString('en-US', {
    month: 'long',
    timeZone: 'UTC',
  });

const NO_END = 'No end date';

function assumptionRows(
  original: ProjectionAppointment | undefined,
  planned: ProjectionAppointment
): ReviewRow[] {
  const rows: ReviewRow[] = appointmentAssumptions(original, planned).map(
    ({ field, label, original: before, planned: after }) =>
      field === 'endDate' && original
        ? { after: after ?? NO_END, before: before ?? NO_END, label }
        : { after, before, label }
  );
  // Plan changes leaves these out because only Walter has them; a proposal must show every change.
  function add(
    label: string,
    key: 'colaMonth' | 'colaRate' | 'feeRemissionMonthly',
    format: (value: number) => string
  ) {
    const text = (value: number | null | undefined) =>
      value == null ? null : format(value);
    const before = text(original?.[key]);
    const after = text(planned[key]);
    if (before !== after) {
      rows.push({ after, before, label });
    }
  }
  add('Monthly fee remission', 'feeRemissionMonthly', (n) => formatCurrency(n));
  add('Annual salary adjustment', 'colaRate', changePercent);
  add('Annual adjustment month', 'colaMonth', monthName);
  return rows;
}

function newAppointmentRows(
  edit: AddAppointmentEdit,
  added: ProjectionAppointment
): ReviewRow[] {
  const title = { after: added.title, before: null, label: 'Job title' };
  const rows = assumptionRows(undefined, added);
  if (added.endDate === null) {
    // Second, below the start date every new appointment has.
    rows.splice(1, 0, {
      after: NO_END,
      before: null,
      label: 'Appointment end date',
    });
  }
  return [...(added.title ? [title] : []), ...rows]
    .filter(({ after }) => after !== '')
    .map((row) => {
      const field = DEFAULT_FIELDS[row.label];
      return field && edit[field] === null
        ? { ...row, note: 'Walter default' }
        : row;
    });
}

const expenseAmount = ({ amount, kind }: ProjectionExpense) =>
  `${formatCurrency(amount)} ${kind === 'OneTime' ? 'one time' : '/ month'}`;

const expenseMonth = (month: string | null) =>
  month === null ? null : fundingMonthLabel(month.slice(0, 7));

/** Open-ended expenses use the expense editor's words. */
function expenseEnd(
  { endMonth, kind }: ProjectionExpense,
  source: ProjectionFundingSource | undefined
) {
  if (kind === 'OneTime' || endMonth !== null) {
    return expenseMonth(endMonth);
  }
  return source?.endDate ? 'Through source end' : 'Through forecast end';
}

function expenseValues(
  expense: ProjectionExpense,
  source: ProjectionFundingSource | undefined
): [string, string | null][] {
  return [
    ['Description', expense.description],
    ['Category', expense.expenditureCategory],
    ['Amount', expenseAmount(expense)],
    ['Starts', expenseMonth(expense.startMonth)],
    ['Ends', expenseEnd(expense, source)],
  ];
}

function availableBudget(
  draft: ProjectionDraft,
  fundingSourceId: number,
  category: string
) {
  const source = findSource(draft, fundingSourceId);
  const row =
    source &&
    buildSourceFundingBalance(source, []).categories.find(
      ({ expenditureCategory }) => expenditureCategory === category
    );
  return row ? formatCurrency(row.revisedAvailable) : null;
}

function reviewEdit(
  before: ProjectionDraft,
  after: ProjectionDraft,
  edit: PlanEdit,
  outcome: PlanEditOutcome
): EditReview {
  const sources = new Map(
    [...before.content.fundingSources, ...after.content.fundingSources].map(
      (source) => [source.id, source]
    )
  );
  const sourceName = (id: number | null) => {
    const source = id === null ? undefined : sources.get(id);
    return source ? sourceLabel(source) : 'Outside this plan';
  };
  const budgetRow = (fundingSourceId: number, category: string) => ({
    after: availableBudget(after, fundingSourceId, category),
    before: availableBudget(before, fundingSourceId, category),
    label: `${category} available`,
  });
  const fundingRows = (
    original: ProjectionFundingAllocation[] | null,
    planned: ProjectionFundingAllocation[]
  ) =>
    compareAllocationSchedules(original, planned).flatMap((period) =>
      period.shares.map((share) => ({
        after: changePercent(share.planned),
        before: share.original === null ? null : changePercent(share.original),
        label: `Funding: ${sourceName(share.fundingSourceId)}, ${periodLabel(period)}`,
      }))
    );

  switch (edit.type) {
    case 'moveBudget':
      return {
        kind: 'changed',
        rows: [
          budgetRow(edit.fundingSourceId, edit.from),
          budgetRow(edit.fundingSourceId, edit.to),
        ],
        title: `Move budget on ${sourceName(edit.fundingSourceId)}`,
      };
    case 'adjustBudget':
      return {
        kind: 'changed',
        rows: [budgetRow(edit.fundingSourceId, edit.expenditureCategory)],
        title: `${edit.amount < 0 ? 'Remove' : 'Add'} budget on ${sourceName(edit.fundingSourceId)}`,
      };
    case 'addAppointment': {
      const added =
        outcome.appointmentId === undefined
          ? undefined
          : findAppointment(after, outcome.appointmentId);
      return {
        kind: 'added',
        rows: added
          ? [
              ...newAppointmentRows(edit, added),
              ...fundingRows(null, added.allocations),
            ]
          : [],
        title: `New appointment: ${added?.name ?? edit.name}`,
      };
    }
    case 'changeAppointment': {
      const from = findAppointment(before, edit.appointmentId);
      const to = findAppointment(after, edit.appointmentId);
      return {
        kind: 'changed',
        rows: from && to ? assumptionRows(from, to) : [],
        title: `Change ${appointmentName(from ?? to)}`,
      };
    }
    case 'removeAppointment':
      return {
        kind: 'removed',
        rows: [],
        title: `Remove ${appointmentName(findAppointment(before, edit.appointmentId))}`,
      };
    case 'replaceFunding': {
      const from = findAppointment(before, edit.appointmentId);
      const to = findAppointment(after, edit.appointmentId);
      return {
        kind: 'changed',
        rows: from && to ? fundingRows(from.allocations, to.allocations) : [],
        title: `Change funding for ${appointmentName(from ?? to)}`,
      };
    }
    case 'addExpense': {
      const added =
        outcome.expenseId === undefined
          ? undefined
          : findExpense(after, edit.fundingSourceId, outcome.expenseId);
      return {
        kind: 'added',
        rows: added
          ? expenseValues(added, sources.get(edit.fundingSourceId))
              .slice(1)
              .filter(([, value]) => value !== null)
              .map(([label, value]) => ({ after: value, before: null, label }))
          : [],
        title: `New expense on ${sourceName(edit.fundingSourceId)}: ${added?.description ?? edit.description}`,
      };
    }
    case 'changeExpense': {
      const from = findExpense(before, edit.fundingSourceId, edit.expenseId);
      const to = findExpense(after, edit.fundingSourceId, edit.expenseId);
      const source = sources.get(edit.fundingSourceId);
      const was = from ? expenseValues(from, source) : [];
      return {
        kind: 'changed',
        rows:
          from && to
            ? expenseValues(to, source).map(([label, value], index) => ({
                after: value,
                before: was[index][1],
                label,
              }))
            : [],
        title: `Change expense on ${sourceName(edit.fundingSourceId)}: ${(from ?? to)?.description ?? 'expense'}`,
      };
    }
    case 'removeExpense':
      return {
        kind: 'removed',
        rows: [],
        title: `Remove expense on ${sourceName(edit.fundingSourceId)}: ${findExpense(before, edit.fundingSourceId, edit.expenseId)?.description ?? 'expense'}`,
      };
  }
}

function forecast(draft: ProjectionDraft) {
  const results = computePiProjection(draft);
  return { draft, outlook: buildProjectionOutlook(draft, results), results };
}
type Forecast = ReturnType<typeof forecast>;

// Whole cents, so floating-point noise never reads as a change.
const sameAmount = ({ after, before }: BeforeAfter<number | null>) =>
  (after === null ? null : Math.round(after * 100)) ===
  (before === null ? null : Math.round(before * 100));

function categoryEffects(
  from: ProjectionFundingSource,
  to: ProjectionFundingSource,
  before: Forecast,
  after: Forecast
): CategoryEffect[] {
  const prior = new Map(
    buildSourceFundingBalance(from, before.results.rows).categories.map(
      (category) => [category.expenditureCategory, category]
    )
  );
  return buildSourceFundingBalance(to, after.results.rows).categories.flatMap(
    (category) => {
      const was = prior.get(category.expenditureCategory);
      const effect: CategoryEffect = {
        endRemaining: {
          after: category.endRemaining,
          before: was?.endRemaining ?? null,
        },
        expenditureCategory: category.expenditureCategory,
        firstDeficitMonth: {
          after: category.firstDeficitMonth,
          before: was?.firstDeficitMonth ?? null,
        },
      };
      return category.isBalanceAdjustment ||
        (sameAmount(effect.endRemaining) &&
          effect.firstDeficitMonth.after === effect.firstDeficitMonth.before)
        ? []
        : [effect];
    }
  );
}

function sourceEffects(before: Forecast, after: Forecast): SourceEffect[] {
  return after.outlook.sources.flatMap((to) => {
    const from = before.outlook.sources.find(
      ({ source }) => source.id === to.source.id
    );
    if (!from) {
      return [];
    }
    const effect: SourceEffect = {
      categories:
        to.fundingBasis === 'categories'
          ? categoryEffects(from.source, to.source, before, after)
          : [],
      endBalance: { after: to.endBalance, before: from.endBalance },
      firstShortfallMonth: {
        after: to.firstShortfallMonth,
        before: from.firstShortfallMonth,
      },
      fundingSourceId: to.source.id,
      label: to.label,
    };
    return effect.categories.length ||
      !sameAmount(effect.endBalance) ||
      from.firstShortfallMonth !== to.firstShortfallMonth
      ? [effect]
      : [];
  });
}

function warningTexts({ draft, outlook, results }: Forecast) {
  const texts: string[] = [];
  for (const appointment of draft.content.appointments) {
    const { gaps, overlaps } = getAppointmentFundingWarnings(
      results.appointmentFunding.filter(
        ({ appointmentId }) => appointmentId === appointment.id
      )
    );
    for (const range of [...gaps, ...overlaps]) {
      texts.push(
        `${appointment.name || `Appointment ${appointment.id}`}: ${fundingWarningLabel(range)}`
      );
    }
  }
  for (const source of outlook.sources) {
    for (const shortfall of source.categoryShortfalls) {
      texts.push(
        `${source.label}: ${shortfall.expenditureCategory} runs short from ${fundingMonthLabel(shortfall.firstMonth)}`
      );
    }
  }
  return texts;
}

/**
 * Every amount here comes from the drafts or the projection engine; nothing is estimated.
 * `drafts[i]` is the draft after `edits[i]`, so each edit is shown against the one before it.
 */
export function buildProposalReview(
  before: ProjectionDraft,
  drafts: ProjectionDraft[],
  edits: PlanEdit[],
  outcomes: PlanEditOutcome[]
): ProposalReview {
  const was = forecast(before);
  const now = forecast(drafts.at(-1) ?? before);
  const wasWarned = warningTexts(was);
  const nowWarned = warningTexts(now);
  return {
    edits: edits
      .map((edit, index) => {
        const review = reviewEdit(
          drafts[index - 1] ?? before,
          drafts[index] ?? before,
          edit,
          outcomes[index] ?? {}
        );
        return review.kind === 'changed'
          ? {
              ...review,
              rows: review.rows.filter((row) => row.after !== row.before),
            }
          : review;
      })
      .filter(({ kind, rows }) => kind !== 'changed' || rows.length > 0),
    sources: sourceEffects(was, now),
    warnings: [
      ...nowWarned
        .filter((text) => !wasWarned.includes(text))
        .map((text) => ({ change: 'added' as const, text })),
      ...wasWarned
        .filter((text) => !nowWarned.includes(text))
        .map((text) => ({ change: 'cleared' as const, text })),
    ],
  };
}
