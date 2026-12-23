import { describe, expect, it } from 'vitest';
import { FRINGE_CATEGORY, SALARY_CATEGORY } from '@/lib/piProjection.ts';
import { buildPlanChanges } from '@/lib/projectionChanges.ts';
import {
  restoreSourceValue,
  type SourceValueTarget,
} from '@/lib/projectionSourceValues.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import type { Projection } from '@/queries/projections.ts';
import { createSalaryExample } from '@/test/fixtures/projections.ts';

function restore(plan: Projection, target: SourceValueTarget) {
  const result = restoreSourceValue(createProjectionSession(plan), target);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.session;
}

describe('restoreSourceValue', () => {
  it('restores one appointment value', () => {
    const plan = createSalaryExample();
    Object.assign(plan.content.appointments[0], {
      fte: 0.75,
      monthlySalary: 12_000,
    });
    const session = restore(plan, {
      appointmentId: 101,
      field: 'fte',
      kind: 'appointment',
    });
    expect(session.revision).toBe(1);
    expect(
      buildPlanChanges(session.draft).staffing[0].assumptions
    ).toMatchObject([{ field: 'monthlySalary' }]);
  });

  it('restores a cleared end date', () => {
    const plan = createSalaryExample();
    plan.content.comparison.appointments[0].endDate = null;
    const session = restore(plan, {
      appointmentId: 101,
      field: 'endDate',
      kind: 'appointment',
    });
    expect(session.draft.content.appointments[0].endDate).toBeNull();
  });

  it('refuses a date that would put the end before the start', () => {
    const plan = createSalaryExample();
    Object.assign(plan.content.appointments[0], {
      endDate: '2026-12-31',
      startDate: '2026-08-01',
    });
    expect(
      restoreSourceValue(createProjectionSession(plan), {
        appointmentId: 101,
        field: 'endDate',
        kind: 'appointment',
      })
    ).toEqual({
      error: 'Choose valid dates with the end on or after the start.',
      ok: false,
    });
  });

  it('restores the whole split using the projects now in the plan', () => {
    const plan = createSalaryExample();
    plan.content.appointments[0].allocations = [];
    plan.content.fundingSources[0].id = 3;
    plan.content.comparison.appointments[0].allocations!.splice(1);
    plan.content.lastFundingSourceId = 3;
    const session = restore(plan, { appointmentId: 101, kind: 'allocations' });
    expect(session.draft.content.appointments[0].allocations).toEqual([
      {
        endDate: '2026-06-30',
        fundingSourceId: 3,
        percent: 0.5,
        startDate: '2026-01-01',
      },
    ]);
  });

  it('refuses a split that uses a project outside the plan', () => {
    const plan = createSalaryExample();
    plan.content.fundingSources.pop();
    plan.content.appointments[0].allocations.pop();
    expect(
      restoreSourceValue(createProjectionSession(plan), {
        appointmentId: 101,
        kind: 'allocations',
      })
    ).toEqual({
      error: 'The UCPath split uses a project that is not in this plan.',
      ok: false,
    });
  });

  it('restores budget and dates separately', () => {
    const plan = createSalaryExample();
    const source = plan.content.fundingSources[0];
    Object.assign(source, {
      categoryAdjustments: [
        { amount: 10, expenditureCategory: SALARY_CATEGORY },
        { amount: 0, expenditureCategory: FRINGE_CATEGORY },
      ],
      endDate: '2026-09-30',
      projectType: 'Sponsored',
    });
    const [budget] = restore(plan, { fundingSourceId: 1, kind: 'budget' }).draft
      .content.fundingSources;
    expect(budget).toMatchObject({
      balanceAdjustment: 0,
      categoryAdjustments: [],
      endDate: '2026-09-30',
    });
    const [dates] = restore(plan, { fundingSourceId: 1, kind: 'dates' }).draft
      .content.fundingSources;
    expect(dates).toMatchObject({
      categoryAdjustments: source.categoryAdjustments,
      endDate: '2026-06-30',
      startDate: '2025-12-01',
    });
  });

  it('refuses when the source has no value', () => {
    const plan = createSalaryExample();
    Object.assign(plan.content.comparison.appointments[0], {
      allocations: null,
      monthlySalary: null,
    });
    for (const target of [
      { appointmentId: 101, field: 'monthlySalary', kind: 'appointment' },
      { appointmentId: 101, kind: 'allocations' },
      { appointmentId: 999, kind: 'allocations' },
      { fundingSourceId: 999, kind: 'budget' },
    ] satisfies SourceValueTarget[]) {
      expect(restoreSourceValue(createProjectionSession(plan), target)).toEqual(
        {
          error: `${'appointmentId' in target ? 'UCPath' : 'The source'} has no value to use.`,
          ok: false,
        }
      );
    }
  });
});
