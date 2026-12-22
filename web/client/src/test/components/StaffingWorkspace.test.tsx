import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { chooseDate } from '@/test/helpers/datePicker.ts';
import { createSalaryExample } from '@/test/fixtures/projections.ts';
import { createProjectionWorkspaceHarness } from '@/test/helpers/projectionWorkspace.tsx';
import { staffingPeriods } from '@/lib/projectionAllocations.ts';
import { AppointmentFundingCharts } from '@/components/projections/staffing/AppointmentFundingCharts.tsx';
import {
  appointmentName,
  coverageText,
  eligibleShares,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
import {
  computePiProjection,
  FEE_REMISSION_CATEGORY,
  FRINGE_CATEGORY,
  SALARY_CATEGORY,
  SUPPLIES_CATEGORY,
} from '@/lib/piProjection.ts';

const histories: ReturnType<typeof createMemoryHistory>[] = [];
afterEach(() => {
  cleanup();
  for (const history of histories) {
    history.destroy();
  }
  histories.length = 0;
});
function setup(plan = createSalaryExample(), search = '') {
  const history = createMemoryHistory({
    initialEntries: ['/projections/TEST-PI/1?section=staffing' + search],
  });
  histories.push(history);
  const workspace = createProjectionWorkspaceHarness({ history, plan });
  render(<RouterProvider router={workspace.router} />);
  return { read: workspace.read, user: userEvent.setup() };
}
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const forecast = { endDate: '2026-12-31', startDate: '2026-01-01' };

describe('staffing appointment workspace', () => {
  it.each([
    '',
    'option1',
    'guided',
    'calendar',
    'worksheet',
    'paint',
    'choices',
    'blocks',
    'board',
    'scenario',
    'ask',
    'desk',
    'review',
    'cards',
  ])(
    'uses the appointment workspace for staffing links with legacy view %s',
    async (view) => {
      setup(createSalaryExample(), view ? '&staffingView=' + view : '');
      expect(
        await screen.findByRole('group', { name: 'Choose appointment' })
      ).toBeVisible();
      expect(
        screen.queryByRole('group', { name: 'Staffing views' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Current' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Option 1' })
      ).not.toBeInTheDocument();
      expect(
        await button(/^50% Project A, edit funding for Alex Example/)
      ).toBeVisible();
      expect(
        await button(/^Edit distribution for Alex Example,/)
      ).toBeVisible();
    }
  );

  it('shows all distributions, collapses them independently and together, and opens the correct distribution modal', async () => {
    const plan = createSalaryExample();
    const first = plan.content.appointments[0];
    first.allocations = [{ ...first.allocations[0], percent: 1 }];
    plan.content.appointments.push({
      ...structuredClone(first),
      id: 102,
      name: 'Jordan Example',
      positionNumber: 'EXAMPLE-102',
    });
    plan.content.lastAppointmentId = 102;
    const { read, user } = setup(plan);
    const sidebar = within(
      await screen.findByRole('group', { name: 'Choose appointment' })
    );
    const all = sidebar.getByRole('button', { name: 'All appointments' });
    await user.click(all);
    const overview = within(
      screen.getByRole('region', { name: 'All appointment funding' })
    );
    expect(all).toHaveAttribute('aria-pressed', 'true');
    expect(
      overview.getByRole('region', { name: 'Alex Example monthly funding' })
    ).toBeVisible();
    expect(
      overview.getByRole('region', { name: 'Jordan Example monthly funding' })
    ).toBeVisible();
    const alex = overview.getByRole('button', {
      name: 'Funding distribution for Alex Example',
    });
    const jordan = overview.getByRole('button', {
      name: 'Funding distribution for Jordan Example',
    });
    await user.click(alex);
    expect(alex).toHaveAttribute('aria-expanded', 'false');
    expect(jordan).toHaveAttribute('aria-expanded', 'true');
    expect(
      overview.queryByRole('region', { name: 'Alex Example monthly funding' })
    ).not.toBeInTheDocument();
    await user.click(overview.getByRole('button', { name: 'Expand all' }));
    expect(alex).toHaveAttribute('aria-expanded', 'true');
    await user.click(overview.getByRole('button', { name: 'Collapse all' }));
    expect(alex).toHaveAttribute('aria-expanded', 'false');
    expect(jordan).toHaveAttribute('aria-expanded', 'false');
    await user.click(overview.getByRole('button', { name: 'Expand all' }));
    const edit = overview.getByRole('button', {
      name: /^Edit distribution for Jordan Example,/,
    });
    expect(edit).toHaveAttribute('aria-haspopup', 'dialog');
    await user.click(edit);
    const dialog = within(
      screen.getByRole('dialog', { name: 'Jordan Example funding' })
    );
    expect(
      dialog.getByRole('button', { name: 'Specific dates', pressed: true })
    ).toBeVisible();
    expect(read().pendingEditor).toMatchObject({ appointmentId: 102 });
    await user.selectOptions(
      dialog.getByLabelText('Funding source 1'),
      'outside'
    );
    await user.click(dialog.getByRole('button', { name: 'Replace 6 months' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(edit).toHaveFocus();
    expect(read().draft.content.appointments[0].allocations).toEqual(
      first.allocations
    );
    expect(read().draft.content.appointments[1].allocations).toEqual([
      { ...first.allocations[0], fundingSourceId: null },
    ]);
    expect(all).toHaveAttribute('aria-pressed', 'true');
    await user.click(sidebar.getByRole('button', { name: /Alex Example/ }));
    expect(
      screen.queryByRole('region', { name: 'All appointment funding' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /^Project A monthly balances/ })
    ).toBeVisible();
    expect(read().dirty).toBe(true);
  });
  it('shows only the selected appointment’s funding bars, alerts and source graphs while keeping full-plan balances', async () => {
    const plan = createSalaryExample();
    const first = plan.content.appointments[0];
    first.allocations = [{ ...first.allocations[0], percent: 1 }];
    plan.content.appointments.push({
      ...structuredClone(first),
      allocations: [{ ...first.allocations[0], fundingSourceId: 2 }],
      id: 102,
      name: 'Jordan Example',
      positionNumber: 'EXAMPLE-102',
    });
    plan.content.lastAppointmentId = 102;
    plan.content.appointments.push({
      ...structuredClone(first),
      id: 103,
      name: 'Sam Example',
      positionNumber: 'EXAMPLE-103',
    });
    plan.content.lastAppointmentId = 103;
    const { user } = setup(plan);
    await screen.findByRole('region', { name: 'Alex Example monthly funding' });
    const sidebar = within(
      screen.getByRole('group', { name: 'Choose appointment' })
    );
    const alexGraph = screen.getByRole('img', {
      name: /^Project A monthly balances/,
    });
    const balances = alexGraph.getAttribute('aria-label');
    expect(balances).toContain('Jun 2026 -$40,000');
    const source = within(
      screen.getByRole('region', { name: 'Funding source graphs' })
    ).getByRole('button', { name: 'Project A' });
    await user.hover(source);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Funding source: Project A'
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('img', { name: /^Project B monthly balances/ })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Alex Example monthly funding' })
    ).toBeVisible();
    expect(
      within(
        screen.getByRole('region', { name: 'Alex Example alerts' })
      ).getByRole('heading', { name: '1 alert' })
    ).toBeVisible();
    await user.click(sidebar.getByRole('button', { name: /Jordan Example/ }));
    expect(
      screen.getByRole('region', { name: 'Jordan Example monthly funding' })
    ).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Alex Example monthly funding' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: /^Project B monthly balances/ })
    ).toBeVisible();
    expect(
      screen.queryByRole('img', { name: /^Project A monthly balances/ })
    ).not.toBeInTheDocument();
    await user.click(sidebar.getByRole('button', { name: /Alex Example/ }));
    expect(
      screen.getByRole('img', { name: /^Project A monthly balances/ })
    ).toHaveAttribute('aria-label', balances);
  });
  it('aligns source trends and forecast totals under shared column headings', async () => {
    const plan = createSalaryExample();
    const item = plan.content.appointments[0];
    Object.assign(item, {
      cbrRate: 0.2,
      feeRemissionMonthly: 10,
      fte: 1,
      monthlySalary: 100,
    });
    plan.content.appointments.push({
      ...structuredClone(item),
      allocations: [item.allocations[0]],
      id: 102,
      name: 'Jordan Example',
      positionNumber: 'EXAMPLE-102',
    });
    plan.content.lastAppointmentId = 102;
    const [sponsored, internal] = plan.content.fundingSources;
    sponsored.projectType = 'Sponsored';
    sponsored.actuals = [];
    sponsored.balanceAdjustment = 500;
    sponsored.budgets = [
      [SALARY_CATEGORY, 1000],
      [FRINGE_CATEGORY, 200],
      [SUPPLIES_CATEGORY, 800],
      [FEE_REMISSION_CATEGORY, 100],
    ].map(([expenditureCategory, budget]) => ({
      budget: Number(budget),
      committed: 0,
      expenditureCategory: String(expenditureCategory),
      spentToDate: 0,
    }));
    sponsored.expenses = [100, -20].map((amount, index) => ({
      amount,
      description: 'Supplies adjustment',
      endMonth: null,
      expenditureCategory: SUPPLIES_CATEGORY,
      id: index + 1,
      kind: 'OneTime',
      startMonth: `2026-0${index + 2}-01`,
    }));
    internal.projectType = 'Internal';
    setup(plan);
    const graphs = within(
      await screen.findByRole('region', { name: 'Funding source graphs' })
    );
    expect(graphs.queryByText(/^Forecast ends/)).not.toBeInTheDocument();
    const table = within(
      graphs.getByRole('table', { name: 'Funding sources' })
    );
    expect(
      table.getAllByRole('columnheader').map((cell) => cell.textContent)
    ).toEqual([
      'Source',
      'Project balance trend',
      'Project total',
      'Personnel total',
    ]);
    const source = within(table.getByRole('row', { name: /^Project A/ }));
    const shared = within(table.getByRole('row', { name: /^Project B/ }));
    expect(
      graphs.queryByRole('group', { name: 'Funding source balance type' })
    ).not.toBeInTheDocument();
    expect(source.getByRole('rowheader')).toHaveTextContent(
      'Ends Jun 30, 2026'
    );
    const [trend, project, personnel] = source.getAllByRole('cell');
    expect(within(trend).getByRole('img')).toHaveAccessibleName(/Jun 2026/);
    expect(within(project).getByText('Project total')).toBeInTheDocument();
    expect(within(personnel).getByText('Personnel total')).toBeInTheDocument();
    expect(within(personnel).getByText('$480')).toBeVisible();
    expect(source.queryByText('Jan')).not.toBeInTheDocument();
    expect(shared.getAllByText('$15,610', { exact: true })).toHaveLength(2);
  });

  it('shows personnel shortfalls with the personnel total', async () => {
    const plan = createSalaryExample();
    const source = plan.content.fundingSources[0];
    source.projectType = 'Sponsored';
    source.budgets.push({
      budget: 1000,
      committed: 0,
      expenditureCategory: SUPPLIES_CATEGORY,
      spentToDate: 0,
    });
    source.budgets[0].budget = 2500;
    setup(plan);
    const graphs = within(
      await screen.findByRole('region', { name: 'Funding source graphs' })
    );
    const row = within(graphs.getByRole('row', { name: /^Project A/ }));
    expect(row.getByRole('rowheader')).toHaveTextContent(
      'Salary short in Jan 2026'
    );
    const personnel = row.getAllByRole('cell')[2];
    expect(within(personnel).getByText('-$15,000')).toHaveClass('text-error');
  });

  it('keeps matching partial gaps separate for in-plan funding and edits only the selected split', async () => {
    const plan = createSalaryExample();
    const item = plan.content.appointments[0];
    const [a, b] = item.allocations;
    item.allocations = [
      { ...a, endDate: '2026-01-31', percent: 0.6 },
      { ...a, endDate: '2026-02-14', percent: 0.6, startDate: '2026-02-01' },
      { ...a, endDate: '2026-03-31', percent: 0.2, startDate: '2026-02-15' },
      { ...b, endDate: '2026-03-31', percent: 0.4, startDate: '2026-02-15' },
      { ...b, percent: 0.6, startDate: '2026-04-01' },
    ];
    const { read, user } = setup(plan);
    const timeline = within(
      await screen.findByRole('region', {
        name: 'Alex Example monthly funding',
      })
    );
    const open = timeline.getAllByRole('button', { name: /^40% Open time/ });
    expect(open).toHaveLength(4);
    expect(open[0]).toHaveAccessibleName(/Jan 1.*31/);
    expect(open[1]).toHaveAccessibleName(/Feb 1.*14/);
    expect(open[2]).toHaveAccessibleName(/Feb 15.*Mar 31/);
    expect(open[3]).toHaveAccessibleName(/Apr 1.*Jun 30/);
    await user.hover(open[2]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Alex Example funding timeline' })
    ).toHaveAccessibleDescription(
      'Select any bar to open the editor with all funds for that date range.'
    );
    await user.click(open[2]);
    const editor = within(
      screen.getByRole('dialog', { name: 'Alex Example funding' })
    );
    expect(editor.getByLabelText('Start date')).toHaveValue('2026-02-15');
    expect(editor.getByLabelText('End date')).toHaveValue('2026-03-31');
    expect(editor.getByLabelText('Funding source 1')).toHaveValue('1');
    expect(editor.getByLabelText('Funding source 2')).toHaveValue('2');
    await user.click(editor.getByRole('button', { name: 'Add allocation' }));
    expect(editor.getByLabelText('Appointment share 3 (%)')).toHaveValue('40');
    await user.selectOptions(
      editor.getByLabelText('Funding source 3'),
      'outside'
    );
    await user.click(
      editor.getByRole('button', { name: 'Replace selected dates' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      timeline.getAllByRole('button', { name: /^40% Open time/ })
    ).toHaveLength(3);
    const updated = read().draft.content.appointments[0].allocations;
    expect(updated).toHaveLength(item.allocations.length + 1);
    expect(updated).toEqual(
      expect.arrayContaining([
        ...item.allocations,
        {
          ...item.allocations[3],
          fundingSourceId: null,
          percent: expect.closeTo(0.4, 12),
        },
      ])
    );
  });

  it('merges matching outside and open splits into a single editable date range', async () => {
    const plan = createSalaryExample();
    const item = plan.content.appointments[0];
    const outside = { ...item.allocations[0], fundingSourceId: null };
    item.allocations = [
      { ...outside, endDate: '2026-01-31', percent: 1 },
      { ...outside, endDate: '2026-02-28', startDate: '2026-02-01' },
      { ...outside, endDate: '2026-02-28', startDate: '2026-02-01' },
      {
        ...outside,
        endDate: '2026-04-30',
        percent: 0.65,
        startDate: '2026-04-01',
      },
      {
        ...outside,
        endDate: '2026-05-31',
        percent: 0.65,
        startDate: '2026-05-01',
      },
      { ...outside, percent: 1, startDate: '2026-06-01' },
    ];
    const { read, user } = setup(plan);
    const timeline = within(
      await screen.findByRole('region', {
        name: 'Alex Example monthly funding',
      })
    );
    const full = timeline.getAllByRole('button', {
      name: /^100% Outside this plan/,
    });
    expect(full).toHaveLength(2);
    expect(full[0]).toHaveAccessibleName(/Jan 1.*Feb 28/);
    expect(full[1]).toHaveAccessibleName(/Jun 1.*30/);
    expect(
      timeline.getByRole('button', { name: /^100% Open time/ })
    ).toHaveAccessibleName(/Mar 1.*31/);
    const outsideBar = timeline.getByRole('button', {
      name: /^65% Outside this plan/,
    });
    const openBar = timeline.getByRole('button', { name: /^35% Open time/ });
    for (const bar of [outsideBar, openBar]) {
      expect(bar).toHaveAccessibleName(/Apr 1.*May 31/);
      await user.click(bar);
      expect(screen.getByLabelText('Start date')).toHaveValue('2026-04-01');
      expect(screen.getByLabelText('End date')).toHaveValue('2026-05-31');
      expect(screen.getByLabelText('Funding source 1')).toHaveValue('outside');
      expect(screen.getByLabelText('Appointment share 1 (%)')).toHaveValue(
        '65'
      );
      await user.click(await button('Add allocation'));
      expect(screen.getByLabelText('Appointment share 2 (%)')).toHaveValue(
        '35'
      );
      await user.click(await button('Cancel'));
    }
    await user.click(full[0]);
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-02-28');
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('outside');
    expect(screen.getByLabelText('Appointment share 1 (%)')).toHaveValue('100');
    await user.click(await button('Replace 2 months'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      item.allocations
    );
    expect(read().dirty).toBe(false);
  });

  it('breaks an outside/open block when the percentage changes or an in-plan source becomes active', async () => {
    const plan = createSalaryExample();
    const [source] = plan.content.appointments[0].allocations;
    const outside = { ...source, fundingSourceId: null, percent: 0.65 };
    plan.content.appointments[0].allocations = [
      { ...outside, endDate: '2026-01-31' },
      {
        ...outside,
        endDate: '2026-02-28',
        percent: 0.6,
        startDate: '2026-02-01',
      },
      { ...outside, endDate: '2026-03-31', startDate: '2026-03-01' },
      {
        ...source,
        endDate: '2026-04-30',
        percent: 0.65,
        startDate: '2026-04-01',
      },
      { ...outside, startDate: '2026-05-01' },
    ];
    setup(plan);
    const timeline = within(
      await screen.findByRole('region', {
        name: 'Alex Example monthly funding',
      })
    );
    expect(
      timeline.getAllByRole('button', { name: /^65% Outside this plan/ })
    ).toHaveLength(3);
    expect(
      timeline.getByRole('button', { name: /^40% Open time/ })
    ).toHaveAccessibleName(/Feb 1.*28/);
    expect(
      timeline.getAllByRole('button', { name: /^35% Open time/ })
    ).toHaveLength(4);
  });

  it('joins fully open periods across expired allocations but breaks the bar at funded dates and different percentages', async () => {
    const plan = createSalaryExample();
    const [a, b] = plan.content.appointments[0].allocations;
    plan.content.fundingSources[0].endDate = '2025-12-31';
    plan.content.appointments[0].allocations = [
      { ...a, endDate: '2026-01-18' },
      { ...b, endDate: '2026-03-01', percent: 1, startDate: '2026-03-01' },
      { ...b, endDate: '2026-05-14', startDate: '2026-04-01' },
      { ...b, percent: 0.6, startDate: '2026-05-15' },
    ];
    const { user } = setup(plan);
    await user.click(await button('All appointments'));
    const timeline = within(
      screen.getByRole('region', { name: 'Alex Example monthly funding' })
    );
    const gaps = timeline.getAllByRole('button', { name: /% Open time/ });
    expect(gaps).toHaveLength(4);
    expect(gaps[0]).toHaveAccessibleName(/^100% Open time.*Jan 1.*Feb 28/);
    expect(gaps[1]).toHaveAccessibleName(/^100% Open time.*Mar 2.*31/);
    expect(gaps[2]).toHaveAccessibleName(/^50% Open time.*Apr 1.*May 14/);
    expect(gaps[3]).toHaveAccessibleName(/^40% Open time.*May 15.*Jun 30/);
    const edits = timeline.getAllByRole('button', {
      name: /^Edit distribution for Alex Example,/,
    });
    expect(edits).toHaveLength(5);
    expect(edits[0]).toHaveAccessibleName(/Jan 1.*Feb 28/);
    expect(edits[1]).toHaveAccessibleName(/Mar 1, 2026/);
    expect(edits[2]).toHaveAccessibleName(/Mar 2.*31/);
    expect(edits[3]).toHaveAccessibleName(/Apr 1.*May 14/);
    expect(edits[4]).toHaveAccessibleName(/May 15.*Jun 30/);
    await user.click(edits[0]);
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-02-28');
    expect(screen.queryByLabelText('Funding source 1')).not.toBeInTheDocument();
  });

  it('keeps dated edit and warning controls outside adjacent one-day bars', async () => {
    const { appointments, fundingSources } = createSalaryExample().content;
    const appointment = appointments[0];
    const dates = ['2026-01-01', '2026-01-02'];
    appointment.allocations = dates.map((date) => ({
      endDate: date,
      fundingSourceId: 1,
      percent: 1,
      startDate: date,
    }));
    const range = { endDate: dates[1], startDate: dates[0] };
    const periods = staffingPeriods(appointment, fundingSources, range);
    const edited: typeof periods = [];
    const user = userEvent.setup();
    render(
      <AppointmentFundingCharts
        appointment={appointment}
        chartMonths={['2026-01']}
        endDate={range.endDate}
        name={appointment.name}
        onEditDistribution={(_, period) => edited.push(period)}
        periods={periods}
        sourceBalances={
          new Map([
            [1, { basis: 'general', categories: [], months: new Map() }],
          ])
        }
        sources={fundingSources}
      />
    );
    expect(screen.getByText('No balance in this forecast')).toBeVisible();
    for (const day of [1, 2]) {
      const label = 'Jan ' + day + ', 2026';
      const edit = await button('Edit distribution for Alex Example, ' + label);
      const warning = await button('Funding warning for Project A, ' + label);
      expect(edit).toHaveTextContent(label);
      expect(edit.getAttribute('aria-label')).toContain(edit.textContent);
      expect(warning.closest('[role="group"]')).toBeNull();
      await user.hover(warning);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'No balance for this period · ' + label
      );
      await user.keyboard('{Escape}');
      await user.click(edit);
    }
    expect(edited).toEqual(periods);
  });

  it('keeps warnings independent and opens the selected period for keyboard and pointer edits', async () => {
    const plan = createSalaryExample();
    const item = plan.content.appointments[0];
    item.allocations = [{ ...item.allocations[0], percent: 1 }];
    const { read, user } = setup(plan);
    const timeline = within(
      await screen.findByRole('region', {
        name: 'Alex Example monthly funding',
      })
    );
    const bars = timeline.getAllByRole('group');
    expect(bars[0]).toHaveAccessibleName(/100% Project A/);
    const warning = timeline.getByRole('button', {
      name: /^Funding warning for Project A,/,
    });
    expect(
      screen.getByRole('button', {
        name: /^Edit distribution for Alex Example,/,
      })
    ).toHaveAttribute('aria-haspopup', 'dialog');
    await user.hover(warning);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Project A · Budget rules unknown');
    expect(tooltip).toHaveTextContent(/Jan 1.*Jun 30.*2026/);
    expect(timeline.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.unhover(warning);
    await user.click(warning);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Budget rules unknown'
    );
    await user.keyboard('{Escape}');
    await user.tab();
    await user.tab({ shift: true });
    expect(warning).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Budget rules unknown'
    );
    await user.keyboard('{Escape}');
    expect(read().dirty).toBe(false);
    const edit = timeline.getByRole('button', {
      name: /^100% Project A, edit funding for Alex Example, Jan 1.*Jun 30.*2026/,
    });
    expect(edit).toHaveAttribute('aria-haspopup', 'dialog');
    await user.hover(edit);
    await expect(
      screen.findByRole('tooltip', {}, { timeout: 250 })
    ).rejects.toThrow();
    await user.unhover(edit);
    await user.tab({ shift: true });
    expect(edit).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      /100% Project A.*Jan 1.*Jun 30.*Select to edit funding/
    );
    const graph = screen.getByRole('img', {
      name: /^Project A monthly balances/,
    });
    const originalGraph = graph.getAttribute('aria-label');
    await user.keyboard('{Enter}');
    const editor = () =>
      within(screen.getByRole('dialog', { name: 'Alex Example funding' }));
    expect(
      editor().getByRole('button', {
        name: 'Specific dates',
        pressed: true,
      })
    ).toBeVisible();
    expect(editor().getByLabelText('Start date')).toHaveFocus();
    expect(editor().getByLabelText('Start date')).toHaveValue('2026-01-01');
    expect(editor().getByLabelText('End date')).toHaveValue('2026-06-30');
    await user.selectOptions(editor().getByLabelText('Funding source 1'), '2');
    expect(read().pendingEditor).toMatchObject({
      appointmentId: item.id,
      hasChanges: true,
      kind: 'allocation',
    });
    expect(read().dirty).toBe(false);
    expect(graph).toHaveAttribute('aria-label', originalGraph);
    fireEvent.change(editor().getByLabelText('Appointment share 1 (%)'), {
      target: { value: '125' },
    });
    expect(
      editor().getByRole('button', { name: 'Replace 6 months' })
    ).toBeDisabled();
    await user.click(editor().getByRole('button', { name: 'Cancel' }));
    expect(edit).toHaveFocus();
    expect(read().draft.content.appointments[0].allocations).toEqual(
      item.allocations
    );
    expect(read().dirty).toBe(false);
    expect(read().pendingEditor).toBeNull();
    await user.click(edit);
    expect(editor().getByLabelText('Appointment share 1 (%)')).toHaveValue(
      '100'
    );
    await chooseDate(user, 'Start date', '2026-03-01');
    await chooseDate(user, 'End date', '2026-03-31');
    await user.selectOptions(editor().getByLabelText('Funding source 1'), '2');
    await user.click(editor().getByRole('button', { name: 'Replace 1 month' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      timeline.getByRole('button', { name: /^100% Open time.*Jan 1.*Feb 28/ })
    ).toHaveFocus();
    expect(read().dirty).toBe(true);
    expect(
      staffingPeriods(
        read().draft.content.appointments[0],
        plan.content.fundingSources,
        forecast
      ).map((period) => [
        period.startDate,
        period.endDate,
        period.shares.map((share) => share.fundingSourceId),
      ])
    ).toEqual([
      ['2026-01-01', '2026-02-28', []],
      ['2026-03-01', '2026-03-31', [2]],
      ['2026-04-01', '2026-06-30', []],
    ]);
    expect(
      timeline.getAllByRole('button', { name: /^100% Open time/ })
    ).toHaveLength(2);
    expect(
      screen.getByRole('img', { name: /^Project B monthly balances/ })
    ).toBeVisible();
    await user.click(timeline.getByRole('button', { name: /^100% Project B/ }));
    await user.click(
      editor().getByRole('button', { name: 'Entire appointment' })
    );
    await user.selectOptions(
      editor().getByLabelText('Funding source 1'),
      'outside'
    );
    await user.click(
      editor().getByRole('button', { name: 'Replace entire appointment' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.queryByRole('region', { name: 'Funding source graphs' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/No in-plan funding sources are assigned/)
    ).toBeVisible();
    expect(read().draft.content.appointments[0].allocations).toEqual([
      { endDate: null, fundingSourceId: null, percent: 1, startDate: null },
    ]);
  });

  it.each([
    ['2026-01-15', '2026-06-14'],
    [null, null],
  ])(
    'uses the visible appointment and source boundaries for dates %s to %s',
    async (startDate, endDate) => {
      const plan = createSalaryExample();
      const appointment = plan.content.appointments[0];
      appointment.startDate = startDate;
      appointment.endDate = endDate;
      appointment.allocations = [
        { endDate, fundingSourceId: 1, percent: 1 / 3, startDate },
      ];
      const { read, user } = setup(plan);
      const edit = await button(
        /^33.33% Project A, edit funding for Alex Example/
      );
      await user.click(edit);
      const dialog = within(
        screen.getByRole('dialog', { name: 'Alex Example funding' })
      );
      expect(dialog.getByLabelText('Start date')).toHaveValue(
        startDate ?? '2026-01-01'
      );
      expect(dialog.getByLabelText('End date')).toHaveValue(
        endDate ?? '2026-06-30'
      );
      expect(dialog.getByLabelText('Appointment share 1 (%)')).toHaveValue(
        '33.3333333333'
      );
      await user.click(dialog.getByRole('button', { name: /^Replace / }));
      await waitFor(() => expect(edit).toHaveFocus());
      expect(read().draft.content.appointments[0].allocations).toEqual(
        appointment.allocations
      );
      expect(read().dirty).toBe(false);
    }
  );

  it.each([
    ['2027-07-15', '2027-12-31'],
    ['2025-01-01', '2025-12-15'],
  ])(
    'shows no editable bars outside the forecast (%s to %s)',
    async (startDate, endDate) => {
      const plan = createSalaryExample();
      Object.assign(plan.content.appointments[0], { endDate, startDate });
      setup(plan);
      const timeline = within(
        await screen.findByRole('region', {
          name: 'Alex Example monthly funding',
        })
      );
      expect(
        timeline.getByText('Appointment is outside the forecast period.')
      ).toBeVisible();
      expect(timeline.queryByRole('button')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', {
          name: /^Edit distribution for Alex Example,/,
        })
      ).not.toBeInTheDocument();
    }
  );

  it('distinguishes matching names and titles without position numbers', () => {
    const plan = createSalaryExample();
    const first = plan.content.appointments[0];
    first.positionNumber = null;
    const second = { ...first, id: 102 };
    plan.content.appointments.push(second);
    expect(appointmentName(plan, first)).toContain('Appointment 101');
    expect(appointmentName(plan, second)).toContain('Appointment 102');
  });

  it('keeps appointments for the same person distinct and retains selection when editing appointment details', async () => {
    const plan = createSalaryExample();
    const item = plan.content.appointments[0];
    plan.content.appointments.push({
      ...structuredClone(item),
      allocations: [],
      id: 102,
      positionNumber: 'SECOND-POSITION',
      title: 'Instructor',
    });
    plan.content.lastAppointmentId = 102;
    const { user } = setup(plan);
    const sidebar = within(
      await screen.findByRole('group', { name: 'Choose appointment' })
    );
    await user.click(sidebar.getByRole('button', { name: /SECOND-POSITION/ }));
    expect(screen.getByRole('heading', { name: '1 alert' })).toBeVisible();
    expect(screen.getByText(/No funding assigned\./)).not.toBeVisible();
    await user.click(
      await button(/Edit appointment for Alex Example.*SECOND-POSITION/)
    );
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(
      sidebar.getByRole('button', { name: /SECOND-POSITION/ })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByText(/No in-plan funding sources are assigned/)
    ).toBeVisible();
  });
  it.each([false, true])(
    'opens Add appointment from the sidebar, including an empty plan (%s)',
    async (empty) => {
      const plan = createSalaryExample();
      if (empty) {
        plan.content.appointments = [];
      }
      const { user } = setup(plan);
      const sidebar = within(
        await screen.findByRole('complementary', { name: 'Appointments' })
      );
      const add = sidebar.getByRole('button', { name: 'Add appointment' });
      expect(
        screen.getAllByRole('button', { name: 'Add appointment' })
      ).toHaveLength(1);
      await user.click(add);
      const dialog = within(
        await screen.findByRole('dialog', { name: 'Add appointment' })
      );
      expect(dialog.getByLabelText('Appointment name')).toBeVisible();
      await user.click(dialog.getByRole('button', { name: 'Cancel' }));
      expect(add).toHaveFocus();
    }
  );
  it('hides alerts and routine sidebar statuses when an appointment is fully funded outside the plan', async () => {
    const plan = createSalaryExample();
    const item = plan.content.appointments[0];
    item.allocations = [
      { ...item.allocations[0], fundingSourceId: null, percent: 1 },
      { ...item.allocations[0], percent: 0 },
    ];
    setup(plan);
    await screen.findByRole('region', { name: 'Alex Example monthly funding' });
    expect(
      screen.queryByRole('region', { name: 'Alex Example alerts' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Time assigned')).not.toBeInTheDocument();
  });
  it('identifies positive missing shares even when eligible coverage is balanced', async () => {
    const plan = createSalaryExample();
    const item = plan.content.appointments[0];
    item.allocations = [
      { ...forecast, fundingSourceId: null, percent: 1 },
      { ...forecast, fundingSourceId: 3, percent: 0.1 },
      { ...forecast, fundingSourceId: 3, percent: 0.2 },
      { ...forecast, fundingSourceId: 4, percent: 0.5 },
      { ...forecast, fundingSourceId: 5, percent: 0 },
    ];
    const { user } = setup(plan);
    await user.click(await button('More about appointment funding warnings'));
    const alerts = within(
      screen.getByRole('region', { name: 'Alex Example alerts' })
    );
    expect(
      alerts.getByText(/Source 3 is missing.*30%.*Jan 1.*Jun 30.*2026/)
    ).toBeVisible();
    expect(
      alerts.getByText(/Source 4 is missing.*50%.*Jan 1.*Jun 30.*2026/)
    ).toBeVisible();
    expect(
      alerts.queryByText(/Source 5|unassigned|counted twice/)
    ).not.toBeInTheDocument();
  });

  it('keeps small coverage gaps and overlaps visible outside the balance tolerance', () => {
    expect(coverageText(1 - 1e-6)).toBe('<0.01% unassigned');
    expect(coverageText(1 + 1e-6)).toBe('>100% assigned');
    expect(coverageText(1 + 1e-10)).toBe('100% assigned');
  });

  it('combines staffing warnings into one expandable alert and cycles through their titles and details', async () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    const item = appointments[0];
    item.startDate = '2026-04-01';
    item.endDate = '2026-04-30';
    item.cbrRate = 0.3;
    item.allocations = [
      { ...forecast, fundingSourceId: null, percent: 0.5 },
      { ...forecast, fundingSourceId: 1, percent: 1 },
      {
        endDate: '2026-04-16',
        fundingSourceId: 2,
        percent: 0.5,
        startDate: '2026-04-15',
      },
    ];
    fundingSources[0].endDate = '2026-04-14';
    for (const source of fundingSources) {
      source.projectType = 'Sponsored';
    }
    const { user } = setup(plan);
    const alerts = within(
      await screen.findByRole('region', { name: 'Alex Example alerts' })
    );
    expect(alerts.getByRole('heading', { name: '5 alerts' })).toBeVisible();
    expect(alerts.getAllByRole('heading')).toHaveLength(1);
    expect(alerts.queryByText('1 of 5')).not.toBeInTheDocument();
    expect(alerts.getByText(/150% assigned/)).not.toBeVisible();
    expect(
      alerts.queryByRole('button', { name: 'View shortfalls' })
    ).not.toBeInTheDocument();
    const more = alerts.getByRole('button', {
      name: 'More about appointment funding warnings',
    });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(
      alerts.queryByRole('button', { name: 'Next warning' })
    ).not.toBeInTheDocument();
    await user.click(more);
    const next = alerts.getByRole('button', { name: 'Next warning' });
    const previous = alerts.getByRole('button', { name: 'Previous warning' });
    expect(alerts.getByText('1 of 5')).toBeVisible();
    expect(
      alerts.getByRole('heading', { name: /Overallocated funding · / })
    ).toBeVisible();
    expect(alerts.getByText(/150% assigned/)).toBeVisible();
    await user.click(next);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    await user.click(next);
    expect(alerts.getByText(/50% unassigned/)).toBeVisible();
    expect(alerts.queryByText(/150% assigned/)).not.toBeInTheDocument();
    await user.click(next);
    expect(
      alerts.getByRole('heading', { name: 'Missing fringe budget · Project A' })
    ).toBeVisible();
    expect(
      alerts.getByRole('button', { name: 'View shortfalls' })
    ).toBeVisible();
    await user.click(next);
    expect(alerts.getByText('5 of 5')).toBeVisible();
    expect(
      alerts.getByRole('heading', { name: 'Missing fringe budget · Project B' })
    ).toBeVisible();
    expect(
      alerts.getByRole('button', { name: 'View shortfalls' })
    ).toBeVisible();
    await user.click(next);
    expect(alerts.getByText('1 of 5')).toBeVisible();
    expect(alerts.getByText(/150% assigned/)).toBeVisible();
    await user.click(previous);
    expect(alerts.getByText('5 of 5')).toBeVisible();
    await user.click(
      alerts.getByRole('button', { name: 'Close appointment funding warnings' })
    );
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(alerts.getByRole('heading', { name: '5 alerts' })).toBeVisible();
    expect(alerts.queryByText('5 of 5')).not.toBeInTheDocument();
    expect(
      alerts.queryByRole('button', { name: 'Next warning' })
    ).not.toBeInTheDocument();
  });
  it('keeps a one-day handoff, expired source, gap and overlap distinct even with a balanced monthly average', () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    const item = appointments[0];
    item.startDate = '2026-04-01';
    item.endDate = '2026-04-30';
    item.allocations = [
      { ...forecast, fundingSourceId: null, percent: 0.5 },
      { ...forecast, fundingSourceId: 1, percent: 1 },
      {
        ...forecast,
        endDate: '2026-04-16',
        fundingSourceId: 2,
        percent: 0.5,
        startDate: '2026-04-15',
      },
    ];
    fundingSources[0].endDate = '2026-04-14';
    const periods = staffingPeriods(item, fundingSources, forecast);
    expect(
      periods.map((p) => [
        p.startDate,
        p.endDate,
        totalShare(eligibleShares(p, fundingSources)),
      ])
    ).toEqual([
      ['2026-04-01', '2026-04-14', 1.5],
      ['2026-04-15', '2026-04-16', 1],
      ['2026-04-17', '2026-04-30', 0.5],
    ]);
    const [month] = computePiProjection(plan).appointmentFunding;
    expect(month.hasGap && month.hasOverlap).toBe(true);
    expect(month.fundedPercent).toBeCloseTo(1);
    expect(
      staffingPeriods(item, fundingSources, {
        ...forecast,
        startDate: '2026-07-01',
      })
    ).toEqual([]);
  });
});
