import { chooseDate } from '@/test/helpers/datePicker.ts';
import { createRef } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import {
  createBrowserHistory,
  createMemoryHistory,
  RouterProvider,
  type RouterHistory,
} from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ProjectionSessionProvider,
  useProjectionSession,
} from '@/components/projections/ProjectionSession.tsx';
import {
  ProjectionWorkspace,
  type ProjectionWorkspaceHandle,
} from '@/components/projections/ProjectionWorkspace.tsx';
import {
  createSalaryExample,
  createAppointmentLookupsExample,
} from '@/test/fixtures/projections.ts';
import { createProjectionWorkspaceHarness } from '@/test/helpers/projectionWorkspace.tsx';
import { createProjectionPersistenceDouble } from '@/test/helpers/projectionPersistence.ts';
import {
  projectionLookupsQueryOptions,
  type Projection,
} from '@/queries/projections.ts';

const histories: RouterHistory[] = [];

afterEach(() => {
  cleanup();
  histories.splice(0).forEach((history) => history.destroy());
  vi.restoreAllMocks();
});

function example() {
  const plan = {
    ...createSalaryExample(),
    seededAt: '2026-01-01T00:00:00.7654321Z',
    updatedAt: '2026-02-01T00:00:00.1234567Z',
  };
  for (const source of plan.content.fundingSources) {
    source.capturedAt = plan.seededAt;
  }
  return plan;
}

function openWorkspace({ browserHistory = false } = {}) {
  const plan = example();
  const server = createProjectionPersistenceDouble(plan);
  const path = '/projections/TEST-PI/1?section=staffing&source=2';
  if (browserHistory) {
    window.history.replaceState(null, '', path);
  }
  // Memory history does not register blockers or beforeunload handlers.
  const history = browserHistory
    ? createBrowserHistory({ window })
    : createMemoryHistory({ initialEntries: [path] });
  histories.push(history);
  workspace = createProjectionWorkspaceHarness({ history, plan, server });
  const { router } = workspace;
  render(<RouterProvider router={router} />);
  return { history, plan, router, server, user: userEvent.setup() };
}

let workspace: ReturnType<typeof createProjectionWorkspaceHarness>;
const read = () => workspace.read();
const saveButton = () => screen.getByRole('button', { name: 'Save plan' });

async function applySalary(
  user: ReturnType<typeof userEvent.setup>,
  annual: string
) {
  await user.click(
    await screen.findByRole('button', {
      name: 'Edit appointment for Alex Example',
    })
  );
  const input = await screen.findByRole('textbox', {
    name: 'Full-time annual salary',
  });
  await user.clear(input);
  await user.type(input, annual);
  await user.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() =>
    expect(
      screen.queryByRole('dialog', {
        name: 'Edit appointment for Alex Example',
      })
    ).not.toBeInTheDocument()
  );
}

describe('projection saving through the workspace', () => {
  it('captures exact tokens once, keeps newer edits during a delayed save, and reopens the saved plan', async () => {
    const { plan, server, user } = openWorkspace();
    await applySalary(user, '132000');
    act(() => server.setHold(true));
    await user.dblClick(saveButton());
    await waitFor(() => expect(server.read().requests).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    expect(read().persistence).toMatchObject({
      conflict: null,
      saveStatus: 'saving',
      saving: true,
    });
    expect(server.read().requests[0]).toMatchObject({
      expectedSeededAt: plan.seededAt,
      expectedUpdatedAt: plan.updatedAt,
    });
    expect(server.read().stored!.content.appointments[0].monthlySalary).toBe(
      10_000
    );

    await applySalary(user, '140000');
    act(() => server.finishNextSave());
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(server.read().stored!.content.appointments[0].monthlySalary).toBe(
      11_000
    );
    expect(read().draft.content.appointments[0].monthlySalary).toBe(
      140_000 / 12
    );
    expect(read().dirty).toBe(true);
    expect(
      screen.getByText(
        'Submitted changes were saved. Newer edits are still unsaved.'
      )
    ).toBeInTheDocument();
    const acknowledgedVersion = server.read().stored!.updatedAt;

    act(() => server.setHold(false));
    await user.click(saveButton());
    expect(
      await screen.findByRole('button', { name: '✓ Saved' })
    ).toBeDisabled();
    expect(server.read().requests[1].expectedUpdatedAt).toBe(
      acknowledgedVersion
    );
    expect(server.read().requests[1].expectedSeededAt).toBe(plan.seededAt);
    expect(read().dirty).toBe(false);
    act(() => {
      void workspace.router.navigate({ to: '/projections/TEST-PI' });
    });
    await screen.findByRole('heading', { name: 'Plans' });
    await act(async () => {
      await workspace.router.navigate({
        search: { section: 'staffing' },
        to: '/projections/TEST-PI/1',
      });
    });
    await screen.findByRole('button', {
      name: 'Edit appointment for Alex Example',
    });
    expect(read().draft.content.appointments[0].monthlySalary).toBe(
      140_000 / 12
    );
    expect(read().dirty).toBe(false);
  });

  it.each(['failure', 'lost-response'] as const)(
    'keeps failed %s saves unconfirmed without automatic reads or retries',
    async (outcome) => {
      const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { server, user } = openWorkspace();
      await applySalary(user, '132000');
      act(() => server.setOutcome(outcome));
      await user.click(saveButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Save was not confirmed'
      );
      expect(read().draft.content.appointments[0].monthlySalary).toBe(11_000);
      expect(read().dirty).toBe(true);
      expect(
        screen.queryByRole('button', { name: '✓ Saved' })
      ).not.toBeInTheDocument();
      expect(server.read().requests).toHaveLength(1);
      expect(server.read().reloads).toBe(0);
      expect(server.read().stored!.content.appointments[0].monthlySalary).toBe(
        outcome === 'failure' ? 10_000 : 11_000
      );
      expect(logger).toHaveBeenCalledWith('Projection request failed', {
        operation: 'save',
        status: null,
      });

      await user.click(saveButton());
      if (outcome === 'failure') {
        await screen.findByRole('button', { name: '✓ Saved' });
        expect(read().dirty).toBe(false);
      } else {
        await screen.findByRole('dialog', { name: 'This plan has changed' });
        expect(read().dirty).toBe(true);
      }
      expect(server.read().requests).toHaveLength(2);
      expect(server.read().reloads).toBe(0);
    }
  );

  it('keeps the draft open after a stale save and requires reload before saving again', async () => {
    const { server, user } = openWorkspace();
    await applySalary(user, '132000');
    act(() => server.editRemotely());
    const savedByOtherEditor = server.read().stored;
    await user.click(saveButton());
    await screen.findByRole('dialog', { name: 'This plan has changed' });
    expect(read().persistence).toMatchObject({
      conflict: 'conflict',
      conflictOpen: true,
      saving: false,
    });
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(read().draft.content.appointments[0].monthlySalary).toBe(11_000);
    await applySalary(user, '144000');
    await user.click(saveButton());
    await screen.findByRole('dialog', { name: 'This plan has changed' });
    expect(server.read().requests).toHaveLength(1);
    expect(read().draft.content.appointments[0].monthlySalary).toBe(12_000);
    expect(screen.queryByRole('button', { name: 'Overwrite' })).toBeNull();
    expect(server.read().stored).toEqual(savedByOtherEditor);
  });

  it.each(['failure', 'lost-response'] as const)(
    'allows explicit retry after %s when newer edits return to the original baseline',
    async (outcome) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { router, server, user } = openWorkspace({ browserHistory: true });
      await applySalary(user, '132000');
      act(() => {
        server.setOutcome(outcome);
        server.setHold(true);
      });
      await user.click(saveButton());
      await screen.findByRole('button', { name: 'Saving…' });
      await applySalary(user, '120000');
      expect(read().dirty).toBe(false);
      act(() => server.finishNextSave());
      await screen.findByRole('alert');
      expect(saveButton()).toBeEnabled();
      expect(server.read().requests).toHaveLength(1);
      expect(server.read().reloads).toBe(0);
      const unload = new Event('beforeunload', { cancelable: true });
      fireEvent(window, unload);
      expect(unload.defaultPrevented).toBe(true);
      act(() => {
        void router.navigate({ to: '/projections/TEST-PI' });
      });
      await screen.findByRole('dialog', { name: 'Leave this plan?' });
      await user.click(screen.getByRole('button', { name: 'Stay' }));

      act(() => server.setHold(false));
      await user.click(saveButton());
      if (outcome === 'lost-response') {
        await screen.findByRole('dialog', { name: 'This plan has changed' });
        expect(read().draft.content.appointments[0].monthlySalary).toBe(10_000);
        expect(server.read().requests).toHaveLength(2);
        await user.click(
          screen.getByRole('button', { name: 'Discard and reload' })
        );
        await waitFor(() => expect(server.read().reloads).toBe(1));
        expect(read().draft.content.appointments[0].monthlySalary).toBe(11_000);
        return;
      }
      await screen.findByRole('button', { name: '✓ Saved' });
      expect(read().draft.content.appointments[0].monthlySalary).toBe(10_000);
      expect(server.read().stored!.content.appointments[0].monthlySalary).toBe(
        10_000
      );
      expect(
        server.read().requests[1].content.appointments[0].monthlySalary
      ).toBe(10_000);
      expect(server.read().reloads).toBe(0);
    }
  );

  it('keeps the draft without suggesting a retry when the plan is deleted before reload', async () => {
    const { server, user } = openWorkspace();
    await applySalary(user, '132000');
    act(() => server.editRemotely());
    await user.click(saveButton());
    await screen.findByRole('dialog', { name: 'This plan has changed' });

    act(() => server.deleteRemotely());
    await user.click(
      screen.getByRole('button', { name: 'Discard and reload' })
    );
    await screen.findByRole('dialog', { name: 'This plan was deleted' });
    expect(screen.queryByText(/try discard and reload/i)).toBeNull();
    expect(read().draft.content.appointments[0].monthlySalary).toBe(11_000);
    expect(read().dirty).toBe(true);
  });

  it('discards by fetching the latest document and retaining a valid section and source', async () => {
    const { server, user } = openWorkspace();
    await applySalary(user, '132000');
    act(() => server.editRemotely());
    await user.click(saveButton());
    await screen.findByRole('dialog', { name: 'This plan has changed' });
    await user.click(
      screen.getByRole('button', { name: 'Discard and reload' })
    );
    await waitFor(() => expect(read().dirty).toBe(false));
    expect(server.read().reloads).toBe(1);
    expect(read().draft).toEqual(server.read().stored);
    const loadedVersion = read().draft.updatedAt;
    expect(read().location).toMatchObject({
      fundingSourceId: 2,
      section: 'staffing',
    });
    await applySalary(user, '144000');
    await user.click(saveButton());
    await screen.findByRole('button', { name: '✓ Saved' });
    expect(server.read().requests[1].expectedUpdatedAt).toBe(loadedVersion);
    expect(server.read().stored!.content.appointments[0].monthlySalary).toBe(
      12_000
    );
  });

  it('clears a draft-only selection when another save claims its source ID', async () => {
    const { plan, server, user } = openWorkspace();
    await user.click(await screen.findByRole('button', { name: 'Funding' }));
    await user.click(
      screen.getByRole('button', { name: 'Add planned source' })
    );
    await user.type(screen.getByLabelText('Source name'), 'Local renewal');
    await user.type(screen.getByLabelText('Planning balance'), '42000');
    await chooseDate(user, 'Start date', '2026-07-01');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    const added = read().draft.content.fundingSources.find(
      ({ name }) => name === 'Local renewal'
    )!;
    await user.click(screen.getByRole('button', { name: 'Overview' }));
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Explore a funding source' }),
      String(added.id)
    );
    await screen.findByRole('heading', { name: 'Local renewal' });

    const saved = await server.save({
      content: {
        ...plan.content,
        fundingSources: [
          ...plan.content.fundingSources,
          { ...added, name: 'Remote renewal' },
        ],
        lastFundingSourceId: added.id,
      },
      expectedSeededAt: plan.seededAt,
      expectedUpdatedAt: plan.updatedAt,
      name: plan.name,
    });
    await user.click(saveButton());
    await screen.findByRole('dialog', { name: 'This plan has changed' });
    await user.click(
      screen.getByRole('button', { name: 'Discard and reload' })
    );

    expect(
      await screen.findByRole('heading', { name: 'Overview' })
    ).toBeVisible();
    expect(read().location).toMatchObject({
      fundingSourceId: null,
      section: 'overview',
    });
    expect(read().draft).toEqual(saved);
    expect(read().dirty).toBe(false);
  });

  it.each(['reset', 'delete'] as const)(
    'blocks saving after a remote %s and preserves the local draft',
    async (change) => {
      const { server, user } = openWorkspace();
      await applySalary(user, '132000');
      act(() =>
        change === 'reset' ? server.resetRemotely() : server.deleteRemotely()
      );
      await user.click(saveButton());
      await screen.findByRole('dialog', {
        name:
          change === 'reset'
            ? 'This plan was refreshed'
            : 'This plan was deleted',
      });
      expect(
        screen.queryByRole('button', { name: 'Overwrite' })
      ).not.toBeInTheDocument();
      expect(read().draft.content.appointments[0].monthlySalary).toBe(11_000);
      expect(read().dirty).toBe(true);
      expect(server.read().requests).toHaveLength(1);
      if (change === 'reset') {
        await user.click(
          screen.getByRole('button', { name: 'Discard and reload' })
        );
        await waitFor(() =>
          expect(read().location).toMatchObject({
            fundingSourceId: null,
            section: 'overview',
          })
        );
        expect(read().draft).toEqual(server.read().stored);
      }
    }
  );

  it('allows same-plan navigation and protects departure from unapplied input with Stay and Discard', async () => {
    const { router, user } = openWorkspace({ browserHistory: true });
    await screen.findByRole('button', {
      name: 'Edit appointment for Alex Example',
    });
    await user.click(screen.getByRole('button', { name: 'Overview' }));
    expect(
      await screen.findByRole('heading', { name: 'Project B' })
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Staffing' }));
    await user.click(
      screen.getByRole('button', { name: 'Edit appointment for Alex Example' })
    );
    const input = screen.getByRole('textbox', {
      name: 'Full-time annual salary',
    });
    await user.clear(input);
    await user.type(input, '132000');
    const unload = new Event('beforeunload', { cancelable: true });
    fireEvent(window, unload);
    expect(unload.defaultPrevented).toBe(true);

    act(() => {
      void router.navigate({ to: '/projections/TEST-PI' });
    });
    await screen.findByRole('dialog', { name: 'Leave this plan?' });
    await user.click(screen.getByRole('button', { name: 'Stay' }));
    expect(input).toHaveValue('132000');
    expect(read().dirty).toBe(false);
    act(() => {
      void router.navigate({ to: '/projections/TEST-PI' });
    });
    await screen.findByRole('dialog', { name: 'Leave this plan?' });
    await user.click(screen.getByRole('button', { name: 'Discard' }));
    expect(
      await screen.findByRole('heading', { name: 'Plans' })
    ).toBeInTheDocument();
  });

  it('warns that a pending save may finish after leaving and permits the confirmed departure', async () => {
    const { server, user } = openWorkspace({ browserHistory: true });
    await applySalary(user, '132000');
    act(() => server.setHold(true));
    await user.click(saveButton());
    await screen.findByRole('button', { name: 'Saving…' });
    act(() => {
      void workspace.router.navigate({ to: '/projections/TEST-PI' });
    });
    expect(
      await screen.findByRole('dialog', { name: 'Leave while saving?' })
    ).toHaveTextContent(/may still complete/i);
    await user.click(screen.getByRole('button', { name: 'Stay' }));
    expect(read().draft.content.appointments[0].monthlySalary).toBe(11_000);
    act(() => {
      void workspace.router.navigate({ to: '/projections/TEST-PI' });
    });
    await user.click(
      await screen.findByRole('button', { name: 'Leave anyway' })
    );
    await screen.findByRole('heading', { name: 'Plans' });
    await act(async () => server.finishNextSave());
    expect(server.read().stored!.content.appointments[0].monthlySalary).toBe(
      11_000
    );
    await act(async () => {
      await workspace.router.navigate({
        search: { section: 'staffing' },
        to: '/projections/TEST-PI/1',
      });
    });
    await screen.findByRole('button', {
      name: 'Edit appointment for Alex Example',
    });
    expect(read().dirty).toBe(false);
    expect(read().draft.content.appointments[0].monthlySalary).toBe(11_000);
  });

  it('does not replace an active draft or its save token when Query cache refreshes', async () => {
    const plan = example();
    const server = createProjectionPersistenceDouble(plan);
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(
      projectionLookupsQueryOptions().queryKey,
      createAppointmentLookupsExample()
    );
    const ref = createRef<ProjectionWorkspaceHandle>();
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    function CachedWorkspace({ editing }: { editing: boolean }) {
      const { data } = useQuery({
        enabled: false,
        initialData: plan,
        queryFn: server.reload,
        queryKey: ['projections', plan.id],
      });
      return (
        <ProjectionSessionProvider initialPlan={data} persistence={server}>
          <ProjectionWorkspace
            onNavigate={onNavigate}
            ref={ref}
            search={{
              ...(editing ? { appointment: 101 } : {}),
              section: 'staffing',
            }}
          />
        </ProjectionSessionProvider>
      );
    }
    const view = (editing: boolean) => (
      <QueryClientProvider client={client}>
        <CachedWorkspace editing={editing} />
      </QueryClientProvider>
    );
    const rendered = render(view(true));
    const input = screen.getByRole('textbox', {
      name: 'Full-time annual salary',
    });
    await user.clear(input);
    await user.type(input, '132000');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    rendered.rerender(view(false));
    act(() => {
      server.editRemotely();
      client.setQueryData<Projection>(
        ['projections', plan.id],
        server.read().stored!
      );
    });
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: plan.name })
      ).toBeInTheDocument()
    );
    expect(
      ref.current!.read().draft.content.appointments[0].monthlySalary
    ).toBe(11_000);
    expect(ref.current!.read().dirty).toBe(true);
    await user.click(saveButton());
    await screen.findByRole('dialog', { name: 'This plan has changed' });
    expect(server.read().requests[0].expectedUpdatedAt).toBe(plan.updatedAt);
    client.clear();
  });
});

describe('refreshing through the plan session', () => {
  function openSession() {
    const server = createProjectionPersistenceDouble(example());
    const { result } = renderHook(() => useProjectionSession(), {
      wrapper: ({ children }) => (
        <ProjectionSessionProvider initialPlan={example()} persistence={server}>
          {children}
        </ProjectionSessionProvider>
      ),
    });
    const refresh = async () => {
      const { draft } = await result.current.loadSource();
      draft.content.appointments[0].fte = 0.75;
      const saved = await act(() => result.current.refresh(draft));
      return { draft, saved };
    };
    return { read: () => result.current, refresh, server };
  }

  it('saves the merged plan and replaces the session', async () => {
    const { read, refresh, server } = openSession();
    const { updatedAt } = read().session.baseline;
    expect(read().canRefresh).toBe(true);
    const { draft, saved } = await refresh();
    expect(saved).toBe(true);
    expect(server.read().refreshes).toEqual([
      {
        content: draft.content,
        expectedUpdatedAt: updatedAt,
        seededAt: draft.seededAt,
      },
    ]);
    expect(read().session.draft).toEqual(server.read().stored);
    expect(read().session.baseline).toEqual(read().session.draft);
    expect(read().reloadVersion).toBe(1);
  });

  it('reports a conflict and keeps the draft', async () => {
    const { read, refresh, server } = openSession();
    server.editRemotely();
    const before = read().session.draft;
    expect((await refresh()).saved).toBe(false);
    expect(read()).toMatchObject({ conflict: 'conflict', conflictOpen: true });
    expect(read().session.draft).toBe(before);
  });

  it('reports a failed request and keeps the draft', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { read, refresh, server } = openSession();
    server.setOutcome('failure');
    const before = read().session.draft;
    expect((await refresh()).saved).toBe(false);
    expect(read().error).toBe(
      'Refresh was not confirmed. Your plan here is unchanged. Try again.'
    );
    expect(read().session.draft).toBe(before);
    expect(read().refreshing).toBe(false);
  });
});
