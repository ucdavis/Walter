import { getProjectionForecastWindow } from '@/lib/piProjection.ts';
import {
  getSourceFundingBasis,
  type SourceFundingBasis,
} from '@/lib/projectionBudgets.ts';
import { buildProposalReview } from '@/lib/projectionEditReview.ts';
import {
  applyProjectionEdits,
  type ProjectionEdit,
} from '@/lib/projectionEdits.ts';
import { buildSourceFundingBalance } from '@/lib/projectionFundingBalances.ts';
import { sourceLabel } from '@/lib/projectionSources.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type {
  ProjectionAppointment,
  ProjectionDraft,
  ProjectionExpense,
  ProjectionFundingAllocation,
  ProjectionFundingSource,
  ProjectionLookups,
} from '@/queries/projections.ts';

/** What the model reads. Mirrors read_projection in the server's projection-assistant-tools.json. */
export interface ProjectionView {
  appointments: (Pick<
    ProjectionAppointment,
    | 'cbrRate'
    | 'colaMonth'
    | 'colaRate'
    | 'endDate'
    | 'feeRemissionMonthly'
    | 'fte'
    | 'id'
    | 'jobCode'
    | 'monthlySalary'
    | 'name'
    | 'startDate'
    | 'title'
  > & { funding: ProjectionFundingAllocation[] })[];
  /** YYYY-MM */
  endMonth: string;
  expenditureCategories: string[];
  fundingSources: (Pick<
    ProjectionFundingSource,
    'endDate' | 'id' | 'projectNumber' | 'startDate' | 'taskNumber'
  > & {
    available: number;
    /** Empty unless the source is budgeted by category. */
    categories: { available: number; budget: number; name: string }[];
    expenses: ProjectionExpense[];
    fundingBasis: SourceFundingBasis;
    kind: ProjectionFundingSource['sourceKind'];
    label: string;
  })[];
  /** YYYY-MM */
  startMonth: string;
  /** YYYY-MM-DD */
  today: string;
}

/** Fields are listed one by one so employee IDs and position numbers never reach the model. */
export function buildProjectionView(
  draft: ProjectionDraft,
  lookups: ProjectionLookups,
  today: string
): ProjectionView {
  return {
    ...getProjectionForecastWindow(draft),
    appointments: draft.content.appointments.map((appointment) => ({
      cbrRate: appointment.cbrRate,
      colaMonth: appointment.colaMonth,
      colaRate: appointment.colaRate,
      endDate: appointment.endDate,
      feeRemissionMonthly: appointment.feeRemissionMonthly,
      fte: appointment.fte,
      funding: appointment.allocations.map(
        ({ endDate, fundingSourceId, percent, startDate }) => ({
          endDate,
          fundingSourceId,
          percent,
          startDate,
        })
      ),
      id: appointment.id,
      jobCode: appointment.jobCode,
      monthlySalary: appointment.monthlySalary,
      name: appointment.name,
      startDate: appointment.startDate,
      title: appointment.title,
    })),
    expenditureCategories: lookups.expenditureCategories,
    fundingSources: draft.content.fundingSources.map((source) => {
      const { categories } = buildSourceFundingBalance(source, []);
      const fundingBasis = getSourceFundingBasis(source);
      return {
        available: categories.reduce(
          (total, { revisedAvailable }) => total + revisedAvailable,
          0
        ),
        categories:
          fundingBasis === 'categories'
            ? categories
                .filter(({ isBalanceAdjustment }) => !isBalanceAdjustment)
                .map((category) => ({
                  available: category.revisedAvailable,
                  budget:
                    category.revisedAvailable +
                    category.expenses +
                    category.commitments,
                  name: category.expenditureCategory,
                }))
            : [],
        endDate: source.endDate,
        expenses: source.expenses.map((expense) => ({
          amount: expense.amount,
          description: expense.description,
          endMonth: expense.endMonth,
          expenditureCategory: expense.expenditureCategory,
          id: expense.id,
          kind: expense.kind,
          startMonth: expense.startMonth,
        })),
        fundingBasis,
        id: source.id,
        kind: source.sourceKind,
        label: sourceLabel(source),
        projectNumber: source.projectNumber,
        startDate: source.startDate,
        taskNumber: source.taskNumber,
      };
    }),
    today,
  };
}

/** What the model is told about its proposal. It carries no amounts, so there is none to repeat. */
export interface ProposeChangesResult {
  changesNothing: boolean;
  readyForReview: boolean;
  results: {
    index: number;
    message: string | null;
    status: 'accepted' | 'rejected';
  }[];
}

/**
 * Tries the edits without applying them. `edits` is null unless all were accepted and at least one
 * changes the plan. caes-ai has already checked `args` against the manifest.
 */
export function runProposeChanges(
  session: ProjectionSession,
  args: unknown,
  lookups: ProjectionLookups
): { edits: ProjectionEdit[] | null; result: ProposeChangesResult } {
  const { edits } = args as { edits: ProjectionEdit[] };
  const trial = applyProjectionEdits(session, edits, lookups);
  const changesNothing =
    trial.ok &&
    buildProposalReview(session.draft, trial.drafts, edits, trial.outcomes)
      .edits.length === 0;
  const readyForReview = trial.ok && !changesNothing;
  return {
    edits: readyForReview ? edits : null,
    result: {
      changesNothing,
      readyForReview,
      results: edits.map((_, index) => {
        const message = trial.ok
          ? null
          : (trial.errors.find((error) => error.index === index)?.message ??
            null);
        return { index, message, status: message ? 'rejected' : 'accepted' };
      }),
    },
  };
}
