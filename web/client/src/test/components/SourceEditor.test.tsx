import { chooseDate } from '@/test/helpers/datePicker.ts';
import { createRef } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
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
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  FRINGE_CATEGORY,
  SALARY_CATEGORY,
  SUPPLIES_CATEGORY,
} from '@/lib/piProjection.ts';
import { projectionLookupsQueryOptions } from '@/queries/projections.ts';
import {
  createSalaryExample,
  createAppointmentLookupsExample,
} from '@/test/fixtures/projections.ts';

afterEach(cleanup);
function open(
  planned = false,
  existingPool = false,
  extraCategories: string[] = []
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
  await chooseDate(user, 'End date', '2026-05-31');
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
  await chooseDate(user, 'Start date', '2026-01-01');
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
    const { onApply, user } = open(true, false, [category]);
    await user.type(screen.getByLabelText('Source name'), 'Planned award');
    await chooseDate(user, 'Start date', '2026-01-01');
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
    await chooseDate(user, 'Start date', '2026-01-01');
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

it('restores the original planned pool without resetting edited dates', async () => {
  const { onApply, user } = open(false, true);
  expect(
    screen.getByText(/Initial planned funding: \$750/)
  ).toBeInTheDocument();
  await chooseDate(user, 'End date', '2026-05-31');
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
  await chooseDate(user, 'Start date', '2026-01-01');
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

it('retains selected dates across budget edits and reset', async () => {
  const { onApply, user } = open();
  await setBudget(user, `Budget for ${SUPPLIES_CATEGORY}`, -1000);
  await setBudget(user, `Budget for ${SALARY_CATEGORY}`, 1000);
  const start = screen.getByLabelText('Start date');
  await chooseDate(user, 'Start date', '2025-12-02');
  expect(start).toHaveValue('2025-12-02');
  await user.click(
    screen.getByRole('button', { name: 'Reset budget changes' })
  );
  expect(start).toHaveValue('2025-12-02');
  await user.clear(screen.getByLabelText('Source name'));
  await user.type(screen.getByLabelText('Source name'), 'Edited source');
  await chooseDate(user, 'End date', '2026-05-31');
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
    if (generalPool) {
      await user.click(input);
      fireEvent.change(input, { target: { value: '1234' } });
    } else {
      await chooseDate(user, 'End date', '2026-05-31');
    }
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

it('shows budget changes from the original amounts and clears them on reset', async () => {
  const { user } = open();
  const salary = screen.getByLabelText(`Budget for ${SALARY_CATEGORY}`);
  const supplies = screen.getByLabelText(`Budget for ${SUPPLIES_CATEGORY}`);
  const total = screen
    .getByRole('rowheader', { name: 'Categories total' })
    .closest('tr')!;
  expect(salary).toHaveAccessibleDescription(
    'Increase from original budget: +$500'
  );
  expect(supplies).not.toHaveAttribute('aria-describedby');

  await setBudget(user, `Budget for ${SUPPLIES_CATEGORY}`, -1000.25);
  expect(supplies).toHaveAccessibleDescription(
    'Decrease from original budget: ($1,000.25)'
  );
  expect(within(total).getByText('($500.25)')).toBeInTheDocument();

  await setBudget(user, `Budget for ${SALARY_CATEGORY}`, 1000.25);
  expect(salary).toHaveAccessibleDescription(
    'Increase from original budget: +$1,500.25'
  );
  expect(within(total).getByText('+$500')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();

  await user.clear(supplies);
  await user.type(supplies, '1.125');
  expect(supplies).not.toHaveAttribute('aria-describedby');
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();

  await user.click(
    screen.getByRole('button', { name: 'Reset budget changes' })
  );
  expect(
    screen.getByLabelText(`Budget for ${SALARY_CATEGORY}`)
  ).not.toHaveAttribute('aria-describedby');
  expect(
    screen.getByLabelText(`Budget for ${SUPPLIES_CATEGORY}`)
  ).not.toHaveAttribute('aria-describedby');
  expect(screen.queryByText(/from original budget:/)).not.toBeInTheDocument();
});
