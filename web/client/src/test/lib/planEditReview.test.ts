import { describe, expect, it } from 'vitest';
import { formatCurrency } from '@/lib/currency.ts';
import { applyPlanEdits, type PlanEdit } from '@/lib/planEdits.ts';
import { buildProposalReview } from '@/lib/planEditReview.ts';
import {
  FRINGE_CATEGORY,
  SALARY_CATEGORY,
  SUPPLIES_CATEGORY,
} from '@/lib/piProjection.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  createAppointmentLookupsExample,
  createSalaryExample,
} from '@/test/fixtures/projections.ts';

const lookups = createAppointmentLookupsExample();
function review(edits: PlanEdit[], sponsored = false) {
  const plan = createSalaryExample();
  if (sponsored) {
    plan.content.fundingSources[0].projectType = 'Sponsored';
    plan.content.fundingSources[0].budgets.push({
      budget: 15_000,
      committed: 0,
      expenditureCategory: FRINGE_CATEGORY,
      spentToDate: 0,
    });
  }
  const session = createProjectionSession(plan);
  const result = applyPlanEdits(session, edits, lookups);
  if (!result.ok) {
    throw new Error(result.errors[0].message);
  }
  return buildProposalReview(
    session.draft,
    result.drafts,
    edits,
    result.outcomes
  );
}

describe('buildProposalReview', () => {
  it('shows a budget move as category rows and a category effect', () => {
    const { edits, sources } = review(
      [
        {
          amount: 10_000,
          from: FRINGE_CATEGORY,
          fundingSourceId: 1,
          to: SALARY_CATEGORY,
          type: 'moveBudget',
        },
      ],
      true
    );
    expect(edits).toEqual([
      {
        kind: 'changed',
        rows: [
          {
            after: formatCurrency(5000),
            before: formatCurrency(15_000),
            label: `${FRINGE_CATEGORY} available`,
          },
          {
            after: formatCurrency(30_000),
            before: formatCurrency(20_000),
            label: `${SALARY_CATEGORY} available`,
          },
        ],
        title: 'Move budget on Project A',
      },
    ]);
    expect(sources).toHaveLength(1);
    expect(sources[0].fundingSourceId).toBe(1);
    expect(sources[0].endBalance.after).toBe(sources[0].endBalance.before);
    const change = (category: string) => {
      const { endRemaining } = sources[0].categories.find(
        (row) => row.expenditureCategory === category
      )!;
      return endRemaining.after! - endRemaining.before!;
    };
    expect(change(SALARY_CATEGORY)).toBeCloseTo(10_000, 2);
    expect(change(FRINGE_CATEGORY)).toBeCloseTo(-10_000, 2);
  });

  it('shows a new appointment with its Walter defaults and funding', () => {
    const { edits, sources } = review([
      {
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
        title: 'Postdoctoral scholar',
        type: 'addAppointment',
      },
    ]);
    expect(edits[0]).toMatchObject({
      kind: 'added',
      title: 'New appointment: Postdoc',
    });
    expect(edits[0].rows).toEqual(
      expect.arrayContaining([
        { after: 'Postdoctoral scholar', before: null, label: 'Job title' },
        { after: 'Mar 1, 2026', before: null, label: 'Appointment start date' },
        {
          after: formatCurrency(96_000) + ' / year',
          before: null,
          label: 'Full-time base salary assumption',
        },
        {
          after: formatCurrency(1900),
          before: null,
          label: 'Monthly fee remission',
        },
        {
          after: '100%',
          before: null,
          label: 'Appointment FTE',
          note: 'Walter default',
        },
        {
          after: '20%',
          before: null,
          label: 'Composite benefit rate',
          note: 'Walter default',
        },
        {
          after: '100%',
          before: null,
          label: 'Funding: Project A, from Mar 1, 2026',
        },
      ])
    );
    expect(edits[0].rows.every((row) => row.after !== '')).toBe(true);
    expect(sources.map((source) => source.fundingSourceId)).toEqual([1]);
    expect(sources[0].endBalance.after!).toBeLessThan(
      sources[0].endBalance.before!
    );
  });

  it('lists an overallocation the proposal adds', () => {
    const { warnings } = review([
      {
        appointmentId: 101,
        endDate: null,
        shares: [
          { fundingSourceId: 1, percent: 0.6 },
          { fundingSourceId: 2, percent: 0.6 },
        ],
        startDate: '2026-04-01',
        type: 'replaceFunding',
      },
    ]);
    expect(warnings).toEqual([
      {
        change: 'added',
        text: expect.stringContaining('Alex Example: Overallocated'),
      },
    ]);
  });

  it('returns nothing to review when the drafts match', () => {
    expect(
      review([
        {
          appointmentId: 101,
          cbrRate: null,
          clearEndDate: false,
          colaMonth: null,
          colaRate: null,
          endDate: null,
          feeRemissionMonthly: null,
          fte: null,
          salary: null,
          startDate: null,
          type: 'changeAppointment',
        },
      ])
    ).toEqual({ edits: [], sources: [], warnings: [] });
  });

  it('shows each edit against the draft just before it', () => {
    const move = {
      amount: 10_000,
      from: FRINGE_CATEGORY,
      fundingSourceId: 1,
      to: SALARY_CATEGORY,
      type: 'moveBudget',
    } as const;
    const { edits } = review([move, { ...move, amount: 2500 }], true);
    expect(edits.map(({ rows }) => rows[1])).toEqual([
      {
        after: formatCurrency(30_000),
        before: formatCurrency(20_000),
        label: `${SALARY_CATEGORY} available`,
      },
      {
        after: formatCurrency(32_500),
        before: formatCurrency(30_000),
        label: `${SALARY_CATEGORY} available`,
      },
    ]);
  });

  it('shows a change to fee remission and the annual adjustment', () => {
    const { edits } = review([
      {
        appointmentId: 101,
        cbrRate: null,
        clearEndDate: false,
        colaMonth: 9,
        colaRate: 0.04,
        endDate: null,
        feeRemissionMonthly: 1900,
        fte: null,
        salary: null,
        startDate: null,
        type: 'changeAppointment',
      },
    ]);
    expect(edits.map(({ rows }) => rows)).toEqual([
      [
        {
          after: formatCurrency(1900),
          before: formatCurrency(0),
          label: 'Monthly fee remission',
        },
        { after: '4%', before: '0%', label: 'Annual salary adjustment' },
        {
          after: 'September',
          before: 'July',
          label: 'Annual adjustment month',
        },
      ],
    ]);
  });
});

describe('open-ended items', () => {
  const expense = {
    amount: 50,
    description: 'Gas',
    endMonth: '2026-06-01',
    expenditureCategory: SUPPLIES_CATEGORY,
    fundingSourceId: 1,
    kind: 'Monthly',
    startMonth: '2026-03-01',
    type: 'addExpense',
  } as const;

  it('says when an expense or appointment has no end', () => {
    const { edits } = review([
      { ...expense, endMonth: null },
      { ...expense, endMonth: null, kind: 'OneTime' },
      {
        cbrRate: null,
        colaMonth: null,
        colaRate: null,
        endDate: null,
        feeRemissionMonthly: null,
        fte: null,
        funding: [],
        name: 'Postdoc',
        salary: { amount: 8000, period: 'Monthly' },
        startDate: '2026-03-01',
        title: null,
        type: 'addAppointment',
      },
    ]);
    expect(edits[0].rows).toContainEqual({
      after: 'Through source end',
      before: null,
      label: 'Ends',
    });
    expect(edits[1].rows.map(({ label }) => label)).not.toContain('Ends');
    expect(edits[2].rows.slice(0, 2)).toEqual([
      { after: 'Mar 1, 2026', before: null, label: 'Appointment start date' },
      { after: 'No end date', before: null, label: 'Appointment end date' },
    ]);
  });

  it('says when a change takes the end away', () => {
    const { edits } = review([
      {
        appointmentId: 101,
        cbrRate: null,
        clearEndDate: true,
        colaMonth: null,
        colaRate: null,
        endDate: null,
        feeRemissionMonthly: null,
        fte: null,
        salary: null,
        startDate: null,
        type: 'changeAppointment',
      },
    ]);
    expect(edits[0].rows).toEqual([
      {
        after: 'No end date',
        before: 'Jun 30, 2026',
        label: 'Appointment end date',
      },
    ]);
  });

  it('names the funding source of an expense', () => {
    const change = {
      amount: 60,
      clearEndMonth: true,
      description: null,
      endMonth: null,
      expenditureCategory: null,
      expenseId: 1,
      fundingSourceId: 1,
      kind: null,
      startMonth: null,
      type: 'changeExpense',
    } as const;
    const { edits } = review([
      expense,
      change,
      { expenseId: 1, fundingSourceId: 1, type: 'removeExpense' },
    ]);
    expect(edits.map(({ title }) => title)).toEqual([
      'New expense on Project A: Gas',
      'Change expense on Project A: Gas',
      'Remove expense on Project A: Gas',
    ]);
    expect(edits[1].rows).toContainEqual({
      after: 'Through source end',
      before: 'Jun 2026',
      label: 'Ends',
    });
  });
});
