import {
  updateSourceBudget,
  type SourceBudgetChange,
} from '@/lib/projectionBudgets.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type {
  ProjectionDraft,
  ProjectionLookups,
} from '@/queries/projections.ts';

export interface MoveBudgetEdit {
  amount: number;
  from: string;
  fundingSourceId: number;
  to: string;
  type: 'moveBudget';
}
export interface AdjustBudgetEdit {
  amount: number;
  expenditureCategory: string;
  fundingSourceId: number;
  type: 'adjustBudget';
}
export type PlanEdit = MoveBudgetEdit | AdjustBudgetEdit;

/** IDs created by the edit at the same index; empty for edits that create nothing. */
export interface PlanEditOutcome {
  appointmentId?: number;
  expenseId?: number;
}
export interface PlanEditError {
  index: number;
  message: string;
}
export type PlanEditResult<T extends ProjectionDraft> =
  | { ok: true; outcomes: PlanEditOutcome[]; session: ProjectionSession<T> }
  | { errors: PlanEditError[]; ok: false };

type EditStep<T extends ProjectionDraft> =
  | { error: string; ok: false }
  | { ok: true; outcome: PlanEditOutcome; session: ProjectionSession<T> };

function changeBudget<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  fundingSourceId: number,
  change: SourceBudgetChange,
  lookups: ProjectionLookups
): EditStep<T> {
  const source = session.draft.content.fundingSources.find(
    ({ id }) => id === fundingSourceId
  );
  if (!source) {
    return {
      error: 'This funding source is no longer in the plan.',
      ok: false,
    };
  }
  const result = updateSourceBudget(
    source,
    change,
    lookups.expenditureCategories
  );
  if (!result.ok) {
    return result;
  }
  return {
    ok: true,
    outcome: {},
    session: {
      ...session,
      draft: {
        ...session.draft,
        content: {
          ...session.draft.content,
          fundingSources: session.draft.content.fundingSources.map(
            (candidate) =>
              candidate.id === fundingSourceId ? result.source : candidate
          ),
        },
      },
      revision: session.revision + 1,
    },
  };
}

function applyEdit<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edit: PlanEdit,
  lookups: ProjectionLookups
): EditStep<T> {
  switch (edit.type) {
    case 'moveBudget':
      return changeBudget(
        session,
        edit.fundingSourceId,
        { amount: edit.amount, from: edit.from, kind: 'move', to: edit.to },
        lookups
      );
    case 'adjustBudget':
      return changeBudget(
        session,
        edit.fundingSourceId,
        {
          amount: edit.amount,
          expenditureCategory: edit.expenditureCategory,
          kind: 'adjust',
        },
        lookups
      );
  }
}

/** All or nothing: if any edit is rejected, every rejection is reported and no session is returned. */
export function applyPlanEdits<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edits: PlanEdit[],
  lookups: ProjectionLookups
): PlanEditResult<T> {
  const errors: PlanEditError[] = [];
  const outcomes: PlanEditOutcome[] = [];
  let current = session;
  edits.forEach((edit, index) => {
    const step = applyEdit(current, edit, lookups);
    if (step.ok) {
      current = step.session;
      outcomes.push(step.outcome);
    } else {
      errors.push({ index, message: step.error });
    }
  });
  return errors.length
    ? { errors, ok: false }
    : { ok: true, outcomes, session: current };
}
