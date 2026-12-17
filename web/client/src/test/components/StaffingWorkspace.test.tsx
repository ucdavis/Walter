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
import { createSalaryExample } from '@/test/fixtures/projections.ts';
import { createProjectionWorkspaceHarness } from '@/test/helpers/projectionWorkspace.tsx';
import { staffingPeriods } from '@/lib/projectionAllocations.ts';
import {
  eligibleShares,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
import { computePiProjection } from '@/lib/piProjection.ts';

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
      expect(await button('Edit distribution for Alex Example')).toBeVisible();
    }
  );

  it('shows all distributions, collapses them independently and together, and opens the correct inline editor', async () => {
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
      name: 'Edit distribution for Jordan Example',
    });
    await user.click(edit);
    const dialog = within(
      screen.getByRole('region', {
        name: 'Edit distribution for Jordan Example',
      })
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(read().pendingEditor).toMatchObject({ appointmentId: 102 });
    await user.selectOptions(
      dialog.getByLabelText('Funding source 1'),
      'outside'
    );
    await user.click(dialog.getByRole('button', { name: 'Save distribution' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(await button('Edit distribution for Jordan Example')).toHaveFocus();
    expect(read().draft.content.appointments[0].allocations).toEqual(
      first.allocations
    );
    expect(read().draft.content.appointments[1].allocations).toEqual([
      { ...first.allocations[0], fundingSourceId: null },
    ]);
    await user.click(all);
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
  it('replaces the read-only bars with inline fields and previews source balances and alerts before saving or cancelling', async () => {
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
    expect(timeline.getAllByRole('button')).toEqual([warning]);
    await user.click(bars[0]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(read().dirty).toBe(false);
    await user.hover(warning);
    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent('Project A · Budget rules unknown');
    expect(tooltip).toHaveTextContent(/Jan 1.*Jun 30.*2026/);
    expect(timeline.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    await user.unhover(warning);
    await user.click(warning);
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
    const edit = await button('Edit distribution for Alex Example');
    expect(edit).not.toHaveAttribute('aria-haspopup');
    const originalGraph = screen
      .getByRole('img', { name: /^Project A monthly balances/ })
      .getAttribute('aria-label');
    await user.click(edit);
    const editor = () =>
      within(
        screen.getByRole('region', {
          name: 'Edit distribution for Alex Example',
        })
      );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Alex Example monthly funding' })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Alex Example' })).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Edit appointment for Alex Example' })
    ).toBeVisible();
    expect(
      screen.getByRole('region', { name: 'Alex Example alerts' })
    ).toBeVisible();
    await user.selectOptions(editor().getByLabelText('Funding source 1'), '2');
    expect(read().pendingEditor).toMatchObject({
      appointmentId: item.id,
      hasChanges: true,
      kind: 'allocation',
    });
    expect(read().dirty).toBe(false);
    expect(
      screen.getByRole('img', { name: /^Project B monthly balances/ })
    ).toBeVisible();
    expect(
      screen.queryByRole('img', { name: /^Project A monthly balances/ })
    ).not.toBeInTheDocument();
    fireEvent.change(editor().getByLabelText('Appointment share 1 (%)'), {
      target: { value: '50' },
    });
    expect(
      within(
        screen.getByRole('region', { name: 'Alex Example alerts' })
      ).getByRole('heading', { name: '2 alerts' })
    ).toBeVisible();
    const validGraph = screen
      .getByRole('img', { name: /^Project B monthly balances/ })
      .getAttribute('aria-label');
    fireEvent.change(editor().getByLabelText('Appointment share 1 (%)'), {
      target: { value: '125' },
    });
    expect(editor().getByRole('alert')).toHaveTextContent('0% to 100%');
    expect(
      editor().getByRole('button', { name: 'Save distribution' })
    ).toBeDisabled();
    expect(
      screen.getByRole('img', { name: /^Project B monthly balances/ })
    ).toHaveAttribute('aria-label', validGraph);
    const viewDistribution = screen.getByRole('button', {
      name: 'View distribution for Alex Example',
    });
    expect(viewDistribution).toHaveTextContent('View distribution');
    expect(viewDistribution).toHaveAttribute('aria-expanded', 'true');
    await user.click(viewDistribution);
    expect(
      screen.queryByRole('region', {
        name: 'Edit distribution for Alex Example',
      })
    ).not.toBeInTheDocument();
    const previewTimeline = within(
      screen.getByRole('region', { name: 'Alex Example monthly funding' })
    );
    expect(previewTimeline.getAllByRole('group')[0]).toHaveAccessibleName(
      /50% Project B/
    );
    expect(read().pendingEditor).toMatchObject({ hasChanges: true });
    const returnToEditor = screen.getByRole('button', {
      name: 'Edit distribution for Alex Example',
    });
    expect(returnToEditor).toHaveAttribute('aria-expanded', 'false');
    await user.click(returnToEditor);
    expect(editor().getByLabelText('Funding source 1')).toHaveValue('2');
    expect(editor().getByLabelText('Appointment share 1 (%)')).toHaveValue(
      '125'
    );
    expect(
      editor().getByRole('button', { name: 'Save distribution' })
    ).toBeDisabled();
    await user.click(editor().getByRole('button', { name: 'Cancel' }));
    expect(edit).toHaveFocus();
    expect(read().draft.content.appointments[0].allocations).toEqual(
      item.allocations
    );
    expect(read().dirty).toBe(false);
    expect(read().pendingEditor).toBeNull();
    expect(
      screen.getByRole('img', { name: /^Project A monthly balances/ })
    ).toHaveAttribute('aria-label', originalGraph);
    expect(
      screen.getByRole('region', { name: 'Alex Example monthly funding' })
    ).toBeVisible();
    await user.click(edit);
    await user.selectOptions(
      editor().getByLabelText('Funding source 1'),
      'outside'
    );
    expect(
      screen.queryByRole('region', { name: 'Funding source graphs' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Alex Example alerts' })
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/No in-plan funding sources are assigned/)
    ).toBeVisible();
    await user.click(
      editor().getByRole('button', { name: 'Save distribution' })
    );
    expect(edit).toHaveFocus();
    expect(read().dirty).toBe(true);
    expect(read().draft.content.appointments[0].allocations).toEqual([
      { ...item.allocations[0], fundingSourceId: null },
    ]);
    expect(
      screen.getByRole('region', { name: 'Alex Example monthly funding' })
    ).toBeVisible();
  });

  it('preserves all dated rows and imported precision, requires explicit open bounds, and keeps edits when switching appointments', async () => {
    const plan = createSalaryExample();
    const first = plan.content.appointments[0];
    first.allocations = [
      {
        endDate: '2026-03-15',
        fundingSourceId: 1,
        percent: 0.333_333_333_333_333_3,
        startDate: null,
      },
      {
        endDate: null,
        fundingSourceId: 2,
        percent: 0.5,
        startDate: '2026-03-16',
      },
      {
        endDate: '2026-02-17',
        fundingSourceId: null,
        percent: 0.25,
        startDate: '2026-02-02',
      },
    ];
    plan.content.appointments.push({
      ...structuredClone(first),
      id: 102,
      name: 'Jordan Example',
      positionNumber: 'SECOND',
    });
    plan.content.lastAppointmentId = 102;
    const { read, user } = setup(plan);
    await user.click(await button('Edit distribution for Alex Example'));
    const editor = () =>
      within(
        screen.getByRole('region', {
          name: 'Edit distribution for Alex Example',
        })
      );
    expect(
      editor().getByRole('checkbox', {
        name: 'Use appointment start for allocation 1',
      })
    ).toBeChecked();
    expect(
      editor().getByRole('checkbox', {
        name: 'Use appointment end for allocation 2',
      })
    ).toBeChecked();
    const secondAllocation = within(
      editor().getByRole('group', { name: 'Allocation 2' })
    );
    const inheritedEnd = secondAllocation.getByRole('button', {
      name: /^End date/,
    });
    expect(inheritedEnd).toBeDisabled();
    expect(inheritedEnd).toHaveTextContent('06/30/2026');
    await user.click(inheritedEnd);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(
      secondAllocation.getByRole('checkbox', {
        name: 'Use appointment end for allocation 2',
      })
    );
    expect(inheritedEnd).toBeEnabled();
    await user.click(
      secondAllocation.getByRole('checkbox', {
        name: 'Use appointment end for allocation 2',
      })
    );
    expect(inheritedEnd).toBeDisabled();
    await user.selectOptions(editor().getByLabelText('Funding source 1'), '2');
    const sidebar = within(
      screen.getByRole('group', { name: 'Choose appointment' })
    );
    await user.click(sidebar.getByRole('button', { name: /Jordan Example/ }));
    await user.click(await button('Edit distribution for Jordan Example'));
    await user.selectOptions(
      screen.getByLabelText('Funding source 1'),
      'outside'
    );
    await user.click(sidebar.getByRole('button', { name: /Alex Example/ }));
    expect(editor().getByLabelText('Funding source 1')).toHaveValue('2');
    const row = within(editor().getByRole('group', { name: 'Allocation 1' }));
    await user.click(row.getByRole('button', { name: /^End date/ }));
    await user.click(screen.getByRole('button', { name: 'Clear date' }));
    expect(editor().getByRole('alert')).toHaveTextContent(
      'valid replacement period'
    );
    expect(
      editor().getByRole('button', { name: 'Save distribution' })
    ).toBeDisabled();
    expect(
      editor().getByRole('checkbox', {
        name: 'Use appointment end for allocation 1',
      })
    ).not.toBeChecked();
    await user.click(row.getByRole('button', { name: /^End date/ }));
    await user.selectOptions(screen.getByLabelText('Calendar month'), '2');
    fireEvent.change(screen.getByLabelText('Calendar year'), {
      target: { value: '2026' },
    });
    fireEvent.blur(screen.getByLabelText('Calendar year'));
    await user.click(screen.getByRole('button', { name: /March 15, 2026/ }));
    expect(editor().queryByRole('alert')).not.toBeInTheDocument();
    await user.click(editor().getByRole('button', { name: 'Add allocation' }));
    expect(
      editor().getByRole('button', { name: 'Save distribution' })
    ).toBeDisabled();
    await user.click(
      editor().getByRole('button', { name: 'Remove allocation 4' })
    );
    await user.click(
      editor().getByRole('button', { name: 'Save distribution' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual([
      { ...first.allocations[0], fundingSourceId: 2 },
      ...first.allocations.slice(1),
    ]);
    expect(read().draft.content.appointments[1].allocations).toEqual(
      first.allocations
    );
    expect(read().pendingEditor).toMatchObject({
      appointmentId: 102,
      hasChanges: true,
    });
    await user.click(sidebar.getByRole('button', { name: /Jordan Example/ }));
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('outside');
    await user.click(
      within(
        screen.getByRole('region', {
          name: 'Edit distribution for Jordan Example',
        })
      ).getByRole('button', { name: 'Save distribution' })
    );
    expect(read().draft.content.appointments[1].allocations[0]).toEqual({
      ...first.allocations[0],
      fundingSourceId: null,
    });
    expect(read().pendingEditor).toBeNull();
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
