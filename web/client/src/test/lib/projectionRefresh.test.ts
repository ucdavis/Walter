import { describe, expect, it } from 'vitest';
import {
  getProjectionForecastWindow,
  SALARY_CATEGORY,
  SUPPLIES_CATEGORY,
} from '@/lib/piProjection.ts';
import { buildPlanChanges } from '@/lib/projectionChanges.ts';
import { DEFAULT_FORECAST_MONTHS } from '@/lib/projectionDetails.ts';
import { mergeRefresh } from '@/lib/projectionRefresh.ts';
import {
  addImportedSources,
  removeProjectionSource,
} from '@/lib/projectionSources.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import type { Projection } from '@/queries/projections.ts';
import {
  addSeedPerson,
  addSeedSource,
  createRefreshExample,
  seedFor,
} from '@/test/helpers/projectionRefresh.ts';

const person = (plan: Pick<Projection, 'content'>, id = 101) =>
  plan.content.appointments.find((appointment) => appointment.id === id)!;

describe('mergeRefresh', () => {
  it('takes source values and leaves no changes for an untouched plan', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    for (const row of [
      seed.draft.content.appointments[0],
      seed.draft.content.comparison.appointments[0],
    ]) {
      row.monthlySalary = 11_000;
      row.allocations![0].percent = 0.25;
    }
    seed.draft.content.fundingSources[0].budgets[0].spentToDate = 5000;
    const { draft } = mergeRefresh(plan, seed);
    expect(person(draft)).toMatchObject({ id: 101, monthlySalary: 11_000 });
    expect(person(draft).allocations[0]).toMatchObject({
      fundingSourceId: 1,
      percent: 0.25,
    });
    expect(draft.content.fundingSources[0]).toMatchObject({
      capturedAt: '2026-03-10T00:00:00Z',
      id: 1,
    });
    expect(draft.content.fundingSources[0].budgets[0].spentToDate).toBe(5000);
    expect(buildPlanChanges(draft)).toMatchObject({
      funding: [],
      staffing: [],
    });
  });

  it('keeps the end month when rolling forward', () => {
    const plan = createRefreshExample();
    const { draft, summary } = mergeRefresh(plan, seedFor(plan));
    expect(getProjectionForecastWindow(draft)).toEqual({
      endMonth: '2026-12',
      startMonth: '2026-03',
    });
    expect(summary.endMonthReset).toBe(false);
  });

  it('uses the default length when the plan has ended', () => {
    const plan = createRefreshExample();
    const { draft, summary } = mergeRefresh(
      plan,
      seedFor(plan, '2027-02-01T00:00:00Z')
    );
    expect(draft.content.forecastMonths).toBe(DEFAULT_FORECAST_MONTHS);
    expect(summary.endMonthReset).toBe(true);
  });

  it('keeps an edited salary and applies a raise crossed in between', () => {
    const plan = createRefreshExample();
    Object.assign(person(plan), { colaRate: 0.03, monthlySalary: 12_000 });
    const { draft, summary } = mergeRefresh(
      plan,
      seedFor(createRefreshExample(), '2026-08-15T00:00:00Z')
    );
    expect(person(draft).monthlySalary).toBeCloseTo(12_360);
    expect(summary.raisedSalaries).toEqual([
      { after: expect.closeTo(12_360), appointmentId: 101, before: 12_000 },
    ]);
    expect(draft.content.comparison.appointments[0].monthlySalary).toBe(10_000);
  });

  it('raises a hire who started before the refresh and leaves a future hire alone', () => {
    const plan = createRefreshExample();
    const hire = {
      ...person(plan),
      colaRate: 0.1,
      employeeId: null,
      isSeeded: false,
    };
    plan.content.appointments.push(
      { ...hire, id: 102, name: 'Started', startDate: '2026-02-01' },
      { ...hire, id: 103, name: 'Future', startDate: '2026-09-01' }
    );
    plan.content.lastAppointmentId = 103;
    const { draft } = mergeRefresh(
      plan,
      seedFor(createRefreshExample(), '2026-08-15T00:00:00Z')
    );
    expect(person(draft, 102).monthlySalary).toBeCloseTo(11_000);
    expect(person(draft, 103).monthlySalary).toBe(10_000);
  });

  it('keeps an edited FTE and split, compared against the new source values', () => {
    const plan = createRefreshExample();
    person(plan).fte = 0.75;
    person(plan).allocations[0].percent = 0.7;
    person(plan).allocations[1].percent = 0.3;
    const seed = seedFor(createRefreshExample());
    for (const row of [
      seed.draft.content.appointments[0],
      seed.draft.content.comparison.appointments[0],
    ]) {
      row.fte = 0.6;
      row.allocations![0].percent = 0.4;
      row.allocations![1].percent = 0.6;
    }
    const { draft } = mergeRefresh(plan, seed);
    expect(person(draft).fte).toBe(0.75);
    expect(person(draft).allocations.map(({ percent }) => percent)).toEqual([
      0.7, 0.3,
    ]);
    const [change] = buildPlanChanges(draft).staffing;
    expect(change.assumptions).toMatchObject([
      { label: 'Appointment FTE', original: '60%', planned: '75%' },
    ]);
    expect(change.allocations[0].shares).toEqual([
      { fundingSourceId: 1, original: 0.4, planned: 0.7 },
      { fundingSourceId: 2, original: 0.6, planned: 0.3 },
    ]);
  });

  it('clears an edit the source now matches', () => {
    const plan = createRefreshExample();
    person(plan).fte = 0.75;
    const seed = seedFor(plan);
    seed.draft.content.comparison.appointments[0].fte = 0.75;
    expect(buildPlanChanges(mergeRefresh(plan, seed).draft).staffing).toEqual(
      []
    );
  });

  it('does not raise edited pay that the source already matches', () => {
    const plan = createRefreshExample();
    Object.assign(person(plan), {
      colaRate: 0.03,
      monthlySalary: 100_000 / 12,
    });
    const seed = seedFor(plan, '2026-08-15T00:00:00Z');
    // The same annual pay, stored to the cent by the source.
    seed.draft.content.comparison.appointments[0].monthlySalary = 8333.3333;
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(person(draft).monthlySalary).toBe(8333.3333);
    expect(summary.raisedSalaries).toEqual([]);
    expect(buildPlanChanges(draft).staffing[0].assumptions).not.toContainEqual(
      expect.objectContaining({ field: 'monthlySalary' })
    );
  });

  it('keeps edits when a missing person returns to the source', () => {
    const original = createRefreshExample();
    const plan = createRefreshExample();
    Object.assign(person(plan), {
      endDate: '2026-11-30',
      fte: 0.75,
      monthlySalary: 12_000,
    });
    person(plan).allocations[0].percent = 0.3;
    const gone = seedFor(original);
    gone.draft.content.appointments = [];
    gone.draft.content.comparison.appointments = [];
    gone.roster = [];
    const away = mergeRefresh(plan, gone).draft;
    const { draft, summary } = mergeRefresh(
      away,
      seedFor(original, '2026-04-10T00:00:00Z')
    );
    expect(person(draft)).toMatchObject({
      allocations: person(plan).allocations,
      endDate: '2026-11-30',
      fte: 0.75,
      monthlySalary: 12_000,
    });
    expect(summary.returnedAppointmentIds).toEqual([101]);
    const [change] = buildPlanChanges(draft).staffing;
    expect(change.kind).toBe('changed');
    expect(change.assumptions.map(({ field }) => field)).toEqual([
      'endDate',
      'monthlySalary',
      'fte',
    ]);
    expect(change.allocations).not.toEqual([]);
  });

  it('keeps charging a project that is missing from the source', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    const { content } = seed.draft;
    content.fundingSources = content.fundingSources.filter(
      ({ id }) => id !== 11
    );
    content.comparison.fundingSources =
      content.comparison.fundingSources.filter(({ id }) => id !== 11);
    for (const row of [
      content.appointments[0],
      content.comparison.appointments[0],
    ]) {
      row.allocations = [
        { endDate: null, fundingSourceId: 12, percent: 0.5, startDate: null },
        { endDate: null, fundingSourceId: null, percent: 0.5, startDate: null },
      ];
    }
    person(plan).allocations = [
      { endDate: null, fundingSourceId: 1, percent: 0.5, startDate: null },
      { endDate: null, fundingSourceId: 2, percent: 0.5, startDate: null },
    ];
    plan.content.comparison.appointments[0].allocations = structuredClone(
      person(plan).allocations
    );
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(person(draft).allocations).toEqual(person(plan).allocations);
    expect(summary.missingSourceIds).toEqual([2]);
    expect(summary.missingFundingIds).toEqual([101]);
    expect(buildPlanChanges(draft).staffing[0].allocations).not.toEqual([]);
  });

  it('replaces budget adjustments and keeps edited dates', () => {
    const plan = createRefreshExample();
    const [first, second] = plan.content.fundingSources;
    first.balanceAdjustment = 5000;
    first.endDate = '2026-09-30';
    second.projectType = 'Sponsored';
    second.categoryAdjustments = [
      { amount: 300, expenditureCategory: SALARY_CATEGORY },
      { amount: 0, expenditureCategory: SUPPLIES_CATEGORY },
    ];
    const seed = seedFor(createRefreshExample());
    seed.draft.content.fundingSources[0].endDate = '2026-07-31';
    seed.draft.content.fundingSources[0].capturedEndDate = '2026-07-31';
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(draft.content.fundingSources[0]).toMatchObject({
      balanceAdjustment: 0,
      capturedEndDate: '2026-07-31',
      endDate: '2026-09-30',
    });
    expect(draft.content.fundingSources[1].categoryAdjustments).toEqual([]);
    expect(summary.removedAdjustments).toEqual([
      { amount: 5000, expenditureCategory: null, fundingSourceId: 1 },
      {
        amount: 300,
        expenditureCategory: SALARY_CATEGORY,
        fundingSourceId: 2,
      },
    ]);
  });

  it('keeps planned funding and its adjustments', () => {
    const plan = createRefreshExample();
    const planned = {
      ...structuredClone(plan.content.fundingSources[0]),
      actuals: [],
      balanceAdjustment: 100,
      budgets: [],
      capturedEndDate: null,
      capturedStartDate: null,
      id: 3,
      initialPlannedBalance: 5000,
      plannedBudgetMode: 'GeneralPool' as const,
      projectName: null,
      projectNumber: null,
      sourceKind: 'Planned' as const,
      startDate: '2026-02-01',
    };
    plan.content.fundingSources.push(planned);
    plan.content.lastFundingSourceId = 3;
    const { draft, summary } = mergeRefresh(
      plan,
      seedFor(createRefreshExample())
    );
    expect(draft.content.fundingSources[2]).toEqual(planned);
    expect(summary.startedPlannedSourceIds).toEqual([3]);
    expect(summary.missingSourceIds).toEqual([]);
    expect(summary.removedAdjustments).toEqual([]);
  });

  it('adds a new person on a project in the plan', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    addSeedPerson(seed, { employeeId: 'E2', id: 2, sourceId: 12 });
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(person(draft, 102)).toMatchObject({
      allocations: [{ fundingSourceId: 1 }],
      employeeId: 'E2',
    });
    expect(draft.content.lastAppointmentId).toBe(102);
    expect(summary.addedAppointmentIds).toEqual([102]);
    expect(buildPlanChanges(draft).staffing).toEqual([]);
  });

  it('ignores new projects and people paid only by them until the project is added', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    const added = addSeedSource(seed, 13, 'NEW');
    addSeedPerson(seed, { employeeId: 'E3', id: 3, sourceId: 13 });
    for (const row of [
      seed.draft.content.appointments[0],
      seed.draft.content.comparison.appointments[0],
    ]) {
      row.allocations!.push({
        endDate: null,
        fundingSourceId: 13,
        percent: 0.1,
        startDate: null,
      });
    }
    const ignored = mergeRefresh(plan, seed);
    expect(ignored.draft.content.fundingSources).toHaveLength(2);
    expect(ignored.draft.content.appointments).toHaveLength(1);
    expect(
      person(ignored.draft).allocations.map((a) => a.fundingSourceId)
    ).toEqual([1, 2]);
    expect(ignored.summary.addedAppointmentIds).toEqual([]);

    const imported = addImportedSources(createProjectionSession(plan), [added]);
    if (!imported.ok) {
      throw new Error(imported.error);
    }
    const { draft, summary } = mergeRefresh(imported.session.draft, seed);
    expect(summary.addedAppointmentIds).toEqual([102]);
    expect(person(draft, 102).allocations[0].fundingSourceId).toBe(3);
    expect(person(draft).allocations.at(-1)).toMatchObject({
      fundingSourceId: 3,
      percent: 0.1,
    });
  });

  it('does not add back a removed person', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    plan.content.appointments = [];
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(draft.content.appointments).toEqual([]);
    expect(summary.addedAppointmentIds).toEqual([]);
    expect(draft.content.comparison.appointments).toMatchObject([{ id: 101 }]);
    expect(buildPlanChanges(draft).staffing).toMatchObject([
      { kind: 'excluded' },
    ]);
    expect(
      mergeRefresh(
        draft,
        seedFor(createRefreshExample(), '2026-04-01T00:00:00Z')
      ).draft.content.appointments
    ).toEqual([]);
  });

  it("does not treat a removed project's shares as an edit", () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    for (const row of [
      seed.draft.content.appointments[0],
      seed.draft.content.comparison.appointments[0],
    ]) {
      row.allocations![0].percent = 0.4;
    }
    const removed = removeProjectionSource(createProjectionSession(plan), 2);
    if (!removed.ok) {
      throw new Error(removed.error);
    }
    const { draft, summary } = mergeRefresh(removed.session.draft, seed);
    expect(person(draft).allocations).toMatchObject([
      { fundingSourceId: 1, percent: 0.4 },
    ]);
    expect(draft.content.fundingSources.map(({ id }) => id)).toEqual([1]);
    expect(summary.missingAppointmentIds).toEqual([]);
  });

  it('keeps missing people and projects with their last known values', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    seed.draft.content.appointments = [];
    seed.draft.content.comparison.appointments = [];
    seed.draft.content.fundingSources.pop();
    seed.draft.content.comparison.fundingSources.pop();
    seed.roster = [];
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(person(draft)).toEqual(person(plan));
    expect(draft.content.fundingSources[1]).toEqual(
      plan.content.fundingSources[1]
    );
    expect(summary.missingAppointmentIds).toEqual([101]);
    expect(summary.missingSourceIds).toEqual([2]);
    expect(draft.content.comparison.appointments).toEqual([]);
  });

  it('keeps pay and a split the source cannot supply', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    Object.assign(seed.draft.content.appointments[0], {
      allocations: [],
      monthlySalary: null,
    });
    Object.assign(seed.draft.content.comparison.appointments[0], {
      allocations: null,
      monthlySalary: null,
    });
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(person(draft)).toMatchObject({
      allocations: person(plan).allocations,
      monthlySalary: 10_000,
    });
    expect(summary.unavailablePayIds).toEqual([101]);
    expect(summary.unavailableFundingIds).toEqual([101]);
  });

  it("leaves a new person's missing salary null", () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    addSeedPerson(seed, {
      employeeId: 'E2',
      id: 2,
      monthlySalary: null,
      sourceId: 12,
    });
    const { draft, summary } = mergeRefresh(plan, seed);
    expect(person(draft, 102).monthlySalary).toBeNull();
    expect(summary.unavailablePayIds).toEqual([]);
  });

  it('lists one-time expenses that leave the forecast and keeps them in the plan', () => {
    const plan = createRefreshExample();
    const expense = {
      amount: 100,
      description: 'Equipment',
      endMonth: null,
      expenditureCategory: SUPPLIES_CATEGORY,
      kind: 'OneTime' as const,
    };
    plan.content.fundingSources[0].expenses = [
      { ...expense, id: 1, startMonth: '2026-02-01' },
      { ...expense, id: 2, startMonth: '2026-04-01' },
      { ...expense, id: 3, startMonth: '2025-12-01' },
    ];
    const { draft, summary } = mergeRefresh(
      plan,
      seedFor(createRefreshExample())
    );
    expect(summary.elapsedExpenses).toEqual([
      { expenseId: 1, fundingSourceId: 1 },
    ]);
    expect(draft.content.fundingSources[0].expenses).toHaveLength(3);
  });

  it('keeps both plan dates when an edited date would cross a source date', () => {
    const plan = createRefreshExample();
    person(plan).startDate = '2026-05-01';
    plan.content.fundingSources[0].startDate = '2026-05-01';
    const seed = seedFor(createRefreshExample());
    seed.draft.content.comparison.appointments[0].endDate = '2026-04-30';
    seed.draft.content.fundingSources[0].endDate = '2026-04-30';
    const { draft } = mergeRefresh(plan, seed);
    const dates = { endDate: '2026-06-30', startDate: '2026-05-01' };
    expect(person(draft)).toMatchObject(dates);
    expect(draft.content.fundingSources[0]).toMatchObject(dates);
  });

  it('does not change its inputs', () => {
    const plan = createRefreshExample();
    const seed = seedFor(plan);
    const before = structuredClone({ plan, seed });
    mergeRefresh(plan, seed);
    expect({ plan, seed }).toEqual(before);
  });
});
