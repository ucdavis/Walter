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
import { addDays, parseISO } from 'date-fns';
import { StrictMode } from 'react';
import {
  createBrowserHistory,
  createMemoryHistory,
  RouterProvider,
} from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { createSalaryExample } from '@/test/fixtures/projections.ts';
import { staffingPeriods } from '@/lib/projectionAllocations.ts';
import {
  eligibleShares,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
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
async function openJuly() {
  await act(async () => {
    await workspace.router.navigate({
      search: (search: Record<string, unknown>) => ({
        ...search,
        appointment: 101,
        fundingDate: undefined,
        fundingMonth: '2026-07',
        section: 'staffing',
      }),
      to: '/projections/TEST-PI/1',
    });
  });
  return screen.findByRole('dialog', { name: 'Alex Example funding' });
}

describe('appointment allocation period editor', () => {
  it('keeps the live split and swatches in sync with the timeline colors and edited shares', async () => {
    const { user } = openWorkspace(createSalaryExample());
    const projectB = await screen.findByRole('button', {
      name: /^50% Project B, edit funding/,
    });
    await user.click(projectB);
    const split = within(screen.getByRole('region', { name: 'Funding split' }));
    const preview = split.getByRole('img', {
      name: 'Allocation preview: 50% Project A, 50% Project B',
    });
    const source = split.getByLabelText('Funding source 2');
    expect(source.nextElementSibling).toHaveStyle({
      backgroundColor: projectB.style.backgroundColor,
    });
    expect(preview.children[1]).toHaveStyle({
      backgroundColor: projectB.style.backgroundColor,
      flexGrow: '0.5',
    });

    await user.selectOptions(source, 'outside');
    fireEvent.change(split.getByLabelText('Appointment share 2 (%)'), {
      target: { value: '35' },
    });
    expect(source.nextElementSibling).toHaveStyle({
      backgroundColor: 'var(--color-neutral)',
    });
    expect(preview).toHaveAccessibleName(
      'Allocation preview: 50% Project A, 35% Outside this plan, 15% Open time'
    );
    expect(preview.children[1]).toHaveStyle({
      backgroundColor: 'var(--color-neutral)',
      flexGrow: '0.35',
    });
    expect(preview.lastElementChild).toHaveClass('border-dashed');
    const info = split.getByRole('status');
    expect(info).toHaveClass('alert-info');
    expect(info).toHaveTextContent(
      '15% of the appointment remains unallocated.'
    );
    expect(info).toHaveTextContent('Total distribution: 85% · 42.5% FTE');

    await user.click(split.getByRole('button', { name: 'Add allocation' }));
    const added = split.getByLabelText('Funding source 3');
    expect(added.nextElementSibling).toBeNull();
    expect(preview).toHaveAccessibleName(/15% Open time$/);
    await user.selectOptions(added, '2');
    expect(preview).toHaveAccessibleName(
      'Allocation preview: 50% Project A, 35% Outside this plan, 15% Project B'
    );
    expect(split.queryByRole('status')).not.toBeInTheDocument();
    expect(preview.lastElementChild).toHaveStyle({
      backgroundColor: projectB.style.backgroundColor,
    });
    await user.click(
      split.getByRole('button', { name: 'Remove allocation 1' })
    );
    expect(preview).toHaveAccessibleName(
      'Allocation preview: 35% Outside this plan, 15% Project B, 50% Open time'
    );
    expect(split.getByLabelText('Funding source 1')).toHaveValue('outside');
    expect(split.getByLabelText('Appointment share 1 (%)')).toHaveValue('35');
    expect(split.getByLabelText('Funding source 2')).toHaveValue('2');
    expect(split.getByLabelText('Appointment share 2 (%)')).toHaveValue('15');
    expect(read().dirty).toBe(false);
  });

  it('opens the original distribution modal under StrictMode without resetting typed shares', async () => {
    const { user } = openWorkspace(
      fullYearPlan(),
      '?section=staffing',
      false,
      true
    );
    await user.click(
      await screen.findByRole('button', {
        name: /^100% Project A, edit funding for Alex Example/,
      })
    );
    const editor = within(
      screen.getByRole('dialog', { name: 'Alex Example funding' })
    );
    const share = editor.getByLabelText('Appointment share 1 (%)');
    await user.clear(share);
    await user.type(share, '75');
    expect(share).toHaveValue('75');
    expect(read().pendingEditor).toMatchObject({
      hasChanges: true,
      kind: 'allocation',
    });
    await user.click(editor.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.getByRole('button', {
        name: /^100% Project A, edit funding for Alex Example/,
      })
    ).toHaveFocus();
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
  });
  it('opens every active share of a midmonth split and excludes expired sources and zero shares', async () => {
    const plan = fullYearPlan();
    const appointment = plan.content.appointments[0];
    plan.content.fundingSources[0].endDate = '2026-04-12';
    appointment.allocations = [
      { ...appointment.allocations[0], percent: 0.4 },
      {
        ...appointment.allocations[0],
        fundingSourceId: 2,
        percent: 0.6,
        startDate: '2026-01-15',
      },
      { ...appointment.allocations[0], fundingSourceId: null, percent: 0 },
    ];
    const { user } = openWorkspace(plan);
    const bar = await screen.findByRole('button', {
      name: /^60% Project B, edit funding.*Jan 15.*Apr 12/,
    });
    await user.click(bar);
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-15');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-04-12');
    expect(screen.getAllByRole('combobox')).toHaveLength(2);
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('1');
    expect(screen.getByLabelText('Appointment share 1 (%)')).toHaveValue('40');
    expect(screen.getByLabelText('Funding source 2')).toHaveValue('2');
    expect(screen.getByLabelText('Appointment share 2 (%)')).toHaveValue('60');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(bar).toHaveFocus();

    await user.click(
      screen.getByRole('button', {
        name: /^40% Open time, edit funding.*Apr 13/,
      })
    );
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-04-13');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-12-31');
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('2');
    expect(screen.queryByLabelText('Funding source 2')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(read().draft.content.appointments[0].allocations).toEqual(
      appointment.allocations
    );
    expect(read().dirty).toBe(false);
  });

  it('shortens a bar by date alone, fills a gap from its open-time bar, and saves the exact days', async () => {
    const { user } = openWorkspace();
    await user.click(
      await screen.findByRole('button', {
        name: /^100% Project A, edit funding/,
      })
    );
    await chooseDate(user, 'Start date', '2026-02-16');
    await chooseDate(user, 'End date', '2026-08-14');
    expect(
      screen.getByRole('button', { name: /Jan 2026 Open time/ })
    ).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.getByRole('button', { name: /Feb 2026 Will change/ })
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(
      screen.getByRole('button', { name: 'Replace selected dates' })
    );
    const gap = await screen.findByRole('button', {
      name: /^100% Open time, edit funding.*Jan 1.*Feb 15/,
    });
    expect(
      screen.getByRole('button', {
        name: /^100% Project A, edit funding.*Feb 16.*Aug 14/,
      })
    ).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: /^100% Open time, edit funding.*Aug 15.*Dec 31/,
      })
    ).toBeVisible();
    await user.click(gap);
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-02-15');
    expect(screen.queryByLabelText('Funding source 1')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add allocation' }));
    expect(screen.getByLabelText('Appointment share 1 (%)')).toHaveValue('100');
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await user.click(
      screen.getByRole('button', { name: 'Replace selected dates' })
    );
    await screen.findByRole('button', {
      name: /^100% Project B, edit funding.*Jan 1.*Feb 15/,
    });
    await user.click(screen.getByRole('button', { name: 'Save plan' }));
    await screen.findByRole('button', { name: '✓ Saved' });
    expect(
      workspace.server.read().stored!.content.appointments[0].allocations
    ).toEqual([
      {
        endDate: '2026-08-14',
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-02-16',
      },
      {
        endDate: '2026-02-15',
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-01-01',
      },
    ]);
  });

  it('saves an entire appointment through the distribution modal', async () => {
    const plan = fullYearPlan();
    const { user } = openWorkspace(plan);
    await user.click(
      await screen.findByRole('button', {
        name: /^100% Project A, edit funding for Alex Example/,
      })
    );
    await user.click(
      screen.getByRole('button', { name: 'Entire appointment' })
    );
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await user.click(
      screen.getByRole('button', { name: 'Replace entire appointment' })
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

  it('honors a source worksheet date anchor and clears it for a later month link', async () => {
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
    await openJuly();
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-07-01');
    expect(screen.getByLabelText('End date')).toHaveValue('2026-07-14');
    expect(screen.getByLabelText('Funding source 1')).toHaveValue('1');
    expect(history.location.search).not.toContain('fundingDate');
    expect(read().dirty).toBe(false);
  });

  it('focuses the start date and returns to the funding bar after Escape discards typing', async () => {
    const plan = fullYearPlan();
    const { user } = openWorkspace(plan);
    const dialog = await openJuly();
    expect(screen.getByLabelText('Start date')).toHaveFocus();
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      screen.getByRole('button', {
        name: /^100% Project A, edit funding for Alex Example/,
      })
    ).toHaveFocus();
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
  });

  it('labels partial and open ranges honestly and discards changes with the close button', async () => {
    const plan = fullYearPlan();
    const { user } = openWorkspace(plan);
    await openJuly();
    await chooseDate(user, 'Start date', '2026-08-01');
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
      screen.getByRole('button', {
        name: /^100% Project A, edit funding for Alex Example/,
      })
    ).toHaveFocus();
    expect(read().draft.content.appointments[0].allocations).toEqual(
      plan.content.appointments[0].allocations
    );
    expect(read()).toMatchObject({ dirty: false, revision: 0 });
  });

  it('replaces July through September, preserves both sides and actuals, and saves the resulting schedule', async () => {
    const plan = fullYearPlan();
    const { history, user } = openWorkspace(plan);
    await openJuly();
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
      await screen.findByRole('region', { name: 'Alex Example alerts' })
    ).toBeVisible();
    await openJuly();
    expect(screen.queryByLabelText('Funding source 1')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add allocation' }));
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    expect(screen.getByLabelText('Appointment share 1 (%)')).toHaveValue('100');
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    const { appointments, fundingSources } = read().draft.content;
    const july = { endDate: '2026-07-31', startDate: '2026-07-01' };
    const periods = staffingPeriods(appointments[0], fundingSources, july);
    let nextDay = parseISO(july.startDate);
    for (const period of periods) {
      expect(parseISO(period.startDate)).toEqual(nextDay);
      expect(totalShare(eligibleShares(period, fundingSources))).toBe(1);
      nextDay = addDays(parseISO(period.endDate), 1);
    }
    expect(nextDay).toEqual(parseISO('2026-08-01'));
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
    await openJuly();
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
    await openJuly();
    expect(
      screen.getByText(/This period has no active appointment dates/)
    ).toHaveTextContent(
      'Use Edit appointment to change the appointment dates first.'
    );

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
  });

  it('explains an expired source in an active month and allows replacing it', async () => {
    const plan = fullYearPlan();
    plan.content.fundingSources[0].endDate = '2026-06-30';
    const { user } = openWorkspace(plan);
    await openJuly();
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
      screen.getByRole('region', { name: 'Alex Example monthly funding' })
    ).toHaveTextContent('Open time');
    await openJuly();
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
    expect(
      within(
        screen.getByRole('region', { name: 'Alex Example monthly funding' })
      ).getByRole('group', { name: /Jul .*100% Project B/ })
    ).toBeVisible();
  });

  it.each([0.25, 0.123_456_789_012_345])(
    'defaults a new share to the exact remainder of %s, including outside funding',
    async (percent) => {
      const plan = fullYearPlan();
      plan.content.appointments[0].allocations[0].percent = percent;
      plan.content.appointments[0].allocations[0].fundingSourceId = null;
      const { user } = openWorkspace(plan);
      await openJuly();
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
    await openJuly();
    for (const value of ['', 'not a percentage', '0x64', '-10', '150']) {
      const input = screen.getByLabelText('Appointment share 1 (%)');
      await user.clear(input);
      if (value) {
        await user.type(input, value);
      }
      expect(screen.getByRole('button', { name: /^Replace / })).toBeDisabled();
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
    await openJuly();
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
    await openJuly();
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
    const warning = within(
      screen.getByRole('region', { name: 'Funding split' })
    ).getByRole('status');
    expect(warning).toHaveClass('alert-warning');
    expect(warning).toHaveTextContent(
      'Funding exceeds the appointment by 50%.'
    );
    expect(warning).toHaveTextContent('Total distribution: 150% · 0% FTE');
    expect(
      screen.getByRole('img', { name: /^Allocation preview: .*150% assigned$/ })
    ).toHaveClass('outline-error');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(read().draft).toEqual(plan);
    await openJuly();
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
    await openJuly();
    await user.click(
      screen.getByRole('button', { name: 'Through appointment end' })
    );
    expect(screen.getByLabelText('End date')).toBeDisabled();
    expect(screen.getByText('Uses appointment end')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Funding source 1'), '2');
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    expect(read().draft.content.appointments[0].allocations).toEqual([
      {
        endDate: '2026-06-30',
        fundingSourceId: 1,
        percent: 1,
        startDate: '2026-01-01',
      },
      {
        endDate: null,
        fundingSourceId: 2,
        percent: 1,
        startDate: '2026-07-01',
      },
    ]);
    await openJuly();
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
    expect(
      screen.getByRole('img', { name: 'Allocation preview: 100% Open time' })
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Replace / }));
    expect(read().draft.content.appointments[0].allocations).toEqual([]);
    expect(
      screen.getByText(/No in-plan funding sources are assigned/)
    ).toBeInTheDocument();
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
    await openJuly();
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
    await openJuly();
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
    const alerts = within(
      await screen.findByRole('region', { name: 'Alex Example alerts' })
    );
    await user.click(
      alerts.getByRole('button', {
        name: 'More about appointment funding warnings',
      })
    );
    expect(
      alerts.getByRole('heading', { name: /^Not fully funded/ })
    ).toBeVisible();
    expect(alerts.getByText(/100% unassigned/)).toBeVisible();
    await user.click(alerts.getByRole('button', { name: 'Next warning' }));
    expect(
      alerts.getByRole('heading', { name: /^Overallocated funding/ })
    ).toBeVisible();
    expect(alerts.getByText(/200% assigned/)).toBeVisible();
  });
});
