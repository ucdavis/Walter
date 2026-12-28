import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { FRINGE_CATEGORY, SALARY_CATEGORY } from '@/lib/piProjection.ts';
import {
  buildProjectionView,
  runProposeChanges,
} from '@/lib/projectionAssistantTools.ts';
import type { ProjectionEdit } from '@/lib/projectionEdits.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  createAppointmentLookupsExample,
  createSalaryExample,
} from '@/test/fixtures/projections.ts';

interface ToolManifest {
  dataSchema: object;
  inputSchema: object;
  name: string;
}
// The file the server sends to caes-ai, compiled with the options caes-ai uses.
const manifest = JSON.parse(
  readFileSync(
    path.resolve('../server/Assistant/projection-assistant-tools.json'),
    'utf8'
  )
) as ToolManifest[];
const errors = (
  name: string,
  schema: 'dataSchema' | 'inputSchema',
  value: unknown
) => {
  const validate = new Ajv2020({ allErrors: true, strict: true }).compile(
    manifest.find((tool) => tool.name === name)![schema]
  );
  validate(value);
  return validate.errors ?? [];
};

const lookups = createAppointmentLookupsExample();
function sponsored() {
  const plan = createSalaryExample();
  plan.content.appointments[0].employeeId = 'SECRET-EMPLOYEE';
  plan.content.fundingSources[0].projectType = 'Sponsored';
  plan.content.fundingSources[0].budgets.push({
    budget: 15_000,
    committed: 1000,
    expenditureCategory: FRINGE_CATEGORY,
    spentToDate: 2000,
  });
  plan.content.fundingSources[0].expenses.push({
    amount: 500,
    description: 'Lab supplies',
    endMonth: null,
    expenditureCategory: lookups.expenditureCategories[2],
    id: 1,
    kind: 'Monthly',
    startMonth: '2026-02-01',
  });
  return createProjectionSession(plan);
}
const move: ProjectionEdit = {
  amount: 10_000,
  from: FRINGE_CATEGORY,
  fundingSourceId: 1,
  to: SALARY_CATEGORY,
  type: 'moveBudget',
};
const postdoc: ProjectionEdit = {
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
const keepEverything: ProjectionEdit = {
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
};

const view = () =>
  buildProjectionView(sponsored().draft, lookups, '2026-01-15');
const run = (...edits: ProjectionEdit[]) =>
  runProposeChanges(sponsored(), { edits }, lookups);

describe('buildProjectionView', () => {
  it('matches the manifest', () => {
    expect(errors('read_projection', 'dataSchema', view())).toEqual([]);
  });

  it('gives the budget and available balance the workspace shows', () => {
    const [first, second] = view().fundingSources;
    expect(first.categories).toEqual([
      { available: 20_000, budget: 22_500, name: SALARY_CATEGORY },
      { available: 12_000, budget: 15_000, name: FRINGE_CATEGORY },
    ]);
    expect(first.available).toBe(32_000);
    // Budget edits are refused here, so only the overall balance is offered.
    expect(second.categories).toEqual([]);
    expect(second.available).toBe(16_000);
  });

  it('gives the plan months and the date it was read', () => {
    expect(view()).toMatchObject({
      endMonth: '2026-12',
      startMonth: '2026-01',
      today: '2026-01-15',
    });
  });

  it('leaves out employee ids and position numbers', () => {
    const text = JSON.stringify(view());
    expect(text).not.toContain('SECRET-EMPLOYEE');
    expect(text).not.toContain('EXAMPLE-101');
  });
});

describe('runProposeChanges', () => {
  it.each([
    ['a budget move', move],
    ['a postdoc with only what the user said', postdoc],
    ['a change with every optional value null', keepEverything],
    [
      'yearly pay',
      { ...postdoc, salary: { amount: 95_000, period: 'Annual' } },
    ],
  ])('takes %s as valid arguments', (_, edit) => {
    expect(errors('propose_changes', 'inputSchema', { edits: [edit] })).toEqual(
      []
    );
  });

  it('does not take an edit with a missing property', () => {
    const { amount: _, ...partial } = move;
    expect(
      errors('propose_changes', 'inputSchema', { edits: [partial] })
    ).not.toEqual([]);
  });

  it('returns the edits when all are accepted', () => {
    const { edits, result } = run(move, postdoc);
    expect(edits).toEqual([move, postdoc]);
    expect(result).toEqual({
      changesNothing: false,
      readyForReview: true,
      results: [
        { index: 0, message: null, status: 'accepted' },
        { index: 1, message: null, status: 'accepted' },
      ],
    });
    expect(errors('propose_changes', 'dataSchema', result)).toEqual([]);
  });

  it('returns no edits and the reason when one is rejected', () => {
    const { edits, result } = run(postdoc, { ...move, from: 'Fringe' });
    expect(edits).toBeNull();
    expect(result).toEqual({
      changesNothing: false,
      readyForReview: false,
      results: [
        { index: 0, message: null, status: 'accepted' },
        {
          index: 1,
          message: 'Choose a known financial category.',
          status: 'rejected',
        },
      ],
    });
    expect(errors('propose_changes', 'dataSchema', result)).toEqual([]);
  });

  it('returns no edits when nothing would change', () => {
    const { edits, result } = run(keepEverything);
    expect(edits).toBeNull();
    expect(result).toMatchObject({
      changesNothing: true,
      readyForReview: false,
    });
  });
});
