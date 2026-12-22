import { describe, expect, it } from 'vitest';
import { mergeRefresh } from '@/lib/projectionRefresh.ts';
import { refreshReviewItems } from '@/lib/projectionRefreshReview.ts';
import type { Projection } from '@/queries/projections.ts';
import {
  addSeedPerson,
  createRefreshExample,
  seedFor,
} from '@/test/helpers/projectionRefresh.ts';
import { SUPPLIES_CATEGORY } from '@/lib/piProjection.ts';

function review(plan: Projection, seed = seedFor(createRefreshExample())) {
  const { draft, summary } = mergeRefresh(plan, seed);
  return refreshReviewItems(plan, draft, summary);
}

const expense = (id: number, startMonth: string) => ({
  amount: 100,
  description: `Expense ${id}`,
  endMonth: null,
  expenditureCategory: SUPPLIES_CATEGORY,
  id,
  kind: 'OneTime' as const,
  startMonth,
});

function addHire(plan: Projection, id: number, startDate: string) {
  plan.content.appointments.push({
    ...structuredClone(plan.content.appointments[0]),
    employeeId: null,
    id,
    isSeeded: false,
    name: `Hire ${id}`,
    positionNumber: null,
    startDate,
  });
  plan.content.lastAppointmentId = id;
}

describe('refreshReviewItems', () => {
  it('has nothing to say about an untouched plan', () => {
    expect(review(createRefreshExample())).toEqual([]);
  });

  it('asks about started planned hires only when people are added', () => {
    const plan = createRefreshExample();
    addHire(plan, 102, '2026-03-10');
    addHire(plan, 103, '2026-03-11');
    expect(review(plan)).toEqual([]);
    const seed = seedFor(createRefreshExample());
    addSeedPerson(seed, { employeeId: 'E2', id: 2, sourceId: 12 });
    expect(review(plan, seed)).toEqual([
      'Hire 102 is a planned hire who should have started. If they are the same person as someone this refresh adds, remove the planned hire so the cost is not counted twice.',
    ]);
  });

  it('asks about one-time expenses before and in the first month', () => {
    const plan = createRefreshExample();
    plan.content.fundingSources[0].expenses = [
      expense(1, '2025-12-01'),
      expense(2, '2026-02-01'),
      expense(3, '2026-03-01'),
      expense(4, '2026-04-01'),
      {
        ...expense(5, '2026-03-01'),
        endMonth: '2026-06-01',
        kind: 'Monthly',
      },
    ];
    plan.content.fundingSources.push({
      ...structuredClone(plan.content.fundingSources[0]),
      expenses: [expense(6, '2026-03-01')],
      id: 3,
      name: 'Planned award',
      projectNumber: null,
      sourceKind: 'Planned',
      startDate: '2026-03-10',
      taskNumber: null,
    });
    expect(review(plan)).toEqual([
      'Expense 2 is dated before Mar 2026, so it leaves the forecast.',
      'Expense 3 is planned for Mar 2026. If it has already been charged, remove it so it is not counted twice.',
    ]);
  });

  it('asks about planned funding that has started', () => {
    const plan = createRefreshExample();
    plan.content.fundingSources.push({
      ...structuredClone(plan.content.fundingSources[0]),
      id: 3,
      name: 'Planned award',
      projectNumber: null,
      sourceKind: 'Planned',
      startDate: '2026-02-01',
      taskNumber: null,
    });
    expect(review(plan)).toEqual([
      expect.stringMatching(/^Planned award.* has already started\./),
    ]);
  });

  it('says when a new person has no funding split', () => {
    const seed = seedFor(createRefreshExample());
    addSeedPerson(seed, { employeeId: 'E2', id: 2, sourceId: 12 });
    seed.draft.content.appointments[1].allocations = [];
    seed.draft.content.comparison.appointments[1].allocations = null;
    expect(review(createRefreshExample(), seed)).toEqual([
      'The source has no funding split for Person E2, who is new to this plan. Assign funding in Staffing, or their cost is not counted.',
    ]);
  });

  it('says when a raise month passed but source pay did not change', () => {
    const plan = createRefreshExample();
    plan.content.appointments[0].colaRate = 0.03;
    const later = () => seedFor(createRefreshExample(), '2026-07-15T00:00:00Z');
    expect(review(plan, later())).toEqual([
      'Alex Example was due a raise by Jul 2026, but the source still has $120,000.00 a year. The plan now uses that pay with no raise until the following July. If the raise is still coming, update their salary.',
    ]);
    // The source caught up with the raise.
    const raised = later();
    raised.draft.content.comparison.appointments[0].monthlySalary = 10_300;
    expect(review(plan, raised)).toEqual([]);
    // No raise month in between.
    expect(review(plan)).toEqual([]);
    // The source caught up with an edit.
    plan.content.appointments[0].monthlySalary = 12_000;
    const matched = later();
    matched.draft.content.comparison.appointments[0].monthlySalary = 12_000;
    expect(review(plan, matched)).toEqual([]);
  });

  it('connects a missing appointment with a new one for the same person', () => {
    const seed = seedFor(createRefreshExample());
    seed.draft.content.appointments[0].positionNumber = 'PROMOTED';
    seed.draft.content.comparison.appointments[0].positionNumber = 'PROMOTED';
    expect(review(createRefreshExample(), seed)).toEqual([
      'Alex Example has a new position in the source, so a new appointment is added. If it replaces the old one, remove the old appointment so the cost is not counted twice.',
    ]);
  });

  it('says when the source has pay or a split again that differs from the plan', () => {
    const plan = createRefreshExample();
    Object.assign(plan.content.comparison.appointments[0], {
      allocations: null,
      monthlySalary: null,
    });
    expect(review(plan)).toEqual([]);
    const seed = seedFor(createRefreshExample());
    const [captured] = seed.draft.content.comparison.appointments;
    captured.monthlySalary = 11_000;
    captured.allocations![0].percent = 0.2;
    expect(review(plan, seed)).toEqual([
      "The source now has a salary for Alex Example. The plan's salary stays; compare them in Plan changes.",
      "The source now has a different funding split for Alex Example. The plan's split stays; compare them in Plan changes.",
    ]);
  });

  it('says when a project returns with a different split', () => {
    const plan = createRefreshExample();
    // Missing at the last refresh, so its capture is older than the plan's.
    plan.content.fundingSources[1].capturedAt = '2025-12-01T00:00:00Z';
    plan.content.comparison.appointments[0].allocations!.pop();
    expect(review(plan)).toEqual([]);
    const seed = seedFor(createRefreshExample());
    seed.draft.content.comparison.appointments[0].allocations![0].percent = 0.2;
    expect(review(plan, seed)).toEqual([
      "The source now has a different funding split for Alex Example. The plan's split stays; compare them in Plan changes.",
    ]);
  });
});
