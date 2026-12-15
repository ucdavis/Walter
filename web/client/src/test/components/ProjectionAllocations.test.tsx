import { chooseDate } from '@/test/helpers/datePicker.ts';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { StrictMode } from 'react';
import {
  createBrowserHistory,
  createMemoryHistory,
  RouterProvider,
} from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { createSalaryExample } from '@/test/fixtures/projections.ts';
import { createProjectionWorkspaceHarness } from '@/test/helpers/projectionWorkspace.tsx';

let workspace: ReturnType<typeof createProjectionWorkspaceHarness>;
const read = () => workspace.read();
const histories: ReturnType<typeof createMemoryHistory>[] = [];
afterEach(() => {
  cleanup();
  for (const history of histories) {
    history.destroy();
  }
  histories.length = 0;
  window.history.replaceState(null, '', '/');
});
function fullYearPlan() {
  const plan = createSalaryExample();
  plan.content.appointments[0].endDate = '2026-12-31';
  plan.content.appointments[0].allocations = [
    {
      endDate: '2026-12-31',
      fundingSourceId: 1,
      percent: 1,
      startDate: '2026-01-01',
    },
  ];
  for (const source of plan.content.fundingSources) {
    source.endDate = '2026-12-31';
  }
  return plan;
}
function openWorkspace(
  plan = fullYearPlan(),
  search = '?section=staffing',
  browser = false,
  strict = false
) {
  if (browser) {
    window.history.replaceState(null, '', `/projections/TEST-PI/1${search}`);
  }
  const history = browser
    ? createBrowserHistory()
    : createMemoryHistory({
        initialEntries: [`/projections/TEST-PI/1${search}`],
      });
  histories.push(history);
  workspace = createProjectionWorkspaceHarness({ history, plan });
  const app = <RouterProvider router={workspace.router} />;
  render(strict ? <StrictMode>{app}</StrictMode> : app);
  return { history, user: userEvent.setup() };
}
async function openJuly(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole('button', { name: /Alex Example, Jul 2026:/ })
  );
  return screen.findByRole('dialog', { name: 'Alex Example funding' });
}

describe('appointment allocation period editor', () => {
  it('opens and edits the row distribution dialog under StrictMode without resetting the form', async () => {
    const { user } = openWorkspace(
      fullYearPlan(),
      '?section=staffing',
      false,
      true
    );
    await user.click(
      await screen.findByRole('button', {
        name: 'Edit distribution for Alex Example',
      })
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Alex Example funding',
    });
    await user.click(
      within(dialog).getByRole('button', { name: /Edit allocation 1/ })
    );
    const share = within(dialog).getByLabelText('Share %');
    expect(share).toHaveValue('100');
    await user.clear(share);
    await user.type(share, '75');
    expect(share).toHaveValue('75');
    expect(read().pendingEditor).toMatchObject({
      hasChanges: true,
      kind: 'allocation',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Edit distribution for Alex Example',
      })
    ).toHaveFocus();
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
  });

  it.each([
    ['2026-01-01', '2026-12-31'],
    ['2027-07-15', '2027-12-31'],
    ['2025-01-01', '2025-12-15'],
    [null, null],
  ])(
    'opens Edit distribution for %s to %s with the complete schedule and independent allocation dates',
    async (startDate, endDate) => {
      const plan = fullYearPlan();
      const appointment = plan.content.appointments[0];
      appointment.startDate = startDate;
      appointment.endDate = endDate;
      appointment.allocations = [
        { endDate, fundingSourceId: 1, percent: 1, startDate },
      ];
      const { user } = openWorkspace(plan);
      await user.click(
        await screen.findByRole('button', {
          name: 'Edit distribution for Alex Example',
        })
      );
      const dialog = screen.getByRole('dialog', {
        name: 'Alex Example funding',
      });
      expect(
        within(dialog).getByRole('table', { name: 'Appointment allocations' })
      ).toBeVisible();
      expect(
        within(dialog).getByRole('button', { name: 'Add allocation' })
      ).toHaveFocus();
      await user.click(
        within(dialog).getByRole('button', { name: /Edit allocation 1/ })
      );
      expect(screen.getByLabelText('Start date')).toHaveValue(startDate ?? '');
      expect(screen.getByLabelText('End date')).toHaveValue(endDate ?? '');
      expect(screen.getByLabelText('Funding source')).toHaveValue('1');
      expect(screen.getByLabelText('Share %')).toHaveValue('100');
      expect(read()).toMatchObject({
        dirty: false,
        pendingEditor: { hasChanges: false, kind: 'allocation' },
        revision: 0,
      });
      await user.selectOptions(screen.getByLabelText('Funding source'), '2');
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(
        screen.getByRole('button', {
          name: 'Edit distribution for Alex Example',
        })
      ).toHaveFocus();
      expect(read().draft.content.appointments[0].allocations).toEqual(
        appointment.allocations
      );
      await openJuly(user);
      expect(
        screen.getByRole('button', { name: 'Specific dates' })
      ).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByLabelText('Start date')).toBeEnabled();
      expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
      expect(screen.getByLabelText('End date')).toHaveValue('2026-07-31');
    }
  );

  it('stages an allocation edit, preserves the other period, and saves the complete schedule', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].allocations = [
      {
        endDate: '2026-06-30',
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-01-01',
      },
      {
        endDate: '2026-12-31',
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-07-01',
      },
    ];
    const { user } = openWorkspace(plan);
    await user.click(
      await screen.findByRole('button', {
        name: 'Edit distribution for Alex Example',
      })
    );
    const dialog = screen.getByRole('dialog', { name: 'Alex Example funding' });
    expect(within(dialog).getByText('100% assigned')).toBeVisible();
    await user.click(
      within(dialog).getByRole('button', { name: /Edit allocation 1/ })
    );
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
    expect(read().pendingEditor).toMatchObject({
      hasChanges: true,
      kind: 'allocation',
    });
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().draft.content.appointments[0].allocations).toEqual([
      {
        endDate: '2026-06-30',
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-01-01',
      },
      plan.content.appointments[0].allocations[1],
    ]);
    expect(read().draft.content.fundingSources).toEqual(
      plan.content.fundingSources
    );
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByRole('button', { name: '✓ Saved' });
    expect(workspace.server.read().stored!.content.appointments).toEqual(
      read().draft.content.appointments
    );
  });

  it('cancels staged additions and removals without changing the plan', async () => {
    const plan = fullYearPlan();
    const { user } = openWorkspace(plan);
    await user.click(
      await screen.findByRole('button', {
        name: 'Edit distribution for Alex Example',
      })
    );
    const dialog = screen.getByRole('dialog', { name: 'Alex Example funding' });
    await user.click(
      within(dialog).getByRole('button', { name: 'Add allocation' })
    );
    await user.selectOptions(
      screen.getByLabelText('Funding source'),
      'outside'
    );
    await user.type(screen.getByLabelText('Share %'), '25');
    await user.click(
      within(dialog).getByRole('button', { name: 'Specific dates' })
    );
    await chooseDate(user, 'Start date', '2026-07-15');
    await chooseDate(user, 'End date', '2026-08-31');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    expect(
      within(dialog).getByRole('button', { name: 'Add allocation' })
    ).toHaveFocus();
    expect(within(dialog).getByText('07/15/26')).toBeVisible();
    expect(within(dialog).getByText('Varies by date')).toBeVisible();
    await user.click(
      within(dialog).getByRole('button', { name: /Remove allocation 1/ })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
  });

  it('preserves open dates and imported precision when an allocation source changes', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].allocations = [
      {
        endDate: '2026-12-31',
        fundingSourceId: 1,
        percent: 0.123_456_789_012_345,
        startDate: null,
      },
    ];
    const { user } = openWorkspace(plan);
    await user.click(
      await screen.findByRole('button', {
        name: 'Edit distribution for Alex Example',
      })
    );
    const dialog = screen.getByRole('dialog', { name: 'Alex Example funding' });
    await user.click(
      within(dialog).getByRole('button', { name: /Edit allocation 1/ })
    );
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual([
      { ...plan.content.appointments[0].allocations[0], fundingSourceId: 2 },
    ]);
  });

  it('validates an inline allocation and can clear every allocation', async () => {
    const { user } = openWorkspace();
    await user.click(
      await screen.findByRole('button', {
        name: 'Edit distribution for Alex Example',
      })
    );
    const dialog = screen.getByRole('dialog', { name: 'Alex Example funding' });
    await user.click(
      within(dialog).getByRole('button', { name: /Edit allocation 1/ })
    );
    await chooseDate(user, 'End date', '2025-12-31');
    expect(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    ).toBeDisabled();
    expect(
      within(dialog).getByRole('button', { name: 'Save changes' })
    ).toBeDisabled();
    await user.click(
      within(dialog).getByRole('button', { name: 'Cancel allocation' })
    );
    expect(
      within(dialog).getByRole('button', { name: /Edit allocation 1/ })
    ).toHaveFocus();
    await user.click(
      within(dialog).getByRole('button', { name: /Remove allocation 1/ })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual([]);
  });

  it('honors a source worksheet date anchor and clears it for a later timeline click', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].allocations = [
      {
        endDate: '2026-07-14',
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-01-01',
      },
      {
        endDate: null,
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-07-15',
      },
    ];
    const { history, user } = openWorkspace(
      plan,
      '?section=staffing&source=2&appointment=101&fundingMonth=2026-07&fundingDate=2026-07-15'
    );
    await screen.findByRole('dialog', { name: 'Alex Example funding' });
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-15');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-31');
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('2');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await openJuly(user);
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-14');
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('1');
    expect(history.location.search).not.toContain('fundingDate');
    expect(read().dirty).toBe(false);
  });

  it('focuses the start date and returns to the funding cell after Escape discards typing', async () => {
    const plan = fullYearPlan();
    const { user } = openWorkspace(plan);
    const dialog = await openJuly(user);
    expect(screen.getByLabelText('Start date')).toHaveFocus();
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole('button', { name: /Alex Example, Jul 2026:/ })
    ).toHaveFocus();
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
  });

  it('labels partial and open ranges honestly and discards changes with the close button', async () => {
    const plan = fullYearPlan();
    const { user } = openWorkspace(plan);
    await openJuly(user);
    await chooseDate(user, 'Start date', '10000-07-15');
    expect(
      screen.getByRole('button', { name: 'Replace selected dates' })
    ).toBeDisabled();
    await chooseDate(user, 'Start date', '2026-07-15');
    expect(
      screen.getByRole('button', { name: 'Replace selected dates' })
    ).toBeEnabled();
    await user.click(
      screen.getByRole('button', { name: 'Through appointment end' })
    );
    expect(
      screen.getByRole('button', { name: 'Replace through appointment end' })
    ).toBeEnabled();
    await user.click(
      screen.getByRole('button', { name: 'Entire appointment' })
    );
    expect(
      screen.getByRole('button', { name: 'Replace entire appointment' })
    ).toBeEnabled();
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await user.click(
      screen.getByRole('button', { name: 'Close funding editor' })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole('button', { name: /Alex Example, Jul 2026:/ })
    ).toHaveFocus();
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
  });

  it('replaces July through September, preserves both sides and actuals, and saves the resulting schedule', async () => {
    const plan = fullYearPlan();
    const { history, user } = openWorkspace(plan);
    await openJuly(user);
    expect(history.location.search).toContain('fundingMonth=2026-07');
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-31');
    expect(
      screen.getByRole('button', { name: 'Replace 1 month' })
    ).toBeEnabled();
    await chooseDate(user, 'End date', '2026-09-30');
    expect(
      screen.getByRole('button', { name: 'Replace 3 months' })
    ).toBeEnabled();
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    expect(read().pendingEditor).toMatchObject({
      appointmentId: 101,
      hasChanges: true,
      kind: 'allocation',
    });
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      expect.arrayContaining([
        {
          endDate: '2026-06-30',
          fundingSourceId: 1,
          percent: 1,
          startDate: '2026-01-01',
        },
        {
          endDate: '2026-09-30',
          fundingSourceId: 2,
          percent: 1,
          startDate: '2026-07-01',
        },
        {
          endDate: '2026-12-31',
          fundingSourceId: 1,
          percent: 1,
          startDate: '2026-10-01',
        },
      ])
    );
    expect(read().draft.content.fundingSources).toEqual(
      plan.content.fundingSources
    );
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByRole('button', { name: '✓ Saved' });
    expect(workspace.server.read().stored!.content.appointments).toEqual(
      read().draft.content.appointments
    );
  });

  it('funds an active empty month and replaces the entire appointment with that split', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].allocations = [
      {
        endDate: '2026-06-30',
        fundingSourceId: 1,
        percent: 1,
        startDate: null,
      },
      {
        endDate: null,
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-08-01',
      },
    ];
    const { user } = openWorkspace(plan);
    expect(
      await screen.findByRole('button', { name: 'Not fully funded' })
    ).toBeVisible();
    await openJuly(user);
    expect(screen.queryByLabelText('Funding source 1')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add allocation' }));
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    expect(screen.getByLabelText('Appointment share 1 (%)')).toHaveValue('100');
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.queryByRole('button', { name: 'Not fully funded' })
    ).not.toBeInTheDocument();
    expect(read().draft.content.appointments[0].allocations).toEqual([
      ...plan.content.appointments[0].allocations,
      {
        endDate: '2026-07-31',
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-07-01',
      },
    ]);
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByRole('button', { name: '✓ Saved' });
    expect(workspace.server.read().stored!.content.appointments).toEqual(
      read().draft.content.appointments
    );
    await openJuly(user);
    await user.click(
      screen.getByRole('button', { name: 'Entire appointment' })
    );
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().draft.content.appointments[0].allocations).toEqual([
      { endDate: null, fundingSourceId: 2, percent: 1, startDate: null },
    ]);
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByRole('button', { name: '✓ Saved' });
    expect(workspace.server.read().stored!.content.appointments).toEqual(
      read().draft.content.appointments
    );
  });

  it('explains why funding an inactive month cannot extend the appointment', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].endDate = '2026-06-30';
    const { user } = openWorkspace(plan);
    await openJuly(user);
    expect(
      screen.getByText(/This period has no active appointment dates/)
    ).toHaveTextContent(
      'Use Edit appointment to change the appointment dates first.'
    );
    expect(
      screen.getByRole('button', { name: /Alex Example, Jul 2026: Not active/ })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add allocation' }));
    await user.selectOptions(
      screen.getByLabelText('Funding source 1'),
      'outside'
    );
    expect(screen.getByLabelText('Appointment share 1 (%)')).toHaveValue('100');
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().draft.content.appointments[0].endDate).toBe('2026-06-30');
    expect(
      screen.getByRole('button', { name: /Alex Example, Jul 2026: Not active/ })
    ).toBeInTheDocument();
  });

  it('explains an expired source in an active month and allows replacing it', async () => {
    const plan = fullYearPlan();
    plan.content.fundingSources[0].endDate = '2026-06-30';
    const { user } = openWorkspace(plan);
    await openJuly(user);
    expect(
      screen.getByText(
        /Choose another funding source or edit its dates in Funding sources/
      )
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Funding source 1')).getByRole('group', {
        name: 'Outside selected dates',
      })
    ).toHaveTextContent('Project A');
    expect(
      screen.getByText(
        /No coverage in the selected period. This share stays unfunded throughout/
      )
    ).toBeInTheDocument();
    expect(screen.getByText('100% assigned')).toHaveClass('badge-warning');

    await user.click(
      screen.getByRole('button', { name: 'Entire appointment' })
    );
    expect(
      screen.getByText(
        /Entire appointment does not extend funding source dates/
      )
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Specific dates' }));
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
    expect(
      screen.getByRole('button', {
        name: /Alex Example, Jul 2026: Not fully funded/,
      })
    ).toBeInTheDocument();
    await openJuly(user);
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole('button', {
        name: /Alex Example, Jul 2026: 100% funded/,
      })
    ).toBeInTheDocument();
  });

  it.each([0.25, 0.123_456_789_012_345])(
    'defaults a new share to the exact remainder of %s, including outside funding',
    async (percent) => {
      const plan = fullYearPlan();
      plan.content.appointments[0].allocations[0].percent = percent;
      plan.content.appointments[0].allocations[0].fundingSourceId = null;
      const { user } = openWorkspace(plan);
      await openJuly(user);
      await user.click(screen.getByRole('button', { name: 'Add allocation' }));
      expect(screen.getByLabelText('Funding source 2')).toHaveValue('');
      expect(screen.getByLabelText('Appointment share 2 (%)')).toHaveValue(
        String(Number(((1 - percent) * 100).toPrecision(12)))
      );
      await user.selectOptions(screen.getByLabelText('Funding source 2'), '2');
      await user.click(screen.getByRole('button', { name: /^Replace / }));
      expect(read().draft.content.appointments[0].allocations).toContainEqual({
        endDate: '2026-07-31',
        fundingSourceId: 2,
        percent: 1 - percent,
        startDate: '2026-07-01',
      });
      expect(read().draft.content.appointments[0].allocations).toContainEqual({
        endDate: '2026-07-31',
        fundingSourceId: null,
        percent,
        startDate: '2026-07-01',
      });
    }
  );

  it('leaves the default blank when an existing percentage is invalid or overallocated', async () => {
    const { user } = openWorkspace();
    await openJuly(user);
    for (const value of ['', 'not a percentage', '-10', '150']) {
      const input = screen.getByLabelText('Appointment share 1 (%)');
      await user.clear(input);
      if (value) {
        await user.type(input, value);
      }
      await user.click(screen.getByRole('button', { name: 'Add allocation' }));
      expect(screen.getByLabelText('Appointment share 2 (%)')).toHaveValue('');
      await user.click(
        screen.getByRole('button', { name: 'Remove allocation 2' })
      );
    }
  });

  it('groups sources by exact active date coverage and updates groups when dates or modes change', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].endDate = '2026-07-20';
    plan.content.fundingSources[0].endDate = '2026-07-20';
    plan.content.fundingSources[1].startDate = '2026-07-15';
    const { user } = openWorkspace(plan);
    await openJuly(user);
    const sourceSelect = screen.getByLabelText('Funding source 1');
    expect(
      within(sourceSelect).getByRole('group', { name: 'Covers selected dates' })
    ).toHaveTextContent('Project A');
    expect(
      within(sourceSelect).getByRole('group', {
        name: 'Partly covers selected dates',
      })
    ).toHaveTextContent('Project B');
    await user.selectOptions(sourceSelect, '2');
    expect(screen.getByText('100% assigned')).toHaveClass('badge-warning');
    expect(
      screen.getByText(/Partial coverage. This share stays unfunded/)
    ).toBeInTheDocument();
    await chooseDate(user, 'Start date', '2026-07-15');
    await chooseDate(user, 'End date', '2026-07-15');
    expect(
      within(sourceSelect).getByRole('group', { name: 'Covers selected dates' })
    ).toHaveTextContent('Project B');
    expect(screen.getByText('100% allocated')).toBeInTheDocument();
    await chooseDate(user, 'End date', '2026-07-14');
    expect(
      within(sourceSelect).getByRole('group', { name: 'Check selected dates' })
    ).toHaveTextContent('Project A');
    await user.click(
      screen.getByRole('button', { name: 'Through appointment end' })
    );
    expect(
      within(sourceSelect).getByRole('group', { name: 'Covers selected dates' })
    ).toHaveTextContent('Project B');
    await user.click(
      screen.getByRole('button', { name: 'Entire appointment' })
    );
    expect(
      within(sourceSelect).getByRole('group', {
        name: 'Partly covers selected dates',
      })
    ).toHaveTextContent('Project B');
    expect(sourceSelect).toHaveValue('2');
  });

  it('leaves added allocations blank at full allocation, allows outside funding and totals above 100% at zero FTE, and cancels without changing the plan', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].fte = 0;
    plan.content.appointments[0].feeRemissionMonthly = 1500;
    const { user } = openWorkspace(plan);
    await openJuly(user);
    await user.click(screen.getByRole('button', { name: 'Add allocation' }));
    expect(screen.getByLabelText('Funding source 2')).toHaveValue('');
    expect(screen.getByLabelText('Appointment share 2 (%)')).toHaveValue('');
    expect(screen.getByRole('button', { name: /^Replace / })).toBeDisabled();
    await user.selectOptions(
      screen.getByLabelText('Funding source 2'),
      'outside'
    );
    await user.type(screen.getByLabelText('Appointment share 2 (%)'), '50');
    expect(screen.getByRole('button', { name: /^Replace / })).toBeEnabled();
    expect(screen.getByText(/Total: 150% of appointment/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(read().draft).toEqual(plan);
    await openJuly(user);
    await user.selectOptions(
      screen.getByLabelText('Funding source 1'),
      'outside'
    );
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    expect(read().draft.content.appointments[0].allocations).toContainEqual({
      endDate: '2026-07-31',
      fundingSourceId: null,
      percent: 1,
      startDate: '2026-07-01',
    });
  });

  it('exposes explicit appointment date shortcuts and clears only the selected period when every share is removed', async () => {
    const { user } = openWorkspace();
    await openJuly(user);
    await user.click(
      screen.getByRole('button', { name: 'Through appointment end' })
    );
    expect(screen.getByLabelText('End date')).toBeDisabled();
    expect(screen.getByText('Uses appointment end')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    expect(read().draft.content.appointments[0].allocations).toContainEqual({
      endDate: null,
      fundingSourceId: 2,
      percent: 1,
      startDate: '2026-07-01',
    });
    await openJuly(user);
    await user.click(
      screen.getByRole('button', { name: 'Entire appointment' })
    );
    expect(screen.getByLabelText('Start date')).toBeDisabled();
    expect(screen.getByLabelText('End date')).toBeDisabled();
    await user.click(
      screen.getByRole('button', { name: 'Remove allocation 1' })
    );
    expect(
      screen.getByText(/Applying will leave the selected period unallocated/)
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    expect(read().draft.content.appointments[0].allocations).toEqual([]);
    expect(screen.getByText('No funding assigned.')).toBeInTheDocument();
  });

  it('keeps precise split dates and rates when opening a mixed month and acknowledges the imported funding review on Apply', async () => {
    const plan = fullYearPlan();
    const allocations = [
      {
        endDate: '2026-07-14',
        fundingSourceId: 1,
        percent: 0.333_333_333_333_333_3,
        startDate: '2026-01-01',
      },
      {
        endDate: '2026-12-31',
        fundingSourceId: 2,
        percent: 0.5,
        startDate: '2026-07-15',
      },
    ];
    plan.content.appointments[0].allocations = allocations;
    plan.content.appointments[0].hasUnmatchedFunding = true;
    const { user } = openWorkspace(plan);
    await openJuly(user);
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-14');
    expect(
      screen.getByText(/Funding changes within Jul 2026/)
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    expect(read().draft.content.appointments[0].allocations).toEqual(
      allocations
    );
    expect(read().draft.content.appointments[0].hasUnmatchedFunding).toBe(
      false
    );
  });

  it('preserves pending edits when departure is cancelled and restores saved values with Back and Forward', async () => {
    const { history, user } = openWorkspace(
      fullYearPlan(),
      '?section=staffing',
      true
    );
    await openJuly(user);
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await act(async () => {
      history.back();
    });
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().revision).toBe(0);
    await act(async () => {
      history.forward();
    });
    await screen.findByRole('dialog', {
      name: 'Alex Example funding',
    });
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('1');
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    expect(read().pendingEditor).toMatchObject({
      hasChanges: true,
      kind: 'allocation',
    });
    act(() => {
      void workspace.router.navigate({ to: '/projections/TEST-PI' });
    });
    const guard = await screen.findByRole('dialog', {
      name: 'Leave this plan?',
    });
    await user.click(within(guard).getByRole('button', { name: 'Stay' }));
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('2');
  });

  it('shows separate daily gap and overlap warnings even when the monthly average is 100%', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].allocations = [
      {
        endDate: '2026-04-30',
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-04-16',
      },
      {
        endDate: '2026-04-30',
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-04-16',
      },
    ];
    const { user } = openWorkspace(plan);
    await screen.findByRole('button', {
      name: /Alex Example, Apr 2026: Not fully funded and overallocated/,
    });
    await user.click(screen.getByRole('button', { name: 'Not fully funded' }));
    expect(
      await screen.findByText('Partially allocated April 2026')
    ).toBeVisible();
    expect(screen.getByText('Unallocated January–March 2026')).toBeVisible();
    expect(screen.getByText('Unallocated May–December 2026')).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    );
    await user.click(
      screen.getByRole('button', { name: 'Overallocated funding' })
    );
    expect(await screen.findByText('Overallocated April 2026')).toBeVisible();
  });
});
