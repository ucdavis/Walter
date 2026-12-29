import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectionSaveFeedback } from '@/components/projections/ProjectionSaveControls.tsx';
import { ProjectionSessionProvider } from '@/components/projections/ProjectionSession.tsx';
import { RefreshDialog } from '@/components/projections/RefreshDialog.tsx';
import type {
  Projection,
  ProjectionSeedResponse,
} from '@/queries/projections.ts';
import { createProjectionPersistenceDouble } from '@/test/helpers/projectionPersistence.ts';
import {
  addSeedPerson,
  createRefreshExample,
  seedFor,
} from '@/test/helpers/projectionRefresh.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Host() {
  const [open, setOpen] = useState(true);
  const [review, setReview] = useState<string[] | null>(null);
  return (
    <>
      {open && (
        <RefreshDialog onClose={() => setOpen(false)} onRefreshed={setReview} />
      )}
      <pre>{review?.join('\n')}</pre>
      <ProjectionSaveFeedback onNavigate={() => {}} search={{}} />
    </>
  );
}

function openDialog(
  plan: Projection = createRefreshExample(),
  seed: ProjectionSeedResponse = seedFor(createRefreshExample()),
  sourceFails = false
) {
  const server = createProjectionPersistenceDouble(plan);
  server.setSource(seed);
  server.setSourceFails(sourceFails);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ProjectionSessionProvider initialPlan={plan} persistence={server}>
        <Host />
      </ProjectionSessionProvider>
    </QueryClientProvider>
  );
  return { server, user: userEvent.setup() };
}

const dialog = () =>
  screen.queryByRole('dialog', { name: 'Refresh from source' });
const refreshButton = () =>
  screen.findByRole('button', { name: 'Refresh plan' });

describe('RefreshDialog', () => {
  it('previews dates, people and balances, then refreshes', async () => {
    const seed = seedFor(createRefreshExample());
    seed.draft.content.comparison.appointments[0].fte = 0.6;
    seed.draft.content.fundingSources[0].budgets[0].budget += 1000;
    const { server, user } = openDialog(createRefreshExample(), seed);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Loading source data...'
    );
    const refresh = await refreshButton();
    expect(dialog()).toHaveTextContent(
      'Source data as of Mar 10, 2026. The plan will run from Mar 2026 through Dec 2026.'
    );
    expect(
      screen.getByRole('table', { name: 'Alex Example' })
    ).toHaveTextContent('Appointment FTE50%60%');
    expect(
      screen.getByRole('table', { name: 'Balance at end of plan' })
    ).toHaveTextContent('Project A');
    expect(screen.queryByRole('heading', { name: 'Needs review' })).toBeNull();
    await user.click(refresh);
    await waitFor(() => expect(dialog()).toBeNull());
    expect(server.read().refreshes).toHaveLength(1);
    expect(server.read().stored!.content.appointments[0].fte).toBe(0.6);
  });

  it('lists budget adjustments that will be removed', async () => {
    const plan = createRefreshExample();
    plan.content.fundingSources[0].balanceAdjustment = 10_000;
    openDialog(plan);
    await refreshButton();
    expect(
      screen.getByRole('table', { name: 'Budget adjustments for Project A' })
    ).toHaveTextContent('Available balance+$10,000.00PPM budget');
  });

  it('lists what needs review', async () => {
    const plan = createRefreshExample();
    const [person] = plan.content.appointments;
    Object.assign(person, { colaRate: 0.03, monthlySalary: 12_000 });
    plan.content.appointments.push({
      ...person,
      employeeId: 'GONE',
      id: 102,
      name: 'Gone Person',
    });
    plan.content.lastAppointmentId = 102;
    plan.content.fundingSources[1].projectNumber = 'GONE';
    openDialog(plan, seedFor(createRefreshExample(), '2026-08-15T00:00:00Z'));
    await refreshButton();
    const review = screen.getByRole('list', { name: 'Needs review' });
    expect(review).toHaveTextContent(
      'Gone Person is not in the current UCPath data. Their last known values stay in the plan.'
    );
    expect(review).toHaveTextContent(
      "Alex Example's edited salary goes from $144,000.00 to $148,320.00 a year to include a raise since the last refresh."
    );
    expect(review).toHaveTextContent(
      "Gone Person's salary goes from $144,000.00 to $148,320.00 a year"
    );
  });

  it('warns that a missing project keeps an old balance', async () => {
    const plan = createRefreshExample();
    plan.content.fundingSources[1].projectNumber = 'GONE';
    const { user } = openDialog(plan);
    const refresh = await refreshButton();
    const text =
      'PPM has no current data for this project, so its balance is still from Jan 1, 2026. Any spending since then is not included.';
    const warning = screen.getByRole('heading', {
      name: 'Balance may be too high: Project B',
    });
    expect(warning.parentElement).toHaveTextContent(text);
    expect(
      screen.queryByRole('list', { name: 'Needs review' })
    ).not.toHaveTextContent('PPM has no current data');
    const table = screen.getByRole('table', { name: 'Balance at end of plan' });
    expect(
      within(table).getByRole('row', { name: /Project B/ })
    ).toHaveTextContent('Balance from Jan 1, 2026; may be too high');
    expect(
      within(table).getByRole('row', { name: /Project A/ })
    ).not.toHaveTextContent('may be too high');

    await user.click(refresh);
    await screen.findByText(
      new RegExp(`Balance may be too high: Project B. ${text}`)
    );
  });

  it('explains a kept split and a returning person', async () => {
    const plan = createRefreshExample();
    const [person] = plan.content.appointments;
    person.allocations = [
      { endDate: null, fundingSourceId: 2, percent: 1, startDate: null },
    ];
    plan.content.comparison.appointments = [];
    const seed = seedFor(createRefreshExample());
    seed.draft.content.fundingSources =
      seed.draft.content.fundingSources.filter(({ id }) => id !== 11);
    openDialog(plan, seed);
    await refreshButton();
    const review = screen.getByRole('list', { name: 'Needs review' });
    expect(review).toHaveTextContent(
      'Alex Example is back in the UCPath data. Any values that differ stay in the plan and are listed in Plan changes.'
    );
    expect(review).toHaveTextContent(
      "Alex Example is paid from a project that is not in the current PPM data. The plan's split stays."
    );
  });

  it('says edited funding splits stay and names those that differ', async () => {
    const plan = createRefreshExample();
    plan.content.appointments[0].allocations = [
      { endDate: null, fundingSourceId: 2, percent: 1, startDate: null },
    ];
    openDialog(plan);
    await refreshButton();
    expect(dialog()).toHaveTextContent(
      "Funding splits you edited in this plan don't change."
    );
    expect(
      screen.getByRole('list', { name: 'Still different from UCPath' })
    ).toHaveTextContent('Alex Example');
  });

  it('names nobody when every funding split matches the source', async () => {
    openDialog();
    await refreshButton();
    expect(dialog()).toHaveTextContent(
      "Funding splits you edited in this plan don't change."
    );
    expect(
      screen.queryByRole('list', { name: 'Still different from UCPath' })
    ).toBeNull();
  });

  it('requires pay for a new person without a salary', async () => {
    const seed = seedFor(createRefreshExample());
    addSeedPerson(seed, {
      employeeId: 'E2',
      id: 2,
      monthlySalary: null,
      sourceId: 12,
    });
    const { server, user } = openDialog(createRefreshExample(), seed);
    const refresh = await refreshButton();
    const salary = screen.getByRole('textbox', {
      name: 'Annual salary for Person E2',
    });
    expect(refresh).toBeDisabled();
    expect(salary).not.toBeInvalid();
    await user.type(salary, '-5');
    expect(refresh).toBeDisabled();
    expect(salary).toBeInvalid();
    expect(salary).toHaveAccessibleDescription(
      'Enter a salary of zero or more, with up to two decimal places.'
    );
    await user.clear(salary);
    await user.type(salary, '60,000');
    expect(salary).not.toBeInvalid();
    await user.click(refresh);
    await waitFor(() => expect(dialog()).toBeNull());
    expect(
      server.read().refreshes[0].content.appointments[1].monthlySalary
    ).toBe(5000);
  });

  it('reports a load failure and retries', async () => {
    const { server, user } = openDialog(undefined, undefined, true);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Source data could not be loaded. Your plan is unchanged.'
    );
    server.setSourceFails(false);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await refreshButton()).toBeEnabled();
  });

  it('stays open when the refresh request fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { server, user } = openDialog();
    server.setOutcome('failure');
    await user.click(await refreshButton());
    await waitFor(() =>
      expect(dialog()).toHaveTextContent('Refresh was not confirmed.')
    );
    expect(await refreshButton()).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText(/Refresh was not confirmed/)).toBeNull();
  });

  it('hands a conflict to the conflict dialog without changing the plan', async () => {
    const { server, user } = openDialog();
    const refresh = await refreshButton();
    server.editRemotely();
    const { stored } = server.read();
    await user.click(refresh);
    expect(
      await screen.findByRole('dialog', { name: 'This plan has changed' })
    ).toBeVisible();
    expect(dialog()).toBeNull();
    expect(server.read().stored).toEqual(stored);
  });

  it('cancels without a request', async () => {
    const { server, user } = openDialog();
    await refreshButton();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(dialog()).toBeNull();
    expect(server.read().refreshes).toEqual([]);
  });
});
