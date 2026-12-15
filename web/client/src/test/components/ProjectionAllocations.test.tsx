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

  it('opens the shared table with the card dates selected and returns focus to the card on cancel', async () => {
    const plan = fullYearPlan();
    const { user } = openWorkspace(plan);
    const dialog = await openJuly(user);
    expect(
      within(dialog).getByRole('table', { name: 'Appointment allocations' })
    ).toBeVisible();
    expect(dialog).toHaveTextContent('Editing Jul 2026 · 07/01/26–07/31/26');
    expect(screen.getByLabelText('Funding source')).toHaveFocus();
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-31');
    expect(
      within(dialog).getByRole('button', { name: 'Specific dates' })
    ).toHaveAttribute('aria-pressed', 'true');
    expect(read().pendingEditor).toMatchObject({
      hasChanges: false,
      kind: 'allocation',
    });
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole('button', { name: /Alex Example, Jul 2026:/ })
    ).toHaveFocus();
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
    expect(read().draft).toEqual(plan);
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
    expect(screen.getByLabelText('Funding source')).toHaveValue('2');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await openJuly(user);
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-14');
    expect(screen.getByLabelText('Funding source')).toHaveValue('1');
    expect(history.location.search).not.toContain('fundingDate');
    expect(read().dirty).toBe(false);
  });

  it('saves a card edit for July while preserving funding on both sides and captured actuals', async () => {
    const plan = fullYearPlan();
    const { history, user } = openWorkspace(plan);
    const dialog = await openJuly(user);
    expect(history.location.search).toContain('fundingMonth=2026-07');
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    expect(read().draft).toEqual(plan);
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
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
          endDate: '2026-07-31',
          fundingSourceId: 2,
          percent: 1,
          startDate: '2026-07-01',
        },
        {
          endDate: '2026-12-31',
          fundingSourceId: 1,
          percent: 1,
          startDate: '2026-08-01',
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

  it('expands the selected allocation through September without changing another allocation', async () => {
    const plan = fullYearPlan();
    plan.content.appointments[0].allocations[0].percent = 0.5;
    const other = {
      endDate: null,
      fundingSourceId: null,
      percent: 0.5,
      startDate: null,
    };
    plan.content.appointments[0].allocations.push(other);
    const { user } = openWorkspace(plan);
    const dialog = await openJuly(user);
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    await chooseDate(user, 'End date', '2026-09-30');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      expect.arrayContaining([
        {
          endDate: '2026-06-30',
          fundingSourceId: 1,
          percent: 0.5,
          startDate: '2026-01-01',
        },
        {
          endDate: '2026-09-30',
          fundingSourceId: 2,
          percent: 0.5,
          startDate: '2026-07-01',
        },
        {
          endDate: '2026-12-31',
          fundingSourceId: 1,
          percent: 0.5,
          startDate: '2026-10-01',
        },
        other,
      ])
    );
  });

  it.each([
    ['Entire appointment', null, null],
    ['Through appointment end', '2026-07-01', null],
  ])('supports %s from the monthly card', async (mode, startDate, endDate) => {
    const { user } = openWorkspace();
    const dialog = await openJuly(user);
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    await user.click(within(dialog).getByRole('button', { name: mode! }));
    expect(screen.getByLabelText('End date')).toBeDisabled();
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toContainEqual({
      endDate,
      fundingSourceId: 2,
      percent: 1,
      startDate,
    });
  });

  it('opens an empty card with its dates selected and adds funding for that month', async () => {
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
    const dialog = await openJuly(user);
    expect(
      within(dialog).getByRole('form', { name: 'Add allocation' })
    ).toBeVisible();
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-31');
    expect(screen.getByLabelText('Share %')).toHaveValue('100');
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual([
      ...plan.content.appointments[0].allocations,
      {
        endDate: '2026-07-31',
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-07-01',
      },
    ]);
  });

  it('removes an allocation only from the selected card dates', async () => {
    const { user } = openWorkspace();
    const dialog = await openJuly(user);
    await user.click(
      within(dialog).getByRole('button', { name: 'Cancel allocation' })
    );
    await user.click(
      within(dialog).getByRole('button', { name: /Remove allocation 1/ })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual([
      {
        endDate: '2026-06-30',
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-01-01',
      },
      {
        endDate: '2026-12-31',
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-08-01',
      },
    ]);
  });

  it('preserves the complete original schedule and precision when a monthly edit is unchanged', async () => {
    const plan = fullYearPlan();
    const allocations = [
      {
        endDate: '2026-07-14',
        fundingSourceId: 1,
        percent: 0.333_333_333_333_333_3,
        startDate: '2026-01-01',
      },
      {
        endDate: null,
        fundingSourceId: 2,
        percent: 0.5,
        startDate: '2026-07-15',
      },
    ];
    plan.content.appointments[0].allocations = allocations;
    plan.content.appointments[0].hasUnmatchedFunding = true;
    const { user } = openWorkspace(plan);
    const dialog = await openJuly(user);
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-14');
    expect(dialog).toHaveTextContent('Funding changes within Jul 2026');
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    expect(read().pendingEditor).toMatchObject({ hasChanges: false });
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      allocations
    );
    expect(read().draft.content.appointments[0].hasUnmatchedFunding).toBe(
      false
    );
  });

  it('retains the exact remaining share when adding outside funding to a card', async () => {
    const plan = fullYearPlan();
    const originalPercent = 0.123_456_789_012_345;
    plan.content.appointments[0].allocations[0].percent = originalPercent;
    const { user } = openWorkspace(plan);
    const dialog = await openJuly(user);
    await user.click(
      within(dialog).getByRole('button', { name: 'Cancel allocation' })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Add allocation' })
    );
    await user.selectOptions(
      screen.getByLabelText('Funding source'),
      'outside'
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save allocation' })
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );
    expect(read().draft.content.appointments[0].allocations).toContainEqual({
      endDate: '2026-07-31',
      fundingSourceId: null,
      percent: 1 - originalPercent,
      startDate: '2026-07-01',
    });
  });

  it('preserves pending card edits when departure is cancelled and restores the saved values with Back and Forward', async () => {
    const { history, user } = openWorkspace(
      fullYearPlan(),
      '?section=staffing',
      true
    );
    await openJuly(user);
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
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
    await screen.findByRole('dialog', { name: 'Alex Example funding' });
    expect(screen.getByLabelText('Funding source')).toHaveValue('1');
    await user.selectOptions(screen.getByLabelText('Funding source'), '2');
    act(() => {
      void workspace.router.navigate({ to: '/projections/TEST-PI' });
    });
    const guard = await screen.findByRole('dialog', {
      name: 'Leave this plan?',
    });
    await user.click(within(guard).getByRole('button', { name: 'Stay' }));
    expect(screen.getByLabelText('Funding source')).toHaveValue('2');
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
