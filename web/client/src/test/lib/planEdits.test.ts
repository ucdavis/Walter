import { describe, expect, it } from 'vitest';
import { applyPlanEdits, type PlanEdit } from '@/lib/planEdits.ts';
import { FRINGE_CATEGORY, SALARY_CATEGORY } from '@/lib/piProjection.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  createAppointmentLookupsExample,
  createSalaryExample,
} from '@/test/fixtures/projections.ts';

const lookups = createAppointmentLookupsExample();
// Source 1 becomes category based with 20,000 salary and 15,000 fringe available.
function sponsored() {
  const plan = createSalaryExample();
  plan.content.fundingSources[0].projectType = 'Sponsored';
  plan.content.fundingSources[0].budgets.push({
    budget: 15_000,
    committed: 0,
    expenditureCategory: FRINGE_CATEGORY,
    spentToDate: 0,
  });
  return createProjectionSession(plan);
}
const move: PlanEdit = {
  amount: 10_000,
  from: FRINGE_CATEGORY,
  fundingSourceId: 1,
  to: SALARY_CATEGORY,
  type: 'moveBudget',
};
const adjustments = (result: ReturnType<typeof applyPlanEdits>) =>
  result.ok && result.session.draft.content.fundingSources[0].categoryAdjustments;

describe('applyPlanEdits budgets', () => {
  it('moves 10000 from fringe to salary', () => {
    expect(adjustments(applyPlanEdits(sponsored(), [move], lookups))).toEqual([
      { amount: 10_000, expenditureCategory: SALARY_CATEGORY },
      { amount: -10_000, expenditureCategory: FRINGE_CATEGORY },
    ]);
  });

  it('adds or removes budget in one category', () => {
    const edit: PlanEdit = {
      amount: -500,
      expenditureCategory: SALARY_CATEGORY,
      fundingSourceId: 1,
      type: 'adjustBudget',
    };
    expect(adjustments(applyPlanEdits(sponsored(), [edit], lookups))).toEqual([
      { amount: -500, expenditureCategory: SALARY_CATEGORY },
    ]);
  });

  it('applies two edits on one source in order', () => {
    const result = applyPlanEdits(
      sponsored(),
      [move, { ...move, amount: 2500 }],
      lookups
    );
    expect(adjustments(result)).toEqual([
      { amount: 12_500, expenditureCategory: SALARY_CATEGORY },
      { amount: -12_500, expenditureCategory: FRINGE_CATEGORY },
    ]);
  });

  it('rejects a move on a general-pool source', () => {
    const session = sponsored();
    session.draft.content.fundingSources[0].projectType = 'Internal';
    expect(applyPlanEdits(session, [move], lookups)).toEqual({
      errors: [
        {
          index: 0,
          message: 'Category budget changes require category-based funding.',
        },
      ],
      ok: false,
    });
  });

  it('rejects a loosely named category', () => {
    expect(
      applyPlanEdits(sponsored(), [{ ...move, from: 'Fringe' }], lookups)
    ).toEqual({
      errors: [{ index: 0, message: 'Choose a known financial category.' }],
      ok: false,
    });
  });

  it('applies nothing when any edit is rejected', () => {
    const session = sponsored();
    const before = JSON.stringify(session);
    expect(
      applyPlanEdits(session, [move, { ...move, fundingSourceId: 99 }], lookups)
    ).toEqual({
      errors: [
        { index: 1, message: 'This funding source is no longer in the plan.' },
      ],
      ok: false,
    });
    expect(JSON.stringify(session)).toBe(before);
  });

  it('returns the same session for an empty list', () => {
    const session = sponsored();
    expect(applyPlanEdits(session, [], lookups)).toEqual({
      ok: true,
      outcomes: [],
      session,
    });
  });
});
