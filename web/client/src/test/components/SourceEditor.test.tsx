import { createRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import {
  SourceEditor,
  type SourceEditorHandle,
} from '@/components/projections/SourceEditor.tsx';
import {
  addPlannedSource,
  editProjectionSource,
  sourcePlanningBalance,
} from '@/lib/projectionSources.ts';
import { buildPlanChanges } from '@/lib/projectionChanges.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  FRINGE_CATEGORY,
  SALARY_CATEGORY,
  SUPPLIES_CATEGORY,
} from '@/lib/piProjection.ts';
import {
  projectionLookupsQueryOptions,
  type ProjectionFundingSource,
} from '@/queries/projections.ts';
import {
  createSalaryExample,
  createAppointmentLookupsExample,
} from '@/test/fixtures/projections.ts';

afterEach(cleanup);
function open(
  planned = false,
  existingPool = false,
  {
    extraCategories = [],
    sourceOverrides = {},
  }: {
    extraCategories?: string[];
    sourceOverrides?: Partial<ProjectionFundingSource>;
  } = {}
) {
  const plan = createSalaryExample();
  const source = plan.content.fundingSources[0];
  source.projectType = 'Sponsored';
  source.budgets.push({
    budget: 2000,
    committed: 0,
    expenditureCategory: SUPPLIES_CATEGORY,
    spentToDate: 0,
  });
  source.categoryAdjustments = [
    { amount: 500, expenditureCategory: SALARY_CATEGORY },
  ];
  if (existingPool) {
    source.sourceKind = 'Planned';
    source.plannedBudgetMode = 'GeneralPool';
    source.initialPlannedBalance = 750;
    source.balanceAdjustment = 250;
    source.budgets = [];
    source.categoryAdjustments = [];
  }
  Object.assign(source, sourceOverrides);
  const session = createProjectionSession(plan);
  const query = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const lookups = createAppointmentLookupsExample();
  lookups.expenditureCategories.push(...extraCategories);
  query.setQueryData(projectionLookupsQueryOptions().queryKey, lookups);
  const onClose = vi.fn();
  const onApply = vi.fn((inputs, categories) =>
    planned
      ? addPlannedSource(session, inputs, categories)
      : editProjectionSource(session, source.id, inputs, categories)
  );
  const ref = createRef<SourceEditorHandle>();
  const view = render(
    <QueryClientProvider client={query}>
      <SourceEditor
        onApply={onApply}
        onClose={onClose}
        ref={ref}
        session={session}
        source={planned ? undefined : source}
      />
    </QueryClientProvider>
  );
  const acknowledgeSave = () => {
    const savedSession = createProjectionSession(
      structuredClone(session.draft)
    );
    view.rerender(
      <QueryClientProvider client={query}>
        <SourceEditor
          onApply={onApply}
          onClose={onClose}
          ref={ref}
          session={savedSession}
          source={savedSession.draft.content.fundingSources[0]}
        />
      </QueryClientProvider>
    );
  };
  return {
    acknowledgeSave,
    onApply,
    onClose,
    ref,
    session,
    source,
    user: userEvent.setup(),
  };
}
async function setBudget(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  change: number
) {
  const input = screen.getByLabelText<HTMLInputElement>(label);
  const next = String(Number(input.value) + change);
  await user.clear(input);
  await user.type(input, next);
}
it('buffers a balanced move, preserves dates when resetting budgets, and applies atomically', async () => {
  const { onApply, ref, source, user } = open();
  expect(screen.queryByLabelText('Planning balance')).not.toBeInTheDocument();
  await user.clear(screen.getByLabelText('End date'));
  await user.type(screen.getByLabelText('End date'), '2026-05-31');
  await setBudget(user, `Budget for ${SUPPLIES_CATEGORY}`, -3000);
  expect(ref.current?.read().hasChanges).toBe(true);
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    '$3,000 under the project total'
  );
  await setBudget(user, `Budget for ${SALARY_CATEGORY}`, 3000);
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
  expect(source.categoryAdjustments).toEqual([
    { amount: 500, expenditureCategory: SALARY_CATEGORY },
  ]);
  await user.click(
    screen.getByRole('button', { name: 'Reset budget changes' })
  );
  expect(screen.getByLabelText('End date')).toHaveValue('2026-05-31');
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  const result = onApply.mock.results[0].value;
  expect(result.ok).toBe(true);
  expect(result.session.draft.content.fundingSources[0]).toMatchObject({
    categoryAdjustments: [],
    endDate: '2026-05-31',
  });
  expect(source.categoryAdjustments).toHaveLength(1);
});
it('defines missing category zero and discards every buffered change on outer Cancel', async () => {
  const { onApply, onClose, source, user } = open();
  const fringe = screen.getByLabelText(`Budget for ${FRINGE_CATEGORY}`);
  await user.clear(fringe);
  await user.type(fringe, '0');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onApply).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledOnce();
  expect(source.categoryAdjustments).toEqual([
    { amount: 500, expenditureCategory: SALARY_CATEGORY },
  ]);
});
it('creates planned category initial funding as the reset baseline', async () => {
  const { onApply, user } = open(true);
  await user.type(screen.getByLabelText('Source name'), 'Planned award');
  await user.type(screen.getByLabelText('Start date'), '2026-01-01');
  await user.selectOptions(screen.getByLabelText('Source type'), 'Categories');
  await setBudget(user, `Budget for ${SALARY_CATEGORY}`, 9000);
  await setBudget(user, 'Project total', 9000);
  expect(
    screen.getByRole('columnheader', { name: 'Initial planned funding' })
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  const result = onApply.mock.results[0].value;
  expect(result.ok).toBe(true);
  const created = result.session.draft.content.fundingSources.at(-1);
  expect(created.plannedBudgetMode).toBe('Categories');
  expect(created.budgets).toContainEqual({
    budget: 9000,
    committed: 0,
    expenditureCategory: SALARY_CATEGORY,
    spentToDate: 0,
  });
  expect(created.budgets).toHaveLength(
    createAppointmentLookupsExample().expenditureCategories.length
  );
  expect(created.categoryAdjustments).toEqual([]);
  expect(sourcePlanningBalance(created)).toBe(9000);
});

it.each([0, 12.34])(
  'creates planned funding with distinct same-prefix categories, amount: %s',
  async (amount) => {
    const category = '03 - Additional supplies';
    const { onApply, user } = open(true, false, {
      extraCategories: [category],
    });
    await user.type(screen.getByLabelText('Source name'), 'Planned award');
    await user.type(screen.getByLabelText('Start date'), '2026-01-01');
    await user.selectOptions(
      screen.getByLabelText('Source type'),
      'Categories'
    );
    await setBudget(user, `Budget for ${category}`, amount);
    await setBudget(user, 'Project total', amount);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    const result = onApply.mock.results[0].value;
    expect(result.ok).toBe(true);
    const budgets = result.session.draft.content.fundingSources.at(-1).budgets;
    expect(budgets).toContainEqual({
      budget: amount,
      committed: 0,
      expenditureCategory: category,
      spentToDate: 0,
    });
    expect(budgets).toContainEqual({
      budget: 0,
      committed: 0,
      expenditureCategory: SUPPLIES_CATEGORY,
      spentToDate: 0,
    });
  }
);

it.each([false, true])(
  'submits category totals in cents regardless of edit order, reversed: %s',
  async (reversed) => {
    const { onApply, user } = open(true);
    await user.type(screen.getByLabelText('Source name'), 'Small award');
    await user.type(screen.getByLabelText('Start date'), '2026-01-01');
    await user.selectOptions(
      screen.getByLabelText('Source type'),
      'Categories'
    );
    const entries: [string, number][] = [
      [SALARY_CATEGORY, 0.1],
      [FRINGE_CATEGORY, 0.2],
      [SUPPLIES_CATEGORY, 0.3],
    ];
    for (const [category, amount] of reversed
      ? entries.toReversed()
      : entries) {
      await setBudget(user, `Budget for ${category}`, amount);
    }
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    await setBudget(user, 'Project total', 0.6);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onApply.mock.calls[0][0].balance).toBe(0.6);
    expect(onApply.mock.results[0].value.ok).toBe(true);
  }
);

const importedPool = (budget: number): Partial<ProjectionFundingSource> => ({
  balanceAdjustment: 0.001,
  budgets: [
    {
      budget,
      committed: 0.1,
      expenditureCategory: SALARY_CATEGORY,
      spentToDate: 100.2,
    },
  ],
  categoryAdjustments: [],
  projectType: 'Internal',
});

it('reopens an imported pool at the exact whole-cent amount entered', async () => {
  const { onApply, user } = open(false, false, {
    sourceOverrides: {
      ...importedPool(200.3),
      balanceAdjustment: 0,
    },
  });
  const balance = screen.getByLabelText('Planning balance');
  expect(balance).toHaveValue('100.00');
  await user.clear(balance);
  await user.type(balance, '10.21');
  await user.click(screen.getByRole('button', { name: 'Apply' }));

  const result = onApply.mock.results[0].value;
  expect(result.ok).toBe(true);
  expect(buildPlanChanges(result.session.draft).funding[0].total).toMatchObject(
    {
      adjustment: -89.79,
      original: 100,
      revised: 10.21,
    }
  );

  cleanup();
  open(false, false, {
    sourceOverrides: result.session.draft.content.fundingSources[0],
  });
  expect(screen.getByLabelText('Planning balance')).toHaveValue('10.21');
});

it.each(['paste zero', 'reset'])(
  'clears a fractional adjustment on a zero-net imported pool with %s',
  async (action) => {
    const { onApply, ref, user } = open(false, false, {
      sourceOverrides: importedPool(100.3),
    });
    const balance = screen.getByLabelText<HTMLInputElement>('Planning balance');
    expect(balance).toHaveValue('0.001');
    if (action === 'reset') {
      await user.click(
        screen.getByRole('button', { name: 'Reset budget changes' })
      );
    } else {
      await user.click(balance);
      balance.select();
      await user.paste('0.00');
    }
    expect(ref.current?.read().hasChanges).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    const result = onApply.mock.results[0].value;
    expect(result.ok).toBe(true);
    expect(buildPlanChanges(result.session.draft).funding).toEqual([]);
  }
);

it.each([false, true])(
  'preserves the exact fractional adjustment on a date-only edit, undo: %s',
  async (undo) => {
    const { onApply, user } = open(false, false, {
      sourceOverrides: importedPool(100.31),
    });
    const balance = screen.getByLabelText('Planning balance');
    expect(balance).toHaveValue('0.011');
    await user.click(balance);
    if (undo) {
      await user.type(balance, '2');
      expect(balance).toHaveValue('0.0112');
      fireEvent.input(balance, {
        inputType: 'historyUndo',
        target: { value: '0.011' },
      });
    }
    const end = screen.getByLabelText('End date');
    await user.clear(end);
    await user.type(end, '2026-05-31');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    const result = onApply.mock.results[0].value;
    expect(result.ok).toBe(true);
    expect(result.session.draft.content.fundingSources[0]).toMatchObject({
      balanceAdjustment: 0.001,
      endDate: '2026-05-31',
    });
  }
);

it('restores the original planned pool without resetting edited dates', async () => {
  const { onApply, user } = open(false, true);
  expect(screen.getByLabelText('Planning balance')).toHaveValue('1000.00');
  expect(
    screen.getByText(/Initial planned funding: \$750/)
  ).toBeInTheDocument();
  await user.clear(screen.getByLabelText('End date'));
  await user.type(screen.getByLabelText('End date'), '2026-05-31');
  await user.click(
    screen.getByRole('button', { name: 'Reset budget changes' })
  );
  expect(screen.getByLabelText('Planning balance')).toHaveValue('750');
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  const result = onApply.mock.results[0].value;
  expect(result.ok).toBe(true);
  expect(result.session.draft.content.fundingSources[0]).toMatchObject({
    balanceAdjustment: 0,
    endDate: '2026-05-31',
    initialPlannedBalance: 750,
  });
});
it('can switch a new category draft to a general pool without submitting hidden category amounts', async () => {
  const { onApply, user } = open(true);
  await user.type(screen.getByLabelText('Source name'), 'Planned pool');
  await user.type(screen.getByLabelText('Start date'), '2026-01-01');
  await user.selectOptions(screen.getByLabelText('Source type'), 'Categories');
  await setBudget(user, `Budget for ${SALARY_CATEGORY}`, 9000);
  await user.selectOptions(screen.getByLabelText('Source type'), 'GeneralPool');
  await user.type(screen.getByLabelText('Planning balance'), '5000');
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  const result = onApply.mock.results[0].value;
  expect(result.ok).toBe(true);
  expect(result.session.draft.content.fundingSources.at(-1)).toMatchObject({
    budgets: [],
    categoryAdjustments: [],
    initialPlannedBalance: 5000,
    plannedBudgetMode: 'GeneralPool',
  });
});

it('retains an in-progress native date edit across budget edits and reset', async () => {
  const { onApply, user } = open();
  await setBudget(user, `Budget for ${SUPPLIES_CATEGORY}`, -1000);
  await setBudget(user, `Budget for ${SALARY_CATEGORY}`, 1000);
  const start = screen.getByLabelText('Start date');
  fireEvent.input(start, { target: { value: '2025-12-02' } });
  expect(start).toHaveValue('2025-12-02');
  await user.click(
    screen.getByRole('button', { name: 'Reset budget changes' })
  );
  expect(start).toHaveValue('2025-12-02');
  await user.clear(screen.getByLabelText('Source name'));
  await user.type(screen.getByLabelText('Source name'), 'Edited source');
  fireEvent.input(screen.getByLabelText('End date'), {
    target: { value: '2026-05-31' },
  });
  expect(start).toHaveValue('2025-12-02');
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  expect(onApply.mock.calls[0][0]).toMatchObject({
    categoryAdjustments: [],
    endDate: '2026-05-31',
    name: 'Edited source',
    startDate: '2025-12-02',
  });
});

it('explains Internal and Sponsored source types without changing their stored budget modes', async () => {
  const { user } = open(true);
  const select = screen.getByRole('combobox', { name: 'Source type' });
  expect(screen.getByRole('option', { name: 'Internal' })).toHaveValue(
    'GeneralPool'
  );
  expect(screen.getByRole('option', { name: 'Sponsored' })).toHaveValue(
    'Categories'
  );
  await user.hover(screen.getByRole('button', { name: 'About source types' }));
  expect(await screen.findByRole('tooltip')).toHaveTextContent(
    'Internal uses one shared balance for all spending. Sponsored uses separate category budgets, including salary and fringe.'
  );
  await user.keyboard('{Escape}');
  await user.selectOptions(select, 'Categories');
  expect(
    screen.getByRole('region', { name: 'Edit category budget' })
  ).toBeInTheDocument();
});
it('shows the fixed planned source type without offering to change imported finance types', () => {
  const { source } = open(false, true);
  expect(source.plannedBudgetMode).toBe('GeneralPool');
  expect(screen.getByText('Internal')).toBeInTheDocument();
  expect(
    screen.queryByRole('combobox', { name: 'Source type' })
  ).not.toBeInTheDocument();
  cleanup();
  open();
  expect(screen.queryByText('Source type')).not.toBeInTheDocument();
});

it.each([false, true])(
  'preserves focus and pending input when a save replaces the source, general pool: %s',
  async (generalPool) => {
    const { acknowledgeSave, user } = open(false, generalPool);
    const input = screen.getByLabelText(
      generalPool ? 'Planning balance' : 'End date'
    );
    await user.click(input);
    fireEvent.change(input, {
      target: { value: generalPool ? '1234' : '2026-05-31' },
    });
    expect(input).toHaveFocus();
    acknowledgeSave();
    expect(input).toHaveFocus();
    expect(input).toHaveValue(generalPool ? '1234' : '2026-05-31');
  }
);

it('lists every financial category for an existing source, including ones with no budget', () => {
  const { source } = open();
  const unbudgeted =
    createAppointmentLookupsExample().expenditureCategories.filter(
      (category) =>
        !source.budgets.some((row) => row.expenditureCategory === category)
    );
  expect(unbudgeted.length).toBeGreaterThan(0);
  for (const category of unbudgeted) {
    expect(screen.getByLabelText(`Budget for ${category}`)).toHaveValue('0.00');
  }
});
