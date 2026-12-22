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
});
