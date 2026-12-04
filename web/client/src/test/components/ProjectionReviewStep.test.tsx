import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectionReviewStep } from '@/components/projections/ProjectionReviewStep.tsx';
import { createSalaryExample } from '@/test/fixtures/projections.ts';
import { computePiProjection, SUPPLIES_CATEGORY } from '@/lib/piProjection.ts';

afterEach(cleanup);

function example() {
  const draft = createSalaryExample();
  const [short, surplus] = draft.content.fundingSources;
  short.projectNumber = surplus.projectNumber = 'P1';
  short.projectName = surplus.projectName = 'Research';
  short.taskNumber = '1';
  surplus.taskNumber = '2';
  short.budgets[0].budget = short.budgets[0].spentToDate + 50;
  short.expenses = [
    {
      amount: 100,
      description: 'January cost',
      endMonth: null,
      expenditureCategory: SUPPLIES_CATEGORY,
      id: 1,
      kind: 'OneTime',
      startMonth: '2026-01-01',
    },
    {
      amount: -100,
      description: 'February credit',
      endMonth: null,
      expenditureCategory: SUPPLIES_CATEGORY,
      id: 2,
      kind: 'OneTime',
      startMonth: '2026-02-01',
    },
  ];
  const appointment = draft.content.appointments[0];
  appointment.monthlySalary = 0;
  appointment.allocations = [
    { endDate: null, fundingSourceId: short.id, percent: 0.5, startDate: null },
  ];
  draft.content.appointments.push({
    ...structuredClone(appointment),
    allocations: [
      {
        endDate: null,
        fundingSourceId: short.id,
        percent: 1.25,
        startDate: null,
      },
    ],
    id: 102,
    name: 'Blair Example',
  });
  return draft;
}

function show(draft = example()) {
  render(
    <ProjectionReviewStep
      disabled={false}
      draft={draft}
      name={draft.name}
      notes=""
      onEditStep={vi.fn()}
      onNotesChange={vi.fn()}
      results={computePiProjection(draft)}
    />
  );
  return userEvent.setup();
}

const largeExpensesCard = () =>
  screen
    .getByRole('button', { name: 'Edit large expenses' })
    .closest('div.flex-col')!;

describe('minimal setup review', () => {
  it('shows only large one-time expenses, not projected day-to-day spending', () => {
    const draft = createSalaryExample();
    draft.content.appointments = [];
    draft.content.historyMonths = 3;
    const source = draft.content.fundingSources[0];
    draft.content.fundingSources = [source];
    source.expenses = [];
    source.capturedAt = '2026-01-31T12:00:00Z';
    source.endDate = null;
    source.actuals = [
      {
        amount: 300,
        expenditureCategory: SUPPLIES_CATEGORY,
        month: '2025-12-01',
      },
    ];
    source.runRates = [
      {
        expenditureCategory: SUPPLIES_CATEGORY,
        historyMonths: 3,
        monthlyAmount: 100,
      },
    ];
    show(draft);
    expect(largeExpensesCard()).toHaveTextContent('$0');
    expect(largeExpensesCard()).toHaveTextContent('None added');
    cleanup();
    source.expenses = [
      {
        amount: 5000,
        description: 'Freezer',
        endMonth: null,
        expenditureCategory: SUPPLIES_CATEGORY,
        id: 1,
        kind: 'OneTime',
        startMonth: '2026-03-01',
      },
    ];
    show(draft);
    expect(largeExpensesCard()).toHaveTextContent('$5,000');
    expect(largeExpensesCard()).toHaveTextContent('1 planned expense');
  });

  it('includes category shortfalls in setup review when the combined balance stays positive', () => {
    const draft = example();
    draft.content.appointments = [];
    draft.content.fundingSources[0].projectType = 'Sponsored';
    const budget = draft.content.fundingSources[0].budgets[0];
    budget.budget = budget.spentToDate + 1000;
    show(draft);
    expect(
      screen.getByRole('region', { name: 'Items to review' })
    ).toHaveTextContent(
      '1 funding source has category budget shortfalls, first in Jan 2026.'
    );
    expect(screen.getByLabelText('Outlook totals')).toHaveTextContent(
      '$17,000'
    );
    expect(
      screen.queryByText(/funding source falls below zero/)
    ).not.toBeInTheDocument();
  });

  it('keeps recovered task shortfalls and staffing issues visible with source details collapsed', async () => {
    const user = show();
    const totals = screen.getByLabelText('Outlook totals');
    expect(totals).toHaveTextContent('$16,050');
    const issues = screen.getByRole('region', { name: 'Items to review' });
    expect(issues).toHaveTextContent(
      '1 funding source falls below zero, first in Jan 2026.'
    );
    expect(issues).toHaveTextContent(
      '1 position is not fully assigned to funding.'
    );
    expect(issues).toHaveTextContent('1 position has overlapping funding.');
    expect(issues).toHaveTextContent('You can create this plan');
    expect(screen.getByRole('table')).not.toBeVisible();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    await user.click(screen.getByText('Funding source details (2)'));
    const table = screen.getByRole('table', {
      name: 'Funding source balances at Dec 2026',
    });
    const shortfall = within(table)
      .getByText('Project A · Task 1')
      .closest('tr')!;
    expect(shortfall).toHaveTextContent(
      'First shortfall Jan 2026. Recovers by plan end.'
    );
    expect(shortfall).toHaveTextContent('$50');
  });

  it('distinguishes future funding from sources with no financial data without inventing zero balances', async () => {
    const draft = example();
    draft.content.appointments = [];
    const [future, empty] = draft.content.fundingSources;
    future.startDate = '2028-01-01';
    future.endDate = null;
    future.expenses = [];
    empty.actuals = [];
    empty.budgets = [];
    const user = show(draft);
    expect(
      screen.queryByRole('region', { name: 'Items to review' })
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Outlook totals')).toHaveTextContent(
      'No contribution in this period'
    );
    await user.click(screen.getByText('Funding source details (2)'));
    const table = screen.getByRole('table');
    const futureRow = within(table)
      .getByText('Project A · Task 1')
      .closest('tr')!;
    const emptyRow = within(table)
      .getByText('Project B · Task 2')
      .closest('tr')!;
    expect(futureRow).toHaveTextContent('Outside forecast period');
    expect(emptyRow).toHaveTextContent('No forecast data in this period');
    for (const row of [futureRow, emptyRow]) {
      expect(row).toHaveTextContent('Not included');
      expect(row).not.toHaveTextContent('$0');
    }
  });
});
