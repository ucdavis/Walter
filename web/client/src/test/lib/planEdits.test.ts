import { describe, expect, it } from 'vitest';
import { applyPlanEdits, type PlanEdit } from '@/lib/planEdits.ts';
import {
  EQUIPMENT_CATEGORY,
  FRINGE_CATEGORY,
  SALARY_CATEGORY,
} from '@/lib/piProjection.ts';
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
  result.ok &&
  result.session.draft.content.fundingSources[0].categoryAdjustments;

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
      drafts: [],
      ok: true,
      outcomes: [],
      session,
    });
  });

  it('returns the draft after each edit', () => {
    const result = applyPlanEdits(
      sponsored(),
      [move, { ...move, amount: 2500 }],
      lookups
    );
    if (!result.ok) {
      throw new Error('moves failed');
    }
    expect(result.drafts).toHaveLength(2);
    expect(
      result.drafts[0].content.fundingSources[0].categoryAdjustments
    ).toEqual([
      { amount: 10_000, expenditureCategory: SALARY_CATEGORY },
      { amount: -10_000, expenditureCategory: FRINGE_CATEGORY },
    ]);
    expect(result.drafts[1]).toBe(result.session.draft);
  });
});

const plain = () => createProjectionSession(createSalaryExample());
const postdoc: PlanEdit = {
  cbrRate: null,
  colaMonth: null,
  colaRate: null,
  endDate: null,
  feeRemissionMonthly: 1900,
  fte: null,
  funding: [{ fundingSourceId: 1, percent: 1 }],
  name: 'Postdoc',
  salary: { amount: 8000, period: 'Monthly' },
  startDate: '2026-03-01',
  title: null,
  type: 'addAppointment',
};
const keep = {
  cbrRate: null,
  clearEndDate: false,
  colaMonth: null,
  colaRate: null,
  endDate: null,
  feeRemissionMonthly: null,
  fte: null,
  salary: null,
  startDate: null,
} as const;
const sequencer: PlanEdit = {
  amount: 40_000,
  description: 'Sequencer',
  endMonth: null,
  expenditureCategory: EQUIPMENT_CATEGORY,
  fundingSourceId: 1,
  kind: 'OneTime',
  startMonth: '2026-04-01',
  type: 'addExpense',
};

describe('applyPlanEdits appointments', () => {
  it('adds a postdoc at 8000 a month with Walter defaults and funding', () => {
    const result = applyPlanEdits(plain(), [postdoc], lookups);
    expect(result.ok && result.outcomes).toEqual([{ appointmentId: 102 }]);
    expect(
      result.ok && result.session.draft.content.appointments[1]
    ).toMatchObject({
      allocations: [
        {
          endDate: null,
          fundingSourceId: 1,
          percent: 1,
          startDate: '2026-03-01',
        },
      ],
      cbrRate: 0.2,
      colaMonth: 7,
      colaRate: 0.03,
      endDate: null,
      feeRemissionMonthly: 1900,
      fte: 1,
      id: 102,
      isSeeded: false,
      jobCode: null,
      monthlySalary: 8000,
      name: 'Postdoc',
      rateSet: '',
      startDate: '2026-03-01',
    });
  });

  it('converts yearly pay itself, at full precision', () => {
    const salary = { amount: 95_000, period: 'Annual' } as const;
    const result = applyPlanEdits(
      plain(),
      [
        { ...postdoc, salary },
        { ...keep, appointmentId: 101, salary, type: 'changeAppointment' },
      ],
      lookups
    );
    expect(
      result.ok &&
        result.session.draft.content.appointments.map(
          ({ monthlySalary }) => monthlySalary
        )
    ).toEqual([95_000 / 12, 95_000 / 12]);
  });

  it('changes only the fields an edit sets', () => {
    const result = applyPlanEdits(
      plain(),
      [
        {
          ...keep,
          appointmentId: 101,
          endDate: '2026-04-30',
          type: 'changeAppointment',
        },
      ],
      lookups
    );
    expect(
      result.ok && result.session.draft.content.appointments[0]
    ).toMatchObject({
      endDate: '2026-04-30',
      fte: 0.5,
      monthlySalary: 10_000,
    });
  });

  it('clears an end date', () => {
    const result = applyPlanEdits(
      plain(),
      [
        {
          ...keep,
          appointmentId: 101,
          clearEndDate: true,
          type: 'changeAppointment',
        },
      ],
      lookups
    );
    expect(
      result.ok && result.session.draft.content.appointments[0].endDate
    ).toBeNull();
  });

  it('leaves the draft alone when a change sets nothing', () => {
    const session = plain();
    const result = applyPlanEdits(
      session,
      [{ ...keep, appointmentId: 101, type: 'changeAppointment' }],
      lookups
    );
    expect(result.ok && result.session.draft).toBe(session.draft);
  });

  it('removes an appointment and rejects an unknown one', () => {
    const removed = applyPlanEdits(
      plain(),
      [{ appointmentId: 101, type: 'removeAppointment' }],
      lookups
    );
    expect(removed.ok && removed.session.draft.content.appointments).toEqual(
      []
    );
    expect(
      applyPlanEdits(
        plain(),
        [{ appointmentId: 999, type: 'removeAppointment' }],
        lookups
      )
    ).toEqual({
      errors: [
        { index: 0, message: 'This appointment is no longer in the plan.' },
      ],
      ok: false,
    });
  });

  it('replaces funding from a date and keeps earlier funding', () => {
    const result = applyPlanEdits(
      plain(),
      [
        {
          appointmentId: 101,
          endDate: null,
          shares: [{ fundingSourceId: 2, percent: 0.5 }],
          startDate: '2026-04-01',
          type: 'replaceFunding',
        },
      ],
      lookups
    );
    expect(
      result.ok && result.session.draft.content.appointments[0].allocations
    ).toEqual([
      {
        endDate: '2026-03-31',
        fundingSourceId: 1,
        percent: 0.5,
        startDate: '2026-01-01',
      },
      {
        endDate: '2026-03-31',
        fundingSourceId: 2,
        percent: 0.5,
        startDate: '2026-01-01',
      },
      {
        endDate: null,
        fundingSourceId: 2,
        percent: 0.5,
        startDate: '2026-04-01',
      },
    ]);
  });
});

describe('applyPlanEdits expenses', () => {
  it('adds, changes and removes an expense', () => {
    const added = applyPlanEdits(plain(), [sequencer], lookups);
    if (!added.ok) {
      throw new Error('add failed');
    }
    expect(added.outcomes).toEqual([{ expenseId: 1 }]);
    const changed = applyPlanEdits(
      added.session,
      [
        {
          amount: 50_000,
          clearEndMonth: false,
          description: null,
          endMonth: null,
          expenditureCategory: null,
          expenseId: 1,
          fundingSourceId: 1,
          kind: null,
          startMonth: null,
          type: 'changeExpense',
        },
      ],
      lookups
    );
    if (!changed.ok) {
      throw new Error('change failed');
    }
    expect(changed.session.draft.content.fundingSources[0].expenses).toEqual([
      {
        amount: 50_000,
        description: 'Sequencer',
        endMonth: null,
        expenditureCategory: EQUIPMENT_CATEGORY,
        id: 1,
        kind: 'OneTime',
        startMonth: '2026-04-01',
      },
    ]);
    const removed = applyPlanEdits(
      changed.session,
      [{ expenseId: 1, fundingSourceId: 1, type: 'removeExpense' }],
      lookups
    );
    expect(
      removed.ok && removed.session.draft.content.fundingSources[0].expenses
    ).toEqual([]);
  });

  it('rejects a salary expense', () => {
    expect(
      applyPlanEdits(
        plain(),
        [{ ...sequencer, expenditureCategory: SALARY_CATEGORY }],
        lookups
      )
    ).toEqual({
      errors: [
        {
          index: 0,
          message:
            'Choose an expense category other than salary or fringe benefits.',
        },
      ],
      ok: false,
    });
  });
});

describe('applyPlanEdits expense rules the editor enforces', () => {
  const planEnded =
    'This plan ends Dec 2026. Choose a start month on or before then.';
  const unknownCategory = 'Choose a known financial category.';
  const change = {
    amount: null,
    clearEndMonth: false,
    description: null,
    endMonth: null,
    expenditureCategory: null,
    expenseId: 1,
    fundingSourceId: 1,
    kind: null,
    startMonth: null,
    type: 'changeExpense',
  } as const;

  it('rejects a new expense in a category the plan does not offer', () => {
    expect(
      applyPlanEdits(
        plain(),
        [{ ...sequencer, expenditureCategory: 'Travel' }],
        lookups
      )
    ).toEqual({ errors: [{ index: 0, message: unknownCategory }], ok: false });
  });

  it('rejects a new expense that starts after the plan ends', () => {
    expect(
      applyPlanEdits(
        plain(),
        [{ ...sequencer, startMonth: '2029-04-01' }],
        lookups
      )
    ).toEqual({ errors: [{ index: 0, message: planEnded }], ok: false });
  });

  it('holds a changed expense to the same rules', () => {
    const added = applyPlanEdits(plain(), [sequencer], lookups);
    if (!added.ok) {
      throw new Error('add failed');
    }
    expect(
      applyPlanEdits(
        added.session,
        [{ ...change, expenditureCategory: 'Travel' }],
        lookups
      )
    ).toEqual({ errors: [{ index: 0, message: unknownCategory }], ok: false });
    expect(
      applyPlanEdits(
        added.session,
        [{ ...change, startMonth: '2029-04-01' }],
        lookups
      )
    ).toEqual({ errors: [{ index: 0, message: planEnded }], ok: false });
  });
});
