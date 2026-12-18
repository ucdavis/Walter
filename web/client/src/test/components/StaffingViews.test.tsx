import {
  cleanup,
  fireEvent,
  render,
  screen,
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
  shareOf,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
import { paintPeriods } from '@/components/projections/staffing/directFunding.ts';
import {
  scenarioFor,
  team,
} from '@/components/projections/staffing/teamFunding.ts';
import { computePiProjection } from '@/lib/piProjection.ts';

const histories: ReturnType<typeof createMemoryHistory>[] = [];
afterEach(() => {
  cleanup();
  for (const history of histories) {
    history.destroy();
  }
  histories.length = 0;
});
function setup(view: string, plan = createSalaryExample()) {
  const history = createMemoryHistory({
    initialEntries: [
      '/projections/TEST-PI/1?section=staffing&staffingView=' + view,
    ],
  });
  histories.push(history);
  const workspace = createProjectionWorkspaceHarness({ history, plan });
  render(<RouterProvider router={workspace.router} />);
  return { read: workspace.read, user: userEvent.setup() };
}
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const proposed = () =>
  within(screen.getByRole('region', { name: 'Proposed funding' }));
const forecast = { endDate: '2026-12-31', startDate: '2026-01-01' };

describe('staffing view comparison', () => {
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
  it('explains a missing budget separately from a gap and excludes the earlier split from the preview', async () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    fundingSources[1].projectType = 'Sponsored';
    fundingSources[1].budgets = [];
    appointments[0].cbrRate = 0.3;
    appointments[0].allocations[1].endDate = '2026-02-01';
    fundingSources[1].endDate = '2026-02-01';
    const { read, user } = setup('guided', plan);
    await user.click(
      await screen.findByText(/Missing salary and fringe budget/)
    );
    expect(screen.getByText(/no recorded budget/)).toBeVisible();
    expect(screen.getByText(/Project B ends/)).toBeVisible();
    await user.click(await button(/^Change funding for Alex Example, Feb/));
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByLabelText('Start date')).toHaveValue('2026-02-02');
    await user.click(await button('Choose funding'));
    await user.click(await button('Cover 50% outside'));
    await user.click(await button('Review changes'));
    expect(dialog.queryByText(/Missing salary/)).not.toBeInTheDocument();
    expect(read().pendingEditor?.hasChanges).toBe(true);
    expect(read().dirty).toBe(false);
    await user.click(await button('Apply to draft'));
    await user.click(await button('C · Worksheet'));
    await button('Edit worksheet for Alex Example');
    expect(read().dirty).toBe(true);
    expect(read().draft.content.appointments[0].allocations).toContainEqual({
      endDate: '2026-06-30',
      fundingSourceId: null,
      percent: 0.5,
      startDate: '2026-02-02',
    });
    await user.click(await button('Current'));
    expect(await button('Edit distribution for Alex Example')).toBeVisible();
  });
  it('moves half of one share without disturbing another share or the surrounding months', async () => {
    const { read, user } = setup('calendar');
    await user.click(await button(/^Move funding for Alex Example, Mar/));
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Move to' }),
      'outside'
    );
    await user.click(await button('Half (25%)'));
    expect(screen.getByText(/After the move/)).toBeVisible();
    await user.click(await button('Apply to draft'));
    const { appointments, fundingSources } = read().draft.content;
    const periods = staffingPeriods(appointments[0], fundingSources, forecast);
    expect(
      periods.map((p) => [p.startDate, p.endDate, shareOf(p.shares, null)])
    ).toEqual([
      ['2026-01-01', '2026-02-28', 0],
      ['2026-03-01', '2026-03-31', 0.25],
      ['2026-04-01', '2026-06-30', 0],
    ]);
    expect(shareOf(periods[1].shares, 2)).toBe(0.5);
  });
  it('splits the worksheet by date, rejects invalid typing and applies only edited rows without rounding duplicate shares', async () => {
    const plan = createSalaryExample();
    const allocations = plan.content.appointments[0].allocations;
    allocations[0].percent = 1 / 3;
    allocations.push({ ...allocations[0], percent: 1 / 6 });
    const { read, user } = setup('worksheet', plan);
    await user.click(await button('Edit worksheet for Alex Example'));
    fireEvent.change(screen.getByLabelText('Start a new period on'), {
      target: { value: '2026-03-16' },
    });
    await user.click(await button('Split row'));
    const cell = screen.getByLabelText(/^Project B · Mar/);
    fireEvent.change(cell, { target: { value: 'abc' } });
    expect(await button('Apply to draft')).toBeDisabled();
    fireEvent.change(cell, { target: { value: '25' } });
    fireEvent.change(screen.getByLabelText(/^Outside this plan · Mar/), {
      target: { value: '25' },
    });
    await user.click(await button('Apply to draft'));
    const { appointments, fundingSources } = read().draft.content;
    const periods = staffingPeriods(appointments[0], fundingSources, forecast);
    expect(periods[0].endDate).toBe('2026-03-15');
    expect(
      periods[1].shares
        .filter((s) => s.fundingSourceId === 1)
        .map((s) => s.percent)
    ).toEqual([1 / 3, 1 / 6]);
    expect(shareOf(periods[1].shares, null)).toBe(0.25);
  });
  it('paints only the open days across an expiring split and can undo the entire range', async () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    fundingSources[1].endDate = '2026-02-01';
    const { read, user } = setup('paint', plan);
    await user.click(await button('Project A'));
    fireEvent.click(await button(/^Select Feb 2026 for Alex/), { detail: 0 });
    fireEvent.click(await button(/^Select Apr 2026 for Alex/), {
      detail: 0,
      shiftKey: true,
    });
    expect(read().dirty).toBe(false);
    expect(screen.getByText('Preview')).toBeVisible();
    await user.click(await button('Apply to draft'));
    const periods = staffingPeriods(
      read().draft.content.appointments[0],
      fundingSources,
      forecast
    );
    expect(
      periods.map((p) => [p.startDate, p.endDate, shareOf(p.shares, 1)])
    ).toEqual([
      ['2026-01-01', '2026-02-01', 0.5],
      ['2026-02-02', '2026-04-30', 1],
      ['2026-05-01', '2026-06-30', 0.5],
    ]);
    await user.click(await button('Undo'));
    expect(read().draft.content.appointments[0]).toEqual(appointments[0]);
    expect(read().dirty).toBe(false);
    await user.click(await button('Redo'));
    expect(
      staffingPeriods(
        read().draft.content.appointments[0],
        fundingSources,
        forecast
      )
    ).toEqual(periods);
  });
  it('rescales other shares proportionally and rejects a partially available source without applying a partial edit', () => {
    const { appointments, fundingSources } = createSalaryExample().content;
    fundingSources[0].startDate = '2026-02-20';
    const periods = staffingPeriods(appointments[0], fundingSources, forecast);
    const invalid = paintPeriods(periods, forecast, fundingSources, 1, 1);
    expect(invalid.changes).toEqual([]);
    expect(invalid.error).toContain('starts Feb 20, 2026');
    const change = paintPeriods(periods, forecast, fundingSources, null, 0.5);
    expect(change.changes.map((p) => p.shares.map((s) => s.percent))).toEqual([
      [0.5, 0.5],
      [0.5, 0.25, 0.25],
    ]);
  });
  it('compares a half share, applies to the draft directly and offers undo and redo', async () => {
    const { read, user } = setup('choices');
    await user.click(await button('Half (25%)'));
    expect(read().dirty).toBe(false);
    await user.click(await button(/Outside this plan.*Assign/));
    expect(await button('Change this split')).toBeVisible();
    const outside = () =>
      shareOf(
        read().draft.content.appointments[0].allocations.filter(
          (a) => a.startDate === forecast.startDate
        ),
        null
      );
    expect(outside()).toBe(0.25);
    await user.click(await button('Undo'));
    expect(read().dirty).toBe(false);
    await user.click(await button('Redo'));
    expect(outside()).toBe(0.25);
  });
  it('offers reductions for overassigned time and shows the new shares before choosing', async () => {
    const plan = createSalaryExample();
    plan.content.appointments[0].allocations[0].percent = 0.75;
    const { read, user } = setup('choices', plan);
    expect(
      await screen.findByText('Which share should be smaller?')
    ).toBeVisible();
    expect(screen.getByText(/75% → 50% of appointment/)).toBeVisible();
    await user.click(await button(/Project B.*Reduce by 25%/));
    const { appointments, fundingSources } = read().draft.content;
    const [period] = staffingPeriods(appointments[0], fundingSources, forecast);
    expect(shareOf(period.shares, 2)).toBe(0.25);
    expect(totalShare(period.shares)).toBe(1);
    expect(await button('Change this split')).toBeVisible();
  });
  it('changes only the neighboring shares and selected dates when using the Blocks divider', async () => {
    const plan = createSalaryExample();
    const a = plan.content.appointments[0];
    a.allocations[1].percent = 0.3;
    a.allocations.push({
      ...a.allocations[0],
      fundingSourceId: null,
      percent: 0.2,
    });
    const { read, user } = setup('blocks', plan);
    await user.click(await button(/^Alex Example, /));
    await user.click(await button(/Edit dates/));
    fireEvent.change(screen.getByLabelText('Start date'), {
      target: { value: '2026-03-12' },
    });
    fireEvent.change(screen.getByLabelText('End date'), {
      target: { value: '2026-04-01' },
    });
    const grip = screen.getByRole('slider', {
      name: 'Adjust Project A and Project B',
    });
    fireEvent.keyDown(grip, { key: 'ArrowRight', shiftKey: true });
    expect(grip).toHaveAttribute('aria-valuetext', '55%');
    expect(read().dirty).toBe(false);
    await user.click(await button('Apply to draft'));
    const [member] = team(read().draft, forecast);
    expect(
      member.periods.map((p) => [p.startDate, p.endDate, shareOf(p.shares, 1)])
    ).toEqual([
      ['2026-01-01', '2026-03-11', 0.5],
      ['2026-03-12', '2026-04-01', 0.55],
      ['2026-04-02', '2026-06-30', 0.5],
    ]);
    expect(shareOf(member.periods[1].shares, 2)).toBeCloseTo(0.25);
    expect(shareOf(member.periods[1].shares, null)).toBe(0.2);
    await user.click(await button('Undo'));
    expect(read().dirty).toBe(false);
  });
  it('moves part of a Board card to Outside and prevents charging an expired project', async () => {
    const plan = createSalaryExample();
    plan.content.fundingSources[1].endDate = '2026-02-01';
    const { read, user } = setup('board', plan);
    fireEvent.change(await screen.findByLabelText('Starting'), {
      target: { value: '2026-02-17' },
    });
    const open = screen.getByRole('region', { name: 'Open time column' });
    await user.click(
      within(open).getByRole('button', { name: /Alex Example.*50%/ })
    );
    await user.click(await button('Half (25%)'));
    expect(
      screen.queryByRole('button', { name: /Move 25% here · Project B/ })
    ).toBeNull();
    await user.click(await button('Move 25% here · Outside this plan'));
    const [m] = team(read().draft, forecast);
    expect(m.periods.at(-1)?.startDate).toBe('2026-02-17');
    expect(shareOf(m.periods.at(-1)!.shares, null)).toBe(0.25);
    await user.click(await button('Undo'));
    expect(read().dirty).toBe(false);
  });
  it('compares a team change without editing the draft, and restores both people in one undo', async () => {
    const plan = createSalaryExample();
    const people = plan.content.appointments;
    people[0].allocations.pop();
    people.push({
      ...people[0],
      allocations: [],
      id: 102,
      name: 'Robin Example',
    });
    const { read, user } = setup('scenario', plan);
    await button('Apply to 2 appointments');
    const include = screen.getByRole('checkbox', {
      name: 'Include Robin Example',
    });
    await user.click(include);
    expect(await button('Apply to 1 appointment')).toBeEnabled();
    await user.click(include);
    await user.click(await button('Current draft'));
    expect(await button('Apply to 2 appointments')).toBeDisabled();
    expect(read().dirty).toBe(false);
    await user.click(await button('What if'));
    await user.click(await button('Apply to 2 appointments'));
    const totals = () =>
      team(read().draft, forecast).map((m) => totalShare(m.periods[0].shares));
    expect(totals()).toEqual([1, 1]);
    await user.click(await button('Undo'));
    expect(totals()).toEqual([0.5, 0]);
    expect(read().dirty).toBe(false);
    await user.click(await button('Redo'));
    expect(totals()).toEqual([1, 1]);
  });
  it('limits a scenario to eligible days and preserves existing outside time and the other sources', () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    appointments[0].allocations[1].fundingSourceId = null;
    fundingSources[1].startDate = '2026-02-15';
    fundingSources[1].endDate = '2026-05-08';
    const [member] = team(plan, forecast);
    const { changes, limited } = scenarioFor(
      member,
      fundingSources,
      forecast,
      1,
      2,
      0.5
    );
    expect(limited).toBe(true);
    expect(changes).toEqual([
      {
        endDate: '2026-05-08',
        shares: [
          { fundingSourceId: 1, percent: 0.25 },
          { fundingSourceId: null, percent: 0.5 },
          { fundingSourceId: 2, percent: 0.25 },
        ],
        startDate: '2026-02-15',
      },
    ]);
    expect(
      scenarioFor(member, fundingSources, forecast, 'open', 2, 1).changes
    ).toEqual([]);
  });
  it('prices a gap to the last covered day and previews a second payer without changing the draft', async () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    appointments[0].allocations = [];
    fundingSources[0].projectType = 'Internal';
    const { read, user } = setup('ask', plan);
    await user.click(
      await button('How long can Project A cover Alex Example?')
    );
    expect(proposed().getByText(/Jan 1 .* Apr 30/)).toBeInTheDocument();
    await user.click(await button('Use Project B for the rest'));
    expect(proposed().getByText(/May 1 .* Jun 30/)).toBeInTheDocument();
    expect(read().dirty).toBe(false);
    await user.click(await button('Compare with draft'));
    expect(await button('Apply to draft')).toBeDisabled();
    await user.click(await button('Show proposal'));
    await user.click(await button('Apply to draft'));
    const periods = team(read().draft, forecast)[0].periods;
    expect(
      periods.map((p) => [p.startDate, p.endDate, p.shares[0].fundingSourceId])
    ).toEqual([
      ['2026-01-01', '2026-04-30', 1],
      ['2026-05-01', '2026-06-30', 2],
    ]);
    await user.click(await button('Undo'));
    expect(read().dirty).toBe(false);
  });
  it('asks which appointment when names collide and keeps unsupported dates and ratios out of the draft', async () => {
    const plan = createSalaryExample();
    const [first] = plan.content.appointments;
    plan.content.appointments.push({
      ...first,
      allocations: [],
      id: 102,
      positionNumber: 'SECOND',
    });
    const { read, user } = setup('desk', plan);
    const send = async (input: string) => {
      const box = await screen.findByRole('textbox', { name: 'Ask Walter' });
      fireEvent.change(box, { target: { value: input } });
      await user.click(await button('Send message'));
    };
    await send('Split Alex 60/40 between Project A and Project B');
    expect(
      await screen.findByText('Which appointment do you mean?')
    ).toBeInTheDocument();
    await user.click(await button('Alex Example · SECOND'));
    await send('Split 60/50 between Project A and Project B');
    expect(await screen.findByText(/add up to 100%/)).toBeInTheDocument();
    expect(screen.queryByText('Apply to draft')).toBeNull();
    await send('Split Alex 60/40 between Project A and Project B');
    await user.click(await button('Alex Example · SECOND'));
    await send(
      'Split 60/40 between Project A and Project B starting 2027-08-01'
    );
    expect(screen.queryByText('Apply to draft')).toBeNull();
    expect(read().dirty).toBe(false);
  });
  it('previews an exact dated change from chat and leaves prior days intact', async () => {
    const { read, user } = setup('desk');
    const box = await screen.findByRole('textbox', { name: 'Ask Walter' });
    fireEvent.change(box, {
      target: {
        value:
          'Split Alex 60/40 between Project A and outside starting 2026-03-09',
      },
    });
    await user.click(await button('Send message'));
    await user.click(await button('Apply to draft'));
    const [first, second] = team(read().draft, forecast)[0].periods;
    expect(first.endDate).toBe('2026-03-08');
    expect(shareOf(first.shares, 2)).toBe(0.5);
    expect(shareOf(second.shares, 1)).toBe(0.6);
    expect(shareOf(second.shares, null)).toBe(0.4);
    await user.click(await button('Edit manually'));
    expect(await button('Edit worksheet for Alex Example')).toBeEnabled();
    await user.click(await button('Back to assistant'));
    expect(
      await screen.findByRole('textbox', { name: 'Ask Walter' })
    ).toBeInTheDocument();
  });
  it('groups the same expiring source and fills only the gaps, preserving existing outside funding', async () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    const first = appointments[0];
    fundingSources[1].endDate = '2026-02-01';
    first.allocations[1].endDate = '2026-02-01';
    appointments.push({
      ...first,
      allocations: [
        { ...first.allocations[0], fundingSourceId: null },
        first.allocations[1],
      ],
      id: 102,
      name: 'Robin Example',
    });
    const { read, user } = setup('review', plan);
    expect(
      await screen.findByRole('heading', { name: 'Project B ends Feb 1, 2026' })
    ).toBeInTheDocument();
    await user.click(await button('Cover these gaps together'));
    await user.click(await button('Project A'));
    expect(read().dirty).toBe(false);
    await user.click(await button('Apply to draft'));
    const people = team(read().draft, forecast);
    expect(people.map((m) => shareOf(m.periods.at(-1)!.shares, 1))).toEqual([
      1, 0.5,
    ]);
    expect(shareOf(people[1].periods.at(-1)!.shares, null)).toBe(0.5);
    await user.click(await button('Undo'));
    expect(read().dirty).toBe(false);
  });
  it('keeps later budget warnings off appointments that already left a shared project', async () => {
    const plan = createSalaryExample();
    const { appointments, fundingSources } = plan.content;
    fundingSources[0].projectType = 'Internal';
    appointments[0].allocations = [
      { ...appointments[0].allocations[0], percent: 1 },
    ];
    appointments.push({
      ...appointments[0],
      endDate: '2026-01-31',
      id: 102,
      name: 'Robin Example',
    });
    setup('review', plan);
    const topics = await screen.findByRole('navigation', {
      name: 'Review topics',
    });
    const alert = within(topics).getByRole('button', {
      name: /Project A · Below zero/,
    });
    expect(alert).toHaveTextContent('1 appointment');
    const rows = screen.getByRole('region', { name: 'Under review' });
    expect(rows).toHaveTextContent('Alex Example');
    expect(rows).not.toHaveTextContent('Robin Example');
  });
  it('shows separate current and proposed cards for a handoff and applies both dates in one undoable change', async () => {
    const plan = createSalaryExample();
    plan.content.appointments[0].allocations = [];
    plan.content.fundingSources[0].projectType = 'Internal';
    const { read, user } = setup('cards', plan);
    const timeline = await screen.findByRole('region', {
      name: 'Team funding timeline',
    });
    expect(
      screen.queryByRole('region', { name: 'Funding conversation' })
    ).toBeNull();
    await user.click(
      within(timeline).getByRole('button', { name: /Alex Example.*Open time/ })
    );
    const panel = within(timeline).getByRole('region', {
      name: 'Funding conversation',
    });
    await user.click(await button('How long can a fund cover it?'));
    await user.click(await button('Project A'));
    expect(within(panel).getAllByRole('article')).toHaveLength(1);
    await user.click(await button('Use Project B for the rest'));
    const cards = within(panel).getAllByRole('article');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent(
      /Current.*Open time.*Proposed.*Project A/
    );
    expect(cards[1]).toHaveTextContent(
      /Current.*Open time.*Proposed.*Project B/
    );
    await user.click(await button('Show draft on timeline'));
    expect(await button('Apply to draft')).toBeDisabled();
    expect(read().dirty).toBe(false);
    await user.click(await button('Show proposal on timeline'));
    await user.click(await button('Apply to draft'));
    expect(
      team(read().draft, forecast)[0].periods.map(
        (p) => p.shares[0].fundingSourceId
      )
    ).toEqual([1, 2]);
    await user.click(await button('Undo'));
    expect(read().dirty).toBe(false);
  });
  it('opens the warning walkthrough on request and leaves the unresolved person in the group', async () => {
    const plan = createSalaryExample();
    const [first] = plan.content.appointments;
    first.allocations = [];
    plan.content.appointments.push({
      ...first,
      id: 102,
      name: 'Robin Example',
    });
    const { read, user } = setup('cards', plan);
    await user.click(await button('1 staffing warning'));
    const walkthrough = await screen.findByRole('region', {
      name: 'Warning walkthrough',
    });
    await user.click(
      within(walkthrough).getByRole('button', { name: /Alex Example/ })
    );
    await user.click(await button('Cover the gap'));
    await user.click(await button('Outside this plan'));
    await user.click(await button('Apply to draft'));
    expect(
      await screen.findByText(/Open time remains for 1 appointment/)
    ).toBeInTheDocument();
    expect(within(walkthrough).queryByText(/Alex Example/)).toBeNull();
    expect(walkthrough).toHaveTextContent('Robin Example');
    await user.click(await button('Leave warning walkthrough'));
    await button('Examples');
    await user.click(await button('Undo'));
    expect(read().dirty).toBe(false);
  });
});
