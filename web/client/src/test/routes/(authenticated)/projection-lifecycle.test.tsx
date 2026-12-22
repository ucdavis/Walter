import { chooseMonth } from '@/test/helpers/monthPicker.ts';
import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createBrowserHistory,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  createSalaryExample,
  projectionViewer,
  createAppointmentLookupsExample,
} from '@/test/fixtures/projections.ts';
import {
  projectionListQueryOptions,
  projectionQueryOptions,
  type CreateProjectionDraftRequest,
  type DuplicateProjectionRequest,
  type Projection,
  type ProjectionDraft,
  type SaveProjectionRequest,
} from '@/queries/projections.ts';
import { routeTree } from '@/routeTree.gen.ts';
import { server } from '@/test/mswUtils.ts';
import { SUPPLIES_CATEGORY } from '@/lib/piProjection.ts';
import { chooseInitialProjects } from '@/test/helpers/projectionSourceSelection.ts';

const portfolioPath = '/projections/IAM-PREVIEW';
const createUrl = '/api/projections/by-iam/IAM-PREVIEW';

function renderPlans(strict = false, path = portfolioPath) {
  window.history.replaceState(null, '', path);
  const history = createBrowserHistory();
  const queryClient = new QueryClient({
    defaultOptions: {
      mutations: { retry: false },
      queries: { retry: false },
    },
  });
  const router = createRouter({
    context: { queryClient },
    history,
    routeTree,
  });
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      {strict ? (
        <StrictMode>
          <RouterProvider router={router} />
        </StrictMode>
      ) : (
        <RouterProvider router={router} />
      )}
    </QueryClientProvider>
  );
  return {
    cleanup: () => {
      unmount();
      history.destroy();
      queryClient.clear();
      window.history.replaceState(null, '', '/');
    },
    queryClient,
    router,
  };
}

function handleLifecycle(plans: Projection[] = []) {
  const example = createSalaryExample();
  const seed: ProjectionDraft = {
    content: example.content,
    name: example.name,
    seededAt: '2026-01-01T00:00:00.1234567Z',
  };
  const roster = [{ appointmentId: 101, fundingSourceIds: [1, 2] }];
  for (const source of seed.content.fundingSources) {
    source.capturedAt = seed.seededAt;
  }
  const stored = new Map(plans.map((plan) => [plan.id, structuredClone(plan)]));
  const keys = new Map<string, number>();
  const creates: CreateProjectionDraftRequest[] = [];
  const duplicates: DuplicateProjectionRequest[] = [];
  const updates: SaveProjectionRequest[] = [];
  const seedHistoryWindows: number[] = [];
  let seedReads = 0;
  let nextId = 71;
  const create = (body: CreateProjectionDraftRequest) => {
    creates.push(structuredClone(body));
    const existing = keys.get(body.creationKey);
    if (existing) {
      return stored.get(existing)!;
    }
    const saved: Projection = {
      ...seed,
      ...structuredClone(body.draft),
      createdAt: '2026-02-01T00:00:00.0000001Z',
      createdBy: 'preview',
      id: nextId++,
      piEmployeeId: example.piEmployeeId,
      updatedAt: '2026-02-01T00:00:00.0000001Z',
      updatedBy: 'preview',
    };
    keys.set(body.creationKey, saved.id);
    stored.set(saved.id, saved);
    return saved;
  };
  const duplicate = (id: number, body: DuplicateProjectionRequest) => {
    duplicates.push(structuredClone(body));
    return create({
      creationKey: body.creationKey,
      draft: {
        content: stored.get(id)!.content,
        name: body.name,
        seededAt: stored.get(id)!.seededAt,
      },
    });
  };
  server.use(
    http.get('/api/projections/lookups', () =>
      HttpResponse.json(createAppointmentLookupsExample())
    ),
    http.get('/api/user/me', () => HttpResponse.json(projectionViewer)),
    http.get(createUrl, () => HttpResponse.json([...stored.values()])),
    http.get(createUrl + '/sources', () => HttpResponse.json([])),
    http.get(createUrl + '/seed', ({ request }) => {
      seedReads++;
      const historyMonths = Number(
        new URL(request.url).searchParams.get('historyMonths') ?? 3
      );
      seedHistoryWindows.push(historyMonths);
      return HttpResponse.json({
        draft: {
          ...seed,
          content: { ...seed.content, historyMonths },
        },
        roster,
      });
    }),
    http.post(createUrl, async ({ request }) =>
      HttpResponse.json(
        create((await request.json()) as CreateProjectionDraftRequest)
      )
    ),
    http.post('/api/projections/:id/duplicate', async ({ params, request }) =>
      HttpResponse.json(
        duplicate(
          Number(params.id),
          (await request.json()) as DuplicateProjectionRequest
        )
      )
    ),
    http.get('/api/projections/:id', ({ params }) =>
      HttpResponse.json(stored.get(Number(params.id)))
    ),
    http.put('/api/projections/:id', async ({ params, request }) => {
      const body = (await request.json()) as SaveProjectionRequest;
      updates.push(body);
      const current = stored.get(Number(params.id))!;
      const saved = {
        ...current,
        content: body.content,
        name: body.name,
        updatedAt: '2026-02-02T00:00:00.0000002Z',
      };
      stored.set(saved.id, saved);
      return HttpResponse.json(saved);
    })
  );
  return {
    create,
    creates,
    duplicate,
    duplicates,
    roster,
    seed,
    seedHistoryWindows,
    seedReads: () => seedReads,
    stored,
    updates,
  };
}

async function startWizard(
  user: ReturnType<typeof userEvent.setup>,
  name = 'Reviewed plan'
) {
  await user.click(await screen.findByRole('button', { name: 'New plan' }));
  await user.clear(screen.getByRole('textbox', { name: 'Plan name' }));
  await user.type(screen.getByRole('textbox', { name: 'Plan name' }), name);
}

async function reviewWizard(user: ReturnType<typeof userEvent.setup>) {
  await chooseInitialProjects(user, ['Project A', 'Project B']);
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
  );
  await screen.findByRole('button', { name: 'Continue' });
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('button', {
    name: 'Edit Alex Example',
  });
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('button', { name: 'Add a large expense' });
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  await screen.findByRole('button', { name: /^Create plan/ });
}

describe('projection reauthorization', () => {
  const next = {
    ...projectionViewer,
    roles: ['Manager'],
    viewerScope: 'new-role',
  };

  it.each(['catalog', 'editor', 'preview'])(
    'hides recent plans for the denied PI after a %s denial until readmission',
    async (source) => {
      const plan = createSalaryExample();
      const sibling = { ...createSalaryExample(), id: 3, name: 'Sibling plan' };
      sibling.content.notes = 'Private forecast notes';
      const viewer = { ...projectionViewer, roles: ['ProjectManager'] };
      const other = {
        ...createSalaryExample(),
        id: 2,
        name: 'Other PI plan',
        piEmployeeId: 'OTHER-EMPLOYEE',
      };
      const recent = [
        { ...plan, piIamId: projectionViewer.iamId, piName: 'First PI' },
        { ...sibling, piIamId: projectionViewer.iamId, piName: 'First PI' },
        { ...other, piIamId: 'OTHER', piName: 'Second PI' },
      ];
      handleLifecycle([plan, sibling]);
      server.use(
        http.get('/api/user/me', () => HttpResponse.json(viewer)),
        http.get('/api/projections/recent', () => HttpResponse.json(recent)),
        http.get(`/api/projections/${other.id}`, () => HttpResponse.json(other))
      );
      const route = renderPlans(false, '/projections');
      const pending = Promise.withResolvers<void>();
      try {
        await screen.findByText('Private forecast notes');
        if (source !== 'preview') {
          await act(() =>
            route.router.navigate({
              params: {
                iamId: projectionViewer.iamId,
                projectionId: String(plan.id),
              },
              search: { section: 'funding' },
              to: '/projections/$iamId/$projectionId',
            })
          );
          await screen.findByRole('button', { name: 'Add funding source' });
        }
        server.use(
          http.get(
            source === 'catalog'
              ? createUrl + '/sources'
              : `/api/projections/${plan.id}`,
            () => new HttpResponse(null, { status: 403 }),
            { once: true }
          )
        );
        await (source === 'catalog'
          ? userEvent
              .setup()
              .click(screen.getByRole('button', { name: 'Add funding source' }))
          : act(() =>
              route.queryClient.invalidateQueries({
                queryKey: projectionQueryOptions(
                  plan.id,
                  viewer,
                  projectionViewer.iamId
                ).queryKey,
              })
            ));
        await (source === 'preview'
          ? waitFor(() =>
              expect(screen.queryByText('Private forecast notes')).toBeNull()
            )
          : screen.findByText(/You do not have access to/));
        server.use(
          http.get('/api/projections/recent', async () => {
            await pending.promise;
            return HttpResponse.json(recent);
          })
        );
        await act(() => route.router.navigate({ to: '/projections' }));
        await screen.findByRole('article', { name: other.name });
        expect(screen.queryByRole('article', { name: plan.name })).toBeNull();
        expect(screen.queryByText('Private forecast notes')).toBeNull();
        expect(
          screen.queryByRole('article', { name: sibling.name })
        ).toBeNull();
        pending.resolve();
        await waitFor(() => expect(route.queryClient.isFetching()).toBe(0));
        expect(screen.queryByRole('article', { name: plan.name })).toBeNull();
        await act(() =>
          route.router.navigate({
            params: { iamId: projectionViewer.iamId },
            to: '/projections/$iamId',
          })
        );
        await screen.findByRole('article', { name: plan.name });
        await act(() => route.router.navigate({ to: '/projections' }));
        await screen.findByRole('article', { name: other.name });
        await screen.findByText('Private forecast notes');
      } finally {
        pending.resolve();
        route.cleanup();
      }
    }
  );

  it.each(['seed', 'catalog', 'delete'])(
    'withdraws the entire session after a %s denial until readmission',
    async (operation) => {
      const plan = createSalaryExample();
      handleLifecycle([plan]);
      const setup = operation === 'seed';
      const route = renderPlans(
        false,
        setup ? portfolioPath : `${portfolioPath}/${plan.id}?section=funding`
      );
      const user = userEvent.setup();
      try {
        const button = await screen.findByRole('button', {
          name: setup
            ? 'New plan'
            : operation === 'delete'
              ? 'Edit plan details'
              : 'Add funding source',
        });
        const deny = () => new HttpResponse(null, { status: 403 });
        server.use(
          http.get(createUrl + '/seed', deny),
          http.get(createUrl + '/sources', deny),
          http.delete('/api/projections/:id', deny)
        );
        await user.click(button);
        if (operation === 'delete') {
          await user.click(screen.getByRole('button', { name: 'Delete plan' }));
          await user.click(
            screen.getByRole('button', { name: 'Permanently delete plan' })
          );
        }
        await screen.findByText(/You do not have access to/);
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.queryByRole('textbox', { name: 'Plan name' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Save plan' })).toBeNull();
        server.use(
          http.get(createUrl + '/sources', () => HttpResponse.json([]))
        );
        await user.click(screen.getByRole('button', { name: 'Try again' }));
        await screen.findByRole('button', {
          name: setup ? 'New plan' : 'Edit plan details',
        });
      } finally {
        route.cleanup();
      }
    }
  );

  it('restores appointment focus and selection after a temporary profile check', async () => {
    const plan = createSalaryExample();
    handleLifecycle([plan]);
    const route = renderPlans(
      false,
      `${portfolioPath}/${plan.id}?section=staffing&appointment=101`
    );
    const profile = Promise.withResolvers<void>();
    try {
      const field = await screen.findByRole<HTMLInputElement>('textbox', {
        name: 'FTE (%)',
      });
      field.focus();
      field.setSelectionRange(0, 1);
      server.use(
        http.get('/api/user/me', async () => {
          await profile.promise;
          return HttpResponse.json(projectionViewer);
        })
      );
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await screen.findByText('Checking projection access...');
      expect(document.querySelector('dialog[open]')).toBeNull();
      profile.resolve();
      await waitFor(() => expect(field).toHaveFocus());
      expect([field.selectionStart, field.selectionEnd]).toEqual([0, 1]);
    } finally {
      profile.resolve();
      route.cleanup();
    }
  });

  it.each(['list', 'editor'])(
    'withdraws the cached %s on a portfolio denial with an unchanged profile',
    async (view) => {
      const plan = createSalaryExample();
      handleLifecycle([plan]);
      const editor = view === 'editor';
      const route = renderPlans(
        false,
        editor
          ? `${portfolioPath}/${plan.id}?section=staffing&appointment=101`
          : portfolioPath
      );
      try {
        await (editor
          ? screen.findByRole('textbox', { name: 'Full-time annual salary' })
          : screen.findByRole('article', { name: plan.name }));
        server.use(
          http.get(
            editor ? `/api/projections/${plan.id}` : createUrl,
            () => new HttpResponse(null, { status: 403 })
          )
        );
        const options = editor
          ? projectionQueryOptions(
              plan.id,
              projectionViewer,
              projectionViewer.iamId
            )
          : projectionListQueryOptions(
              projectionViewer.iamId,
              projectionViewer
            );
        await act(async () => {
          await route.queryClient.invalidateQueries({
            queryKey: options.queryKey,
          });
        });
        await screen.findByText('You do not have access to these projections');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(
          screen.queryByRole('article', { name: plan.name })
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole('button', { name: 'New plan' })
        ).not.toBeInTheDocument();
      } finally {
        route.cleanup();
      }
    }
  );

  it.each(['editor', 'wizard'])(
    'reauthorizes an open %s after rollout disablement and drops it on denial',
    async (view) => {
      const editor = view === 'editor';
      const plan = createSalaryExample();
      const api = handleLifecycle([plan]);
      const route = renderPlans(
        false,
        editor ? `${portfolioPath}/${plan.id}` : portfolioPath
      );
      const user = userEvent.setup();
      const scopes: (string | null)[] = [];
      const membership = Promise.withResolvers<void>();
      try {
        await user.click(
          await screen.findByRole('button', {
            name: editor ? 'Edit plan details' : 'New plan',
          })
        );
        const name = screen.getByRole('textbox', { name: 'Plan name' });
        await user.clear(name);
        await user.type(name, 'Unapplied edits');
        server.use(
          http.get('/api/system/features', () =>
            HttpResponse.json({ projectionsEnabled: false })
          ),
          http.get('/api/user/me', () => HttpResponse.json(next)),
          http.get(createUrl, async ({ request }) => {
            const scope = request.headers.get('X-Walter-Viewer');
            scopes.push(scope);
            await membership.promise;
            return scope === next.viewerScope
              ? HttpResponse.json([plan])
              : new HttpResponse(null, { status: 403 });
          })
        );
        await act(async () => {
          await route.queryClient.invalidateQueries({
            queryKey: ['system', 'features'],
          });
        });
        await screen.findByText(/Projections have been turned off/);
        act(() => {
          window.dispatchEvent(new Event('focus'));
        });
        await waitFor(() => expect(scopes).toEqual([next.viewerScope]));
        expect(screen.queryByRole('textbox', { name: 'Plan name' })).toBeNull();
        membership.resolve();
        expect(
          await screen.findByRole('textbox', { name: 'Plan name' })
        ).toHaveValue('Unapplied edits');
        if (editor) {
          expect(name).toHaveFocus();
        }
        expect(api.seedReads()).toBe(editor ? 0 : 1);
        server.use(
          http.get('/api/user/me', () =>
            HttpResponse.json({ ...next, roles: [], viewerScope: 'revoked' })
          )
        );
        act(() => {
          window.dispatchEvent(new Event('focus'));
        });
        await screen.findByText(/You do not have access to/);
        expect(
          screen.queryByDisplayValue('Unapplied edits')
        ).not.toBeInTheDocument();
        expect(scopes).toEqual([next.viewerScope, 'revoked']);
      } finally {
        membership.resolve();
        route.cleanup();
      }
    }
  );

  it('protects unapplied typing from navigation and tab closure during a profile check', async () => {
    const plan = createSalaryExample();
    handleLifecycle([plan]);
    const route = renderPlans(false, `${portfolioPath}/${plan.id}`);
    const user = userEvent.setup();
    const profile = Promise.withResolvers<void>();
    try {
      await user.click(
        await screen.findByRole('button', { name: 'Edit plan details' })
      );
      const name = screen.getByRole('textbox', { name: 'Plan name' });
      await user.clear(name);
      await user.type(name, 'Unapplied edits');
      server.use(
        http.get('/api/user/me', async () => {
          await profile.promise;
          return HttpResponse.json(projectionViewer);
        })
      );
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await screen.findByText('Checking projection access...');
      expect(document.querySelector('dialog[open]')).toBeNull();
      const unload = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(unload);
      expect(unload.defaultPrevented).toBe(true);
      await act(async () => {
        void route.router.navigate({ to: '/help' });
      });
      profile.resolve();
      const leave = await screen.findByRole('dialog', {
        name: 'Leave this plan?',
      });
      await user.click(within(leave).getByRole('button', { name: 'Stay' }));
      expect(screen.getByRole('textbox', { name: 'Plan name' })).toHaveValue(
        'Unapplied edits'
      );
      expect(route.router.state.location.pathname).toBe(
        `${portfolioPath}/${plan.id}`
      );
    } finally {
      profile.resolve();
      route.cleanup();
    }
  });

  it('applies a conflict reload that finishes before the same viewer returns', async () => {
    const plan = createSalaryExample();
    handleLifecycle([plan]);
    const route = renderPlans(false, `${portfolioPath}/${plan.id}`);
    const user = userEvent.setup();
    const profile = Promise.withResolvers<void>();
    const reload = Promise.withResolvers<void>();
    try {
      await user.click(
        await screen.findByRole('button', { name: 'Edit plan details' })
      );
      await user.type(
        screen.getByRole('textbox', { name: 'Plan name' }),
        ' edited'
      );
      await user.click(
        screen.getByRole('button', { name: 'Apply plan details' })
      );
      server.use(
        http.put(
          '/api/projections/:id',
          () => new HttpResponse(null, { status: 409 })
        ),
        http.get('/api/projections/:id', async () => {
          await reload.promise;
          return HttpResponse.json({
            ...plan,
            name: 'Saved by another editor',
          });
        }),
        http.get('/api/user/me', async () => {
          await profile.promise;
          return HttpResponse.json(projectionViewer);
        })
      );
      await user.click(screen.getByRole('button', { name: 'Save plan' }));
      await user.click(
        await screen.findByRole('button', { name: 'Discard and reload' })
      );
      act(() => {
        window.dispatchEvent(new Event('focus'));
      });
      await screen.findByText('Checking projection access...');
      reload.resolve();
      await waitFor(() =>
        expect(
          route.queryClient.getQueryData(
            projectionQueryOptions(
              plan.id,
              projectionViewer,
              projectionViewer.iamId
            ).queryKey
          )
        ).toMatchObject({ name: 'Saved by another editor' })
      );
      profile.resolve();
      await screen.findByRole('heading', { name: 'Saved by another editor' });
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: 'Save plan' })).toBeDisabled();
    } finally {
      profile.resolve();
      reload.resolve();
      route.cleanup();
    }
  });

  it('withholds setup during a role change, retains the capture and drops it on identity change', async () => {
    const api = handleLifecycle();
    const route = renderPlans();
    const profile = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<void>();
    try {
      await startWizard(userEvent.setup(), 'Private setup');
      await waitFor(() => expect(api.seedReads()).toBe(1));
      server.use(
        http.get('/api/user/me', async () => {
          await profile.promise;
          return HttpResponse.json(next);
        }),
        http.get(createUrl, async () => {
          await pending.promise;
          return HttpResponse.json([]);
        })
      );
      const refresh = () =>
        act(() => {
          window.dispatchEvent(new Event('focus'));
        });
      refresh();
      await screen.findByText('Checking projection access...');
      expect(
        screen.queryByRole('textbox', { name: 'Plan name' })
      ).not.toBeInTheDocument();
      profile.resolve();
      await waitFor(() =>
        expect(
          route.queryClient.isFetching({ queryKey: ['projections', 'by-iam'] })
        ).toBe(1)
      );
      expect(
        screen.queryByRole('textbox', { name: 'Plan name' })
      ).not.toBeInTheDocument();
      pending.resolve();
      expect(
        await screen.findByRole('textbox', { name: 'Plan name' })
      ).toHaveValue('Private setup');
      expect(api.seedReads()).toBe(1);
      server.use(
        http.get('/api/user/me', () =>
          HttpResponse.json({
            ...next,
            viewerPrincipal: 'other',
            viewerScope: 'other',
          })
        )
      );
      refresh();
      await screen.findByRole('button', { name: 'New plan' });
      expect(
        screen.queryByDisplayValue('Private setup')
      ).not.toBeInTheDocument();
    } finally {
      profile.resolve();
      pending.resolve();
      route.cleanup();
    }
  });

  it('retries a stale seed only on request and keeps the setup name', async () => {
    const api = handleLifecycle();
    const attempts: (string | null)[] = [];
    const first = Promise.withResolvers<void>();
    server.use(
      http.get(createUrl + '/seed', async ({ request }) => {
        attempts.push(request.headers.get('X-Walter-Viewer'));
        if (attempts.length === 1) {
          await first.promise;
          return new HttpResponse(null, { status: 409 });
        }
        return HttpResponse.json({ draft: api.seed, roster: api.roster });
      })
    );
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user, 'My setup');
      server.use(http.get('/api/user/me', () => HttpResponse.json(next)));
      first.resolve();
      const retry = await screen.findByRole('button', {
        name: 'Retry funding',
      });
      expect(attempts).toEqual([projectionViewer.viewerScope]);
      await user.click(retry);
      await screen.findByRole('checkbox', {
        name: 'Include all sources for Project A',
      });
      expect(screen.getByRole('textbox', { name: 'Plan name' })).toHaveValue(
        'My setup'
      );
      expect(attempts).toEqual([
        projectionViewer.viewerScope,
        next.viewerScope,
      ]);
    } finally {
      first.resolve();
      route.cleanup();
    }
  });

  it.each([false, true])(
    'requires a complete selection before retrying a source import (lost choice: %s)',
    async (lostChoice) => {
      const plan = createSalaryExample();
      const api = handleLifecycle([plan]);
      const attempts: (string | null)[] = [];
      const source = {
        ...plan.content.fundingSources[0],
        availableBalance: 1000,
        name: 'Project C',
        projectName: 'Project C',
        projectNumber: 'SYNTHETIC-3',
      };
      server.use(
        http.get(createUrl + '/sources', ({ request }) =>
          HttpResponse.json(
            lostChoice &&
              request.headers.get('X-Walter-Viewer') ===
                projectionViewer.viewerScope
              ? [
                  source,
                  {
                    ...source,
                    projectName: 'Project D',
                    projectNumber: 'SYNTHETIC-4',
                  },
                ]
              : [source]
          )
        ),
        http.get('/api/project/personnel', () => HttpResponse.json([])),
        http.post(createUrl + '/sources/import', ({ request }) => {
          attempts.push(request.headers.get('X-Walter-Viewer'));
          return attempts.length === 1
            ? new HttpResponse(null, { status: 412 })
            : HttpResponse.json([source]);
        })
      );
      const route = renderPlans(
        false,
        `${portfolioPath}/${plan.id}?section=funding`
      );
      const user = userEvent.setup();
      try {
        await user.click(
          await screen.findByRole('button', { name: 'Add funding source' })
        );
        const choice = { name: 'Include all sources for Project C' };
        await user.click(await screen.findByRole('checkbox', choice));
        if (lostChoice) {
          await user.click(
            screen.getByRole('checkbox', {
              name: 'Include all sources for Project D',
            })
          );
        }
        server.use(http.get('/api/user/me', () => HttpResponse.json(next)));
        await user.click(
          screen.getByRole('button', {
            name: lostChoice ? 'Add 2 sources' : 'Add 1 source',
          })
        );
        if (lostChoice) {
          const remove = await screen.findByRole('button', {
            name: 'Remove unavailable selections',
          });
          expect(
            screen.getByRole('button', { name: 'Add 2 sources' })
          ).toBeDisabled();
          await user.click(remove);
        } else {
          await screen.findByText(/These sources could not be added/);
        }
        expect(await screen.findByRole('checkbox', choice)).toBeChecked();
        expect(attempts).toEqual([projectionViewer.viewerScope]);
        await user.click(screen.getByRole('button', { name: 'Add 1 source' }));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        await user.click(screen.getByRole('button', { name: 'Save plan' }));
        await screen.findByRole('button', { name: '✓ Saved' });
        expect(attempts).toEqual([
          projectionViewer.viewerScope,
          next.viewerScope,
        ]);
        expect(
          api.updates[0].content.fundingSources.map(
            ({ projectNumber }) => projectNumber
          )
        ).toEqual(['SYNTHETIC-1', 'SYNTHETIC-2', 'SYNTHETIC-3']);
      } finally {
        route.cleanup();
      }
    }
  );

  it.each(['save', 'delete'])(
    'keeps edits on stale %s and waits for explicit retry under the refreshed scope',
    async (action) => {
      const plan = createSalaryExample();
      handleLifecycle([plan]);
      const route = renderPlans(false, `${portfolioPath}/${plan.id}`);
      const user = userEvent.setup();
      const attempts: (string | null)[] = [];
      try {
        await user.click(
          await screen.findByRole('button', { name: 'Edit plan details' })
        );
        const name = screen.getByRole('textbox', { name: 'Plan name' });
        await user.clear(name);
        await user.type(name, 'Local edits');
        const deleting = action === 'delete';
        await user.click(
          screen.getByRole('button', {
            name: deleting ? 'Delete plan' : 'Apply plan details',
          })
        );
        const write = deleting ? http.delete : http.put;
        server.use(
          http.get('/api/user/me', () => HttpResponse.json(next)),
          write('/api/projections/:id', async ({ request }) => {
            attempts.push(request.headers.get('X-Walter-Viewer'));
            if (attempts.length === 1) {
              return new HttpResponse(null, { status: 412 });
            }
            if (deleting) {
              return new HttpResponse(null, { status: 409 });
            }
            const body = (await request.json()) as SaveProjectionRequest;
            return HttpResponse.json({ ...plan, name: body.name });
          })
        );
        await user.click(
          screen.getByRole('button', {
            name: deleting ? 'Permanently delete plan' : 'Save plan',
          })
        );
        await screen.findByText(/Your access changed/);
        expect(attempts).toEqual([projectionViewer.viewerScope]);
        await user.click(
          screen.getByRole('button', {
            name: deleting ? 'Retry delete' : 'Save plan',
          })
        );
        if (deleting) {
          await screen.findByText(/This plan changed since you opened it/);
          await user.click(screen.getByRole('button', { name: 'Cancel' }));
          expect(
            screen.getByRole('textbox', { name: 'Plan name' })
          ).toHaveValue('Local edits');
        } else {
          await screen.findByRole('button', { name: '✓ Saved' });
          await screen.findByRole('button', {
            name: 'Duplicate plan Local edits',
          });
        }
        expect(attempts).toEqual([
          projectionViewer.viewerScope,
          next.viewerScope,
        ]);
      } finally {
        route.cleanup();
      }
    }
  );
});

describe('projection creation and copies', () => {
  it('opens and cancels the setup dialogs used by the sandbox scanner', async () => {
    const api = handleLifecycle();
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      await chooseInitialProjects(user, ['Project A', 'Project B']);
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(
        await screen.findByRole('button', { name: 'Add a planned hire' })
      );
      const appointment = within(
        await screen.findByRole('dialog', { name: 'Add appointment' })
      );
      await appointment.findByRole('textbox', {
        name: 'Full-time annual salary',
      });
      expect(appointment.queryByLabelText('Job code')).not.toBeInTheDocument();
      await user.click(appointment.getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(
        await screen.findByRole('button', { name: 'Add a large expense' })
      );
      const expense = within(
        await screen.findByRole('dialog', { name: 'Add expense' })
      );
      await user.selectOptions(
        expense.getByRole('combobox', { name: /^Category\b/ }),
        SUPPLIES_CATEGORY
      );
      await user.click(expense.getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      expect(
        await screen.findByRole('button', { name: /^Create plan/ })
      ).toBeEnabled();
      expect(api.creates).toHaveLength(0);
    } finally {
      route.cleanup();
    }
  });

  it('lets an open wizard save after the flag turns off without opening a new editing session', async () => {
    const api = handleLifecycle();
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      server.use(
        http.get('/api/system/features', () =>
          HttpResponse.json({ projectionsEnabled: false })
        )
      );
      await act(async () => {
        await route.queryClient.invalidateQueries({
          queryKey: ['system', 'features'],
        });
      });
      await screen.findByText(/Projections have been turned off/);
      await reviewWizard(user);
      await user.click(screen.getByRole('button', { name: 'Create plan' }));
      await screen.findByText(/was saved\./);
      expect(api.creates).toHaveLength(1);
      expect(
        screen.getByText('Projections are not available.')
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'New plan' })
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it('confirms creation when the flag turns off while the save is in flight', async () => {
    const api = handleLifecycle();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.post(createUrl, async ({ request }) => {
        const saved = api.create(
          (await request.json()) as CreateProjectionDraftRequest
        );
        await held;
        return HttpResponse.json(saved);
      })
    );
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      await reviewWizard(user);
      await user.click(screen.getByRole('button', { name: /^Create plan/ }));
      await waitFor(() => expect(api.creates).toHaveLength(1));
      server.use(
        http.get('/api/system/features', () =>
          HttpResponse.json({ projectionsEnabled: false })
        )
      );
      await act(async () => {
        await route.queryClient.invalidateQueries({
          queryKey: ['system', 'features'],
        });
      });
      await screen.findByText(/Projections have been turned off/);
      release();
      await screen.findByText('Reviewed plan was saved.');
      expect(
        screen.getByText('Projections are not available.')
      ).toBeInTheDocument();
      expect(route.router.state.location.pathname).toBe(portfolioPath);
    } finally {
      release();
      route.cleanup();
    }
  });

  it('revisits completed steps without skipping selection or losing unapplied edits', async () => {
    const api = handleLifecycle();
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      expect(screen.getByRole('button', { name: 'Positions' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
      await reviewWizard(user);
      await user.click(screen.getByRole('button', { name: 'Funding sources' }));
      await user.clear(screen.getByLabelText('Plan name'));
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(screen.getByLabelText('Plan name')).toBeInTheDocument();
      await user.type(screen.getByLabelText('Plan name'), 'Revisited plan');
      await chooseMonth(user, 'Forecast through', '2027-06');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(
        await screen.findByRole('heading', { name: 'Revisited plan' })
      ).toBeInTheDocument();
      expect(screen.getByText('18-month plan')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Funding sources' }));
      await user.click(
        screen.getByRole('button', { name: 'Edit details for Project A' })
      );
      await user.type(screen.getByLabelText('Source name'), ' edited');
      await user.click(screen.getByRole('button', { name: 'Review' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Apply or cancel your open editor'
      );
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(
        screen.getByRole('button', { name: 'Projections dashboard' })
      );
      expect(
        await screen.findByRole('dialog', { name: 'Leave setup?' })
      ).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Stay' }));
      expect(screen.getByLabelText('Plan name')).toHaveValue('Revisited plan');
      expect(api.creates).toHaveLength(0);
      expect(api.seedReads()).toBe(1);
    } finally {
      route.cleanup();
    }
  });

  it('captures once automatically while keeping details typed during a delayed response', async () => {
    const api = handleLifecycle();
    let release!: () => void;
    const responseReady = new Promise<void>((resolve) => {
      release = resolve;
    });
    let captures = 0;
    server.use(
      http.get(createUrl + '/seed', async () => {
        captures++;
        await responseReady;
        return HttpResponse.json({ draft: api.seed, roster: api.roster });
      })
    );
    const route = renderPlans(true);
    const user = userEvent.setup();
    try {
      await user.click(await screen.findByRole('button', { name: 'New plan' }));
      await screen.findByText('Loading funding sources...');
      expect(
        screen.queryByRole('button', { name: 'Load funding sources' })
      ).not.toBeInTheDocument();
      await user.type(
        screen.getByLabelText('Plan name'),
        'Typed while loading'
      );
      expect(
        screen.queryByLabelText('What are you exploring? (optional)')
      ).not.toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Add a note (optional)' })
      );
      await user.type(
        screen.getByLabelText('What are you exploring? (optional)'),
        'Keep the renewal assumption.'
      );
      await user.click(screen.getByRole('button', { name: 'Hide note' }));
      expect(
        screen.queryByLabelText('What are you exploring? (optional)')
      ).not.toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Edit note (optional)' })
      );
      expect(
        screen.getByLabelText('What are you exploring? (optional)')
      ).toHaveValue('Keep the renewal assumption.');
      expect(screen.getByLabelText('Forecast through')).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
      release();
      await screen.findByRole('searchbox', {
        name: 'Search funding sources',
      });
      expect(
        screen.getByText('0 sources across 0 projects')
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Plan name')).toHaveValue(
        'Typed while loading'
      );
      expect(
        screen.getByLabelText('What are you exploring? (optional)')
      ).toHaveValue('Keep the renewal assumption.');
      expect(screen.getByLabelText('Forecast through')).toHaveValue('2026-12');
      await chooseMonth(user, 'Forecast through', '2027-06');
      await reviewWizard(user);
      for (const label of [
        'Edit positions',
        'Edit funding sources',
        'Edit large expenses',
      ]) {
        await user.click(screen.getByRole('button', { name: label }));
        if (label === 'Edit positions') {
          await user.click(
            screen.getByRole('button', {
              name: 'Edit Alex Example',
            })
          );
          await user.clear(screen.getByLabelText('Full-time annual salary'));
          await user.type(
            screen.getByLabelText('Full-time annual salary'),
            '84000'
          );
          await user.click(screen.getByRole('button', { name: 'Apply' }));
        }
        await user.click(
          screen.getByRole('button', { name: 'Return to review' })
        );
        await screen.findByRole('button', {
          name: 'Create plan & open workspace',
        });
      }
      expect(screen.getByLabelText('Plan notes (optional)')).toHaveValue(
        'Keep the renewal assumption.'
      );
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await waitFor(() => expect(api.creates).toHaveLength(1));
      expect(api.creates[0].draft).toMatchObject({
        content: { forecastMonths: 18, notes: 'Keep the renewal assumption.' },
        name: 'Typed while loading',
      });
      expect(api.creates[0].draft.content.appointments[0].monthlySalary).toBe(
        7000
      );
      expect(captures).toBe(1);
    } finally {
      release();
      route.cleanup();
    }
  });

  it('cancels untouched automatic capture without a discard prompt and ignores its late response', async () => {
    const api = handleLifecycle();
    let release!: () => void;
    const responseReady = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get(createUrl + '/seed', async () => {
        await responseReady;
        return HttpResponse.json({ draft: api.seed, roster: api.roster });
      })
    );
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await user.click(await screen.findByRole('button', { name: 'New plan' }));
      await screen.findByText('Loading funding sources...');
      await user.click(screen.getByRole('button', { name: 'Cancel setup' }));
      await screen.findByRole('button', { name: 'New plan' });
      expect(
        screen.queryByRole('dialog', { name: 'Leave setup?' })
      ).not.toBeInTheDocument();
      await act(async () => {
        release();
        await responseReady;
      });
      expect(
        screen.queryByRole('region', { name: 'New plan setup' })
      ).not.toBeInTheDocument();
      expect(api.creates).toHaveLength(0);
    } finally {
      release();
      route.cleanup();
    }
  });

  it('does not treat a completed automatic capture as user work or allow an unnamed plan to continue', async () => {
    handleLifecycle();
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await user.click(await screen.findByRole('button', { name: 'New plan' }));
      await screen.findByRole('searchbox', {
        name: 'Search funding sources',
      });
      expect(
        screen.getByRole('checkbox', {
          name: 'Include all sources for Project A',
        })
      ).not.toBeChecked();
      expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Cancel setup' }));
      await screen.findByRole('button', { name: 'New plan' });
      expect(
        screen.queryByRole('dialog', { name: 'Leave setup?' })
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it('updates the funding source preview when the forecast duration changes', async () => {
    const { seed } = handleLifecycle();
    seed.content.fundingSources[0].startDate = '2027-01-01';
    seed.content.fundingSources[0].endDate = null;
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      await chooseInitialProjects(user, ['Project A']);
      expect(screen.getByText(/Outside this forecast/)).toBeVisible();
      await chooseMonth(user, 'Forecast through', '2027-06');
      expect(
        screen.queryByText(/Outside this forecast/)
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it('retains wizard duration and notes when revisiting setup and creates them with the original snapshot', async () => {
    const api = handleLifecycle();
    api.seed.content.appointments[0].allocations[0].percent = 0.25;
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user, 'Detailed plan');
      expect(screen.getByLabelText('Forecast through')).toHaveValue('2026-12');
      await chooseMonth(user, 'Forecast through', '2027-01');
      await reviewWizard(user);
      expect(
        screen.getByText('Jan 2026 through Jan 2027.')
      ).toBeInTheDocument();
      const notes = 'Assume renewal in June.\n  Keep this indentation.';
      await user.type(screen.getByLabelText('Plan notes (optional)'), notes);
      expect(
        screen.getByRole('region', { name: 'Items to review' })
      ).toHaveTextContent("1 position isn't fully funded.");
      await user.click(screen.getByRole('button', { name: 'Edit positions' }));
      await screen.findByRole('button', {
        name: 'Edit Alex Example',
      });
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      expect(screen.getByLabelText('Plan notes (optional)')).toHaveValue(notes);
      await user.click(
        screen.getByRole('button', { name: 'Edit large expenses' })
      );
      await screen.findByRole('button', { name: 'Add a large expense' });
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      expect(screen.getByLabelText('Plan notes (optional)')).toHaveValue(notes);
      await user.click(
        screen.getByRole('button', { name: 'Edit funding sources' })
      );
      expect(screen.getByLabelText('Forecast through')).toHaveValue('2027-01');
      await chooseMonth(user, 'Forecast through', '2028-12');
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      expect(screen.getByLabelText('Plan notes (optional)')).toHaveValue(notes);
      expect(
        screen.getByText('Jan 2026 through Dec 2028.')
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      ).toBeEnabled();
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await waitFor(() => expect(api.creates).toHaveLength(1));
      expect(api.creates[0].draft).toMatchObject({
        content: { forecastMonths: 36, notes },
        name: 'Detailed plan',
        seededAt: api.seed.seededAt,
      });
      expect(api.seedReads()).toBe(1);
      await user.click(
        await screen.findByRole('button', { name: 'Edit plan details' })
      );
      expect(screen.getByLabelText('Forecast through')).toHaveValue('2028-12');
      expect(screen.getByLabelText('Plan notes (optional)')).toHaveValue(notes);
      expect(
        screen.queryByRole('region', { name: 'Plan notes' })
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
    } finally {
      route.cleanup();
    }
  });

  it('leaves funding splits and import notices for the workspace', async () => {
    const api = handleLifecycle();
    api.seed.content.appointments[0].hasUnmatchedFunding = true;
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      await chooseInitialProjects(user, ['Project A', 'Project B']);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
      );
      await user.click(await screen.findByRole('button', { name: 'Continue' }));
      await screen.findByRole('button', { name: 'Edit Alex Example' });
      expect(
        screen.queryByText(/An imported funding task could not be matched/)
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Edit allocations/ })
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await waitFor(() => expect(api.creates).toHaveLength(1));
      expect(
        api.creates[0].draft.content.appointments[0].hasUnmatchedFunding
      ).toBe(true);
      expect(api.creates[0].draft.content.appointments[0].allocations).toEqual(
        api.seed.content.appointments[0].allocations
      );
    } finally {
      route.cleanup();
    }
  });

  it('requires a retained imported salary before creating and accepts an entered zero', async () => {
    const api = handleLifecycle();
    api.seed.content.appointments[0].monthlySalary = null;
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user, 'Incomplete salary plan');
      await reviewWizard(user);
      expect(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      ).toBeDisabled();
      expect(api.creates).toHaveLength(0);
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await user.click(screen.getByRole('button', { name: 'Back' }));
      await user.click(
        screen.getByRole('button', {
          name: 'Edit Alex Example',
        })
      );
      await user.type(
        await screen.findByLabelText('Full-time annual salary'),
        '0'
      );
      await user.click(screen.getByRole('button', { name: 'Apply' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await waitFor(() => expect(api.creates).toHaveLength(1));
      expect(api.creates[0].draft.content.appointments[0].monthlySalary).toBe(
        0
      );
    } finally {
      route.cleanup();
    }
  });

  it('saves the reviewed wizard snapshot before opening its saved workspace and then uses normal saves', async () => {
    const api = handleLifecycle();
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      expect(
        screen.queryByRole('combobox', { name: 'Averaging window' })
      ).not.toBeInTheDocument();
      expect(api.creates).toHaveLength(0);
      await chooseInitialProjects(user, ['Project A', 'Project B']);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
      );
      await screen.findByRole('button', { name: 'Continue' });
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(
        await screen.findByRole('button', {
          name: 'Edit Alex Example',
        })
      );
      const salary = screen.getByRole('textbox', {
        name: 'Full-time annual salary',
      });
      await user.clear(salary);
      await user.type(salary, '132000');
      await user.click(screen.getByRole('button', { name: 'Apply' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      expect(api.creates).toHaveLength(0);
      expect(
        screen.queryByRole('button', { name: 'Save plan' })
      ).not.toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await waitFor(() =>
        expect(route.router.state.location.pathname).toBe(portfolioPath + '/71')
      );
      expect(api.creates).toHaveLength(1);
      expect(api.creates[0]).toMatchObject({
        creationKey: expect.any(String),
        draft: {
          content: {
            appointments: [{ monthlySalary: 11_000 }],
            fundingSources: api.seed.content.fundingSources,
            historyMonths: 3,
          },
          name: 'Reviewed plan',
          seededAt: api.seed.seededAt,
        },
      });
      expect(api.seedReads()).toBe(1);
      expect(api.seedHistoryWindows).toEqual([3]);
      await user.click(await screen.findByRole('button', { name: 'Staffing' }));
      await user.click(
        screen.getByRole('button', {
          name: 'Edit appointment for Alex Example',
        })
      );
      expect(
        screen.getByRole('textbox', { name: 'Full-time annual salary' })
      ).toHaveValue('132000.00');
      await user.clear(
        screen.getByRole('textbox', { name: 'Full-time annual salary' })
      );
      await user.type(
        screen.getByRole('textbox', { name: 'Full-time annual salary' }),
        '144000'
      );
      await user.click(screen.getByRole('button', { name: 'Apply' }));
      await user.click(screen.getByRole('button', { name: 'Save plan' }));
      await screen.findByRole('button', { name: '✓ Saved' });
      expect(api.updates).toHaveLength(1);
      expect(api.updates[0]).toMatchObject({
        content: {
          appointments: [{ monthlySalary: 12_000 }],
          comparison: { appointments: [{ monthlySalary: 10_000 }] },
        },
        expectedSeededAt: api.seed.seededAt,
        expectedUpdatedAt: '2026-02-01T00:00:00.0000001Z',
      });
      expect(api.creates).toHaveLength(1);
    } finally {
      route.cleanup();
    }
  });

  it('keeps setup choices after a seed failure and creates nothing when setup is canceled', async () => {
    const api = handleLifecycle();
    let attempts = 0;
    server.use(
      http.get(createUrl + '/seed', () => {
        attempts++;
        return attempts === 1
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({
              draft: {
                ...api.seed,
                content: { ...api.seed.content, historyMonths: 3 },
              },
              roster: api.roster,
            });
      })
    );
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user, 'Keep my choices');
      await screen.findByRole('alert');
      expect(screen.getByRole('textbox', { name: 'Plan name' })).toHaveValue(
        'Keep my choices'
      );
      await user.click(screen.getByRole('button', { name: 'Retry funding' }));
      await chooseInitialProjects(user, ['Project A', 'Project B']);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
      );
      await user.click(await screen.findByRole('button', { name: 'Continue' }));
      await screen.findByRole('button', {
        name: 'Edit Alex Example',
      });
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await screen.findByRole('button', { name: 'Add a large expense' });
      expect(attempts).toBe(2);
      await user.click(screen.getByRole('button', { name: 'Cancel setup' }));
      await screen.findByRole('dialog', { name: 'Leave setup?' });
      await user.click(screen.getByRole('button', { name: 'Discard' }));
      await screen.findByRole('button', { name: 'New plan' });
      expect(api.creates).toHaveLength(0);
      expect(api.stored.size).toBe(0);
    } finally {
      route.cleanup();
    }
  });

  it('adds large one-time expenses without changing projected spending', async () => {
    const api = handleLifecycle();
    const category = SUPPLIES_CATEGORY;
    api.seed.content.fundingSources[0].runRates = [
      { expenditureCategory: category, historyMonths: 3, monthlyAmount: 500 },
    ];
    const captured = structuredClone(api.seed);
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user, 'Reviewed expense plan');
      await chooseInitialProjects(user, ['Project A', 'Project B']);
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
      );
      await user.click(await screen.findByRole('button', { name: 'Continue' }));
      await screen.findByRole('button', { name: 'Edit Alex Example' });
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      expect(
        screen.queryByRole('button', { name: 'Change history window' })
      ).not.toBeInTheDocument();
      await user.click(
        screen.getByRole('button', { name: 'Add a large expense' })
      );
      expect(screen.queryByLabelText('Frequency')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Charge to')).toHaveValue('');
      await user.type(screen.getByLabelText('Expense name'), 'Sequencer');
      await user.selectOptions(screen.getByLabelText('Category'), category);
      await user.type(screen.getByLabelText('Amount'), '25000');
      expect(
        screen.getByRole('button', { name: 'Apply expense' })
      ).toBeDisabled();
      await user.selectOptions(screen.getByLabelText('Charge to'), '1');
      await user.click(screen.getByRole('button', { name: 'Apply expense' }));
      await screen.findByRole('button', { name: 'Edit Sequencer' });
      expect(api.creates).toHaveLength(0);
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await waitFor(() =>
        expect(route.router.state.location.pathname).toBe(portfolioPath + '/71')
      );

      expect(api.creates).toHaveLength(1);
      expect(api.creates[0].draft).toEqual({
        ...captured,
        content: {
          ...captured.content,
          fundingSources: [
            {
              ...captured.content.fundingSources[0],
              expenses: [
                {
                  amount: 25_000,
                  description: 'Sequencer',
                  endMonth: null,
                  expenditureCategory: category,
                  id: 1,
                  kind: 'OneTime',
                  startMonth: '2026-01-01',
                },
              ],
            },
            captured.content.fundingSources[1],
          ],
        },
        name: 'Reviewed expense plan',
      });
      expect(api.seedReads()).toBe(1);
      expect(api.seed).toEqual(captured);
    } finally {
      route.cleanup();
    }
  });

  it('recovers a lost creation response with the same reviewed payload and key', async () => {
    const api = handleLifecycle();
    server.use(
      http.post(createUrl, async ({ request }) => {
        const saved = api.create(
          (await request.json()) as CreateProjectionDraftRequest
        );
        return api.creates.length === 1
          ? HttpResponse.error()
          : HttpResponse.json(saved);
      })
    );
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      await reviewWizard(user);
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await screen.findByRole('button', { name: 'Retry creation' });
      expect(route.router.state.location.pathname).toBe(portfolioPath);
      expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
      expect(screen.getByLabelText('Plan notes (optional)')).toBeDisabled();
      for (const name of [
        'Edit funding sources',
        'Edit positions',
        'Edit large expenses',
      ]) {
        expect(screen.getByRole('button', { name })).toBeDisabled();
      }
      expect(api.stored.size).toBe(1);
      await user.click(screen.getByRole('button', { name: 'Retry creation' }));
      await waitFor(() =>
        expect(route.router.state.location.pathname).toBe(portfolioPath + '/71')
      );
      expect(api.creates).toHaveLength(2);
      expect(api.creates[1]).toEqual(api.creates[0]);
      expect(api.stored.size).toBe(1);
    } finally {
      route.cleanup();
    }
  });

  it('duplicates captured inputs while fresh seed data is unavailable and recovers a lost copy response', async () => {
    const original = createSalaryExample();
    original.name = 'Saved original';
    original.content.forecastMonths = 18;
    original.content.notes = 'Keep this assumption\n  in the copy';
    const api = handleLifecycle([original]);
    let seedReads = 0;
    server.use(
      http.get(createUrl + '/seed', () => {
        seedReads++;
        return new HttpResponse(null, { status: 503 });
      }),
      http.post(
        '/api/projections/:id/duplicate',
        async ({ params, request }) => {
          const saved = api.duplicate(
            Number(params.id),
            (await request.json()) as DuplicateProjectionRequest
          );
          return api.duplicates.length === 1
            ? HttpResponse.error()
            : HttpResponse.json(saved);
        }
      )
    );
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      await user.click(
        await screen.findByRole('button', {
          name: 'Duplicate plan Saved original',
        })
      );
      await user.click(
        await screen.findByRole('button', {
          name: 'Retry duplicate Saved original',
        })
      );
      await waitFor(() =>
        expect(route.router.state.location.pathname).toBe(portfolioPath + '/71')
      );
      expect(seedReads).toBe(0);
      expect(api.duplicates).toHaveLength(2);
      expect(api.duplicates[1]).toEqual(api.duplicates[0]);
      expect(api.stored.size).toBe(2);
      expect(api.stored.get(original.id)).toEqual(original);
      expect(api.stored.get(71)).toMatchObject({
        content: {
          appointments: original.content.appointments,
          forecastMonths: original.content.forecastMonths,
          fundingSources: original.content.fundingSources,
          notes: original.content.notes,
        },
        seededAt: original.seededAt,
      });
    } finally {
      route.cleanup();
    }
  });

  it('does not navigate back after leaving a pending creation', async () => {
    const api = handleLifecycle();
    let finish!: () => void;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    server.use(
      http.post(createUrl, async ({ request }) => {
        const saved = api.create(
          (await request.json()) as CreateProjectionDraftRequest
        );
        await held;
        return HttpResponse.json(saved);
      })
    );
    const route = renderPlans();
    const user = userEvent.setup();
    try {
      await startWizard(user);
      await reviewWizard(user);
      await user.click(
        screen.getByRole('button', { name: 'Create plan & open workspace' })
      );
      await waitFor(() => expect(api.creates).toHaveLength(1));
      await act(async () => {
        void route.router.navigate({ to: '/help' });
      });
      await screen.findByRole('dialog', { name: 'Leave while creating?' });
      await user.click(screen.getByRole('button', { name: 'Leave anyway' }));
      await waitFor(() =>
        expect(route.router.state.location.pathname).toBe('/help')
      );
      await act(async () => finish());
      await waitFor(() =>
        expect(
          route.queryClient.getQueryData<Projection>(
            projectionQueryOptions(71, projectionViewer, projectionViewer.iamId)
              .queryKey
          )?.id
        ).toBe(71)
      );
      expect(route.router.state.location.pathname).toBe('/help');
    } finally {
      finish();
      route.cleanup();
    }
  });

  it('does not let a late duplicate replace a chosen plan while its loader is pending', async () => {
    const original = createSalaryExample();
    original.name = 'Saved original';
    original.content.forecastMonths = 18;
    original.content.notes = 'Keep this assumption\n  in the copy';
    const destination = {
      ...createSalaryExample(),
      id: 2,
      name: 'Chosen plan',
    };
    const api = handleLifecycle([original, destination]);
    let finishDuplicate!: () => void;
    let finishDestination!: () => void;
    const heldDuplicate = new Promise<void>((resolve) => {
      finishDuplicate = resolve;
    });
    const heldDestination = new Promise<void>((resolve) => {
      finishDestination = resolve;
    });
    let destinationReads = 0;
    server.use(
      http.post(
        '/api/projections/:id/duplicate',
        async ({ params, request }) => {
          const saved = api.duplicate(
            Number(params.id),
            (await request.json()) as DuplicateProjectionRequest
          );
          await heldDuplicate;
          return HttpResponse.json(saved);
        }
      ),
      http.get('/api/projections/2', async () => {
        destinationReads++;
        await heldDestination;
        return HttpResponse.json(destination);
      })
    );
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      await user.click(
        await screen.findByRole('button', {
          name: 'Duplicate plan Saved original',
        })
      );
      await waitFor(() => expect(api.duplicates).toHaveLength(1));
      await user.click(
        screen.getByRole('button', { name: 'Edit plan details' })
      );
      expect(
        screen.getByRole('button', { name: 'Delete plan' })
      ).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await act(async () => {
        void route.router.navigate({
          params: { iamId: 'IAM-PREVIEW', projectionId: '2' },
          to: '/projections/$iamId/$projectionId',
        });
      });
      await waitFor(() => expect(destinationReads).toBe(1));
      await act(async () => finishDuplicate());
      await waitFor(() =>
        expect(
          route.queryClient.getQueryData<Projection>(
            projectionQueryOptions(71, projectionViewer, projectionViewer.iamId)
              .queryKey
          )?.id
        ).toBe(71)
      );
      expect(route.router.state.location.pathname).toBe(portfolioPath + '/2');
      await act(async () => finishDestination());
      await screen.findByRole('heading', { name: 'Chosen plan' });
      expect(route.router.state.location.pathname).toBe(portfolioPath + '/2');
    } finally {
      finishDuplicate();
      finishDestination();
      route.cleanup();
    }
  });
  it('keeps deletion confirmation safe, preserves canceled typing, and removes only the confirmed saved version', async () => {
    const original = createSalaryExample();
    original.name = 'Delete candidate';
    original.updatedAt = '2026-02-01T00:00:00.1234567Z';
    const api = handleLifecycle([original]);
    const tokens: string[] = [];
    server.use(
      http.delete('/api/projections/:id', ({ params, request }) => {
        tokens.push(
          new URL(request.url).searchParams.get('expectedUpdatedAt')!
        );
        api.stored.delete(Number(params.id));
        return new HttpResponse(null, { status: 204 });
      })
    );
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      await user.click(
        await screen.findByRole('button', { name: 'Edit plan details' })
      );
      await user.clear(screen.getByRole('textbox', { name: 'Plan name' }));
      await user.type(
        screen.getByRole('textbox', { name: 'Plan name' }),
        'Unapplied name'
      );
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(tokens).toEqual([]);
      expect(screen.getByRole('textbox', { name: 'Plan name' })).toHaveValue(
        'Unapplied name'
      );
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      await user.click(
        screen.getByRole('button', { name: 'Permanently delete plan' })
      );
      await waitFor(() =>
        expect(route.router.state.location.pathname).toBe(portfolioPath)
      );
      expect(tokens).toEqual([original.updatedAt]);
      expect(
        route.queryClient.getQueryData(
          projectionQueryOptions(
            original.id,
            projectionViewer,
            projectionViewer.iamId
          ).queryKey
        )
      ).toBeUndefined();
      expect(
        screen.queryByRole('dialog', { name: 'Leave this plan?' })
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it('retries deletion against the original timestamp and requires whole-plan reload after a conflict', async () => {
    const original = createSalaryExample();
    original.name = 'Versioned plan';
    const api = handleLifecycle([original]);
    const tokens: string[] = [];
    server.use(
      http.delete('/api/projections/:id', ({ request }) => {
        tokens.push(
          new URL(request.url).searchParams.get('expectedUpdatedAt')!
        );
        return tokens.length === 1
          ? HttpResponse.error()
          : new HttpResponse(null, { status: 409 });
      })
    );
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      await user.click(
        await screen.findByRole('button', { name: 'Edit plan details' })
      );
      await user.clear(screen.getByRole('textbox', { name: 'Plan name' }));
      await user.type(
        screen.getByRole('textbox', { name: 'Plan name' }),
        'Local typing'
      );
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      await user.click(
        screen.getByRole('button', { name: 'Permanently delete plan' })
      );
      await user.click(
        await screen.findByRole('button', { name: 'Retry delete' })
      );
      await screen.findByText(/This plan changed since you opened it/);
      expect(tokens).toEqual([original.updatedAt, original.updatedAt]);
      expect(
        screen.queryByRole('button', { name: 'Retry delete' })
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('textbox', { name: 'Plan name' })).toHaveValue(
        'Local typing'
      );
      const newer = {
        ...original,
        name: 'Reviewed newer plan',
        updatedAt: '2026-04-01T00:00:00.7654321Z',
      };
      api.stored.set(original.id, newer);
      let failReload = true;
      server.use(
        http.get('/api/projections/:id', () =>
          failReload
            ? new HttpResponse(null, { status: 503 })
            : HttpResponse.json(newer)
        )
      );
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      await user.click(
        await screen.findByRole('button', {
          name: 'Discard edits and reload plan',
        })
      );
      await screen.findAllByText(/The saved plan could not be loaded/);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('textbox', { name: 'Plan name' })).toHaveValue(
        'Local typing'
      );
      failReload = false;
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      await user.click(
        screen.getByRole('button', { name: 'Discard edits and reload plan' })
      );
      await screen.findByRole('heading', { level: 1, name: newer.name });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(tokens).toEqual([original.updatedAt, original.updatedAt]);
      await user.click(
        screen.getByRole('button', { name: 'Edit plan details' })
      );
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      await user.click(
        screen.getByRole('button', { name: 'Permanently delete plan' })
      );
      await waitFor(() => expect(tokens.at(-1)).toBe(newer.updatedAt));
    } finally {
      route.cleanup();
    }
  });

  it('requires saving applied edits before duplicating the saved plan', async () => {
    const original = createSalaryExample();
    original.name = 'Saved version';
    const api = handleLifecycle([original]);
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      const duplicate = await screen.findByRole('button', {
        name: 'Duplicate plan Saved version',
      });
      expect(duplicate).toBeEnabled();
      await user.click(
        screen.getByRole('button', { name: 'Edit plan details' })
      );
      await user.clear(screen.getByRole('textbox', { name: 'Plan name' }));
      await user.type(
        screen.getByRole('textbox', { name: 'Plan name' }),
        'Edited version'
      );
      await user.click(
        screen.getByRole('button', { name: 'Apply plan details' })
      );
      expect(duplicate).toBeDisabled();
      expect(duplicate).toHaveAttribute(
        'title',
        'Save changes before duplicating'
      );
      expect(api.duplicates).toEqual([]);
    } finally {
      route.cleanup();
    }
  });
  it('recovers a lost deletion response when retry confirms absence, but preserves work on transient failure', async () => {
    const original = createSalaryExample();
    const api = handleLifecycle([original]);
    let attempts = 0;
    const tokens: string[] = [];
    server.use(
      http.delete('/api/projections/:id', ({ request }) => {
        attempts++;
        tokens.push(
          new URL(request.url).searchParams.get('expectedUpdatedAt')!
        );
        if (attempts === 1) {
          return new HttpResponse(null, { status: 503 });
        }
        if (attempts === 2) {
          api.stored.delete(original.id);
          return HttpResponse.error();
        }
        return new HttpResponse(null, { status: 404 });
      })
    );
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      await user.click(
        await screen.findByRole('button', { name: 'Edit plan details' })
      );
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      await user.click(
        screen.getByRole('button', { name: 'Permanently delete plan' })
      );
      await screen.findByRole('button', { name: 'Retry delete' });
      expect(route.router.state.location.pathname).toBe(
        `${portfolioPath}/${original.id}`
      );
      expect(api.stored.has(original.id)).toBe(true);
      await user.click(screen.getByRole('button', { name: 'Retry delete' }));
      await waitFor(() => expect(attempts).toBe(2));
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Retry delete' })
        ).toBeEnabled()
      );
      await user.click(screen.getByRole('button', { name: 'Retry delete' }));
      await waitFor(() =>
        expect(route.router.state.location.pathname).toBe(portfolioPath)
      );
      expect(tokens).toEqual([
        original.updatedAt,
        original.updatedAt,
        original.updatedAt,
      ]);
      expect(
        route.queryClient.getQueryData(
          projectionQueryOptions(
            original.id,
            projectionViewer,
            projectionViewer.iamId
          ).queryKey
        )
      ).toBeUndefined();
    } finally {
      route.cleanup();
    }
  });
  it('does not redirect after leaving an in-flight deletion', async () => {
    const original = createSalaryExample();
    const destination = { ...original, id: 2, name: 'Chosen destination' };
    const api = handleLifecycle([original, destination]);
    let finish!: () => void;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let requests = 0;
    server.use(
      http.delete('/api/projections/:id', async () => {
        requests++;
        await held;
        api.stored.delete(original.id);
        return new HttpResponse(null, { status: 204 });
      })
    );
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      await user.click(
        await screen.findByRole('button', { name: 'Edit plan details' })
      );
      await user.click(screen.getByRole('button', { name: 'Delete plan' }));
      await user.click(
        screen.getByRole('button', { name: 'Permanently delete plan' })
      );
      await waitFor(() => expect(requests).toBe(1));
      await act(async () => {
        void route.router.navigate({
          params: { iamId: 'IAM-PREVIEW', projectionId: '2' },
          to: '/projections/$iamId/$projectionId',
        });
      });
      await user.click(await screen.findByRole('button', { name: 'Discard' }));
      await screen.findByRole('heading', { level: 1, name: destination.name });
      await act(async () => finish());
      await waitFor(() => expect(api.stored.has(original.id)).toBe(false));
      expect(route.router.state.location.pathname).toBe(`${portfolioPath}/2`);
    } finally {
      finish();
      route.cleanup();
    }
  });
  it('keeps deletion disabled until duplicate destination loading completes', async () => {
    const original = createSalaryExample();
    original.name = 'Copy source';
    const api = handleLifecycle([original]);
    let finishCopy!: () => void;
    let finishLoader!: () => void;
    const heldCopy = new Promise<void>((resolve) => {
      finishCopy = resolve;
    });
    const heldLoader = new Promise<void>((resolve) => {
      finishLoader = resolve;
    });
    let loaderReads = 0;
    server.use(
      http.post(
        '/api/projections/:id/duplicate',
        async ({ params, request }) => {
          const saved = api.duplicate(
            Number(params.id),
            (await request.json()) as DuplicateProjectionRequest
          );
          await heldCopy;
          return HttpResponse.json(saved);
        }
      ),
      http.get('/api/projections/71', async () => {
        loaderReads++;
        await heldLoader;
        return HttpResponse.json(api.stored.get(71));
      })
    );
    const route = renderPlans(false, `${portfolioPath}/${original.id}`);
    const user = userEvent.setup();
    try {
      await user.click(
        await screen.findByRole('button', {
          name: 'Duplicate plan Copy source',
        })
      );
      await waitFor(() => expect(api.duplicates).toHaveLength(1));
      await user.click(
        screen.getByRole('button', { name: 'Edit plan details' })
      );
      expect(
        screen.getByRole('button', { name: 'Delete plan' })
      ).toBeDisabled();
      await act(async () => finishCopy());
      await waitFor(() => expect(loaderReads).toBe(1));
      expect(
        screen.getByRole('button', { name: 'Delete plan' })
      ).toBeDisabled();
      await act(async () => finishLoader());
      await screen.findByRole('heading', {
        level: 1,
        name: 'Copy source copy',
      });
    } finally {
      finishCopy();
      finishLoader();
      route.cleanup();
    }
  });
});
