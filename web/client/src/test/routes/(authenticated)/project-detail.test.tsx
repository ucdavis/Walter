import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ProjectRecord } from '@/queries/project.ts';
import type { ProjectProjectionResult } from '@/queries/projectProjection.ts';
import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';
import { createPersonnel, createProject } from '@/test/fixtures/project.ts';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

const emptyProjection: ProjectProjectionResult = {
  categories: [],
  periods: [],
};

const setupHandlers = (
  user: { employeeId: string; name: string },
  projects: ProjectRecord[],
  projection: ProjectProjectionResult = emptyProjection
) => {
  server.use(
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: `${user.name.toLowerCase()}@example.com`,
        employeeId: user.employeeId,
        id: 'user-1',
        kerberos: user.name.toLowerCase(),
        name: user.name,
        roles: [],
      })
    ),
    http.get('/api/project/managed/by-iam/:iamId', () =>
      HttpResponse.json({ pis: [], projectManager: null })
    ),
    http.get('/api/project/by-iam/:iamId', () => HttpResponse.json(projects)),
    http.get('/api/project/personnel', () => HttpResponse.json([])),
    http.get('/api/project/projection/:projectNumber', () =>
      HttpResponse.json(projection)
    ),
    http.get('/api/project/gl-ppm-reconciliation', () => HttpResponse.json([]))
  );
};

const serveNicknames = (enabled: boolean, editable: string[] = ['P1']) =>
  server.use(
    http.get('/api/project/nicknames/editable', () =>
      HttpResponse.json(editable)
    ),
    http.get('/api/system/features', () =>
      HttpResponse.json({ nicknamesEnabled: enabled })
    )
  );

const createFile = vi.hoisted(() => vi.fn());
const download = vi.hoisted(() => vi.fn());
vi.mock('@/lib/excel/projectWorkbook.ts', () => ({
  createProjectWorkbookFile: createFile,
}));
vi.mock('@/lib/downloadBlob.ts', () => ({ downloadBlob: download }));

const workbookButton = () =>
  screen.getByRole('button', { name: 'Export Project Workbook' });

describe('project workbook export', () => {
  const user = { employeeId: '1000', name: 'PI User' };
  const profile = {
    ...user,
    iamId: '1000',
    id: 'user-1',
    roles: ['FinancialViewer', 'Manager'],
    viewerScope: 'original-scope',
  };
  const initialPath = '/projects/1000/P1';
  const file = new File([], 'Walter_P1.xlsx');

  beforeEach(() => {
    createFile.mockReset().mockResolvedValue(file);
    download.mockClear();
  });

  it('uses only this project and permits a successful empty personnel query without refetching', async () => {
    const project = createProject();
    setupHandlers(user, [project, createProject({ projectNumber: 'P2' })]);
    const pending = Promise.withResolvers<void>();
    server.use(
      http.get('/api/project/personnel', async () => {
        await pending.promise;
        return HttpResponse.json([]);
      })
    );
    const { cleanup } = renderRoute({ initialPath });
    const interaction = userEvent.setup();
    try {
      await waitFor(() => expect(workbookButton()).toBeDisabled());
      await interaction.hover(workbookButton().closest('[tabindex]')!);
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        tooltipDefinitions.projectWorkbookLoading
      );
      pending.resolve();
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      const fetch = vi.spyOn(globalThis, 'fetch');
      try {
        const generating = Promise.withResolvers<File>();
        createFile.mockReturnValueOnce(generating.promise);
        await interaction.click(workbookButton());
        expect(
          await screen.findByRole('button', { name: 'Preparing workbook…' })
        ).toBeDisabled();
        await waitFor(() =>
          expect(createFile).toHaveBeenCalledWith({
            iamId: '1000',
            personnel: [],
            records: [project],
            summary: expect.objectContaining({ projectNumber: 'P1' }),
          })
        );
        generating.resolve(file);
        await waitFor(() =>
          expect(download).toHaveBeenCalledWith(file, file.name)
        );
        expect(fetch).not.toHaveBeenCalled();
        await waitFor(() => expect(workbookButton()).toBeEnabled());
      } finally {
        fetch.mockRestore();
      }
    } finally {
      pending.resolve();
      cleanup();
    }
  });

  it('restarts an uncached portfolio load when the sign-in changes before navigation', async () => {
    setupHandlers(user, [createProject()]);
    const next = { ...profile, viewerScope: 'updated-scope' };
    const seen: (null | string)[] = [];
    server.use(
      http.get('/api/user/me', () =>
        HttpResponse.json(seen.length ? next : profile)
      ),
      http.get('/api/project/by-iam/:iamId', ({ request }) => {
        const scope = request.headers.get('X-Walter-Viewer');
        seen.push(scope);
        return scope === next.viewerScope
          ? HttpResponse.json([createProject({ displayName: 'New portfolio' })])
          : new HttpResponse(null, { status: 409 });
      })
    );
    const { cleanup } = renderRoute({ initialPath });
    try {
      await screen.findByRole('heading', { name: 'New portfolio' });
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      expect(seen).toEqual([profile.viewerScope, next.viewerScope]);
      expect(
        screen.queryByRole('button', { name: 'Try again' })
      ).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('reruns the failed loader on Try again if the first viewer refresh did not resolve the conflict', async () => {
    setupHandlers(user, [createProject()]);
    let blocked = true;
    server.use(
      http.get('/api/project/by-iam/:iamId', () =>
        blocked
          ? new HttpResponse(null, { status: 409 })
          : HttpResponse.json([
              createProject({ displayName: 'Recovered project' }),
            ])
      )
    );
    const { cleanup } = renderRoute({ initialPath });
    try {
      const retry = await screen.findByRole('button', { name: 'Try again' });
      expect(
        screen.queryByRole('button', { name: /export project workbook/i })
      ).not.toBeInTheDocument();
      blocked = false;
      await userEvent.setup().click(retry);
      await screen.findByRole('heading', { name: 'Recovered project' });
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      expect(createFile).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it('binds project and personnel requests to the sign-in that owns the cache', async () => {
    setupHandlers(user, [createProject()]);
    const scopes: (null | string)[] = [];
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(profile)),
      http.get('/api/project/by-iam/:iamId', ({ request }) => {
        scopes.push(request.headers.get('X-Walter-Viewer'));
        return HttpResponse.json([createProject()]);
      }),
      http.get('/api/project/personnel', ({ request }) => {
        scopes.push(request.headers.get('X-Walter-Viewer'));
        return HttpResponse.json([]);
      })
    );
    const { cleanup } = renderRoute({ initialPath });
    try {
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      expect(scopes).toEqual([profile.viewerScope, profile.viewerScope]);
    } finally {
      cleanup();
    }
  });

  it.each([
    ['system', 'features'],
    ['projects', 'by-iam'],
    ['personnel', 'by-iam'],
  ])(
    'rejects a stale %s/%s refresh and restores export after a role change',
    async (group, name) => {
      setupHandlers(user, [createProject()]);
      server.use(http.get('/api/user/me', () => HttpResponse.json(profile)));
      const { cleanup, queryClient } = renderRoute({ initialPath });
      try {
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        const updated = {
          ...profile,
          roles: [...profile.roles, 'DepartmentViewer'],
          viewerScope: 'updated-scope',
        };
        const project = createProject({ displayName: 'Updated project' });
        const employee = createPersonnel({
          name: 'New employee',
          projectId: 'P1',
        });
        const scoped = (request: Request, response: Response) =>
          request.headers.get('X-Walter-Viewer') === updated.viewerScope
            ? response
            : new HttpResponse(null, { status: 409 });
        server.use(
          http.get('/api/user/me', () => HttpResponse.json(updated)),
          http.get('/api/system/features', ({ request }) =>
            scoped(request, HttpResponse.json({ projectWorkbookEnabled: true }))
          ),
          http.get('/api/project/by-iam/:iamId', ({ request }) =>
            scoped(request, HttpResponse.json([project]))
          ),
          http.get('/api/project/personnel', ({ request }) =>
            scoped(request, HttpResponse.json([employee]))
          )
        );
        await act(async () => {
          await expect(
            queryClient.invalidateQueries(
              { queryKey: [group, name] },
              { throwOnError: true }
            )
          ).rejects.toMatchObject({ status: 409 });
        });
        await screen.findByRole('heading', { name: project.displayName });
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        await userEvent.setup().click(workbookButton());
        await waitFor(() => expect(download).toHaveBeenCalledOnce());
        expect(createFile).toHaveBeenCalledWith(
          expect.objectContaining({ personnel: [employee], records: [project] })
        );
      } finally {
        cleanup();
      }
    }
  );

  it.each([
    ['account', { employeeId: '2000', iamId: '2000', id: 'user-2' }],
    ['employee number', { employeeId: '2000' }],
    ['financial role', { roles: ['Manager'] }],
    ['effective session', { viewerScope: 'different-scope' }],
  ] as const)(
    'reuses the loader and personnel for stable access, then replaces both on a change of %s',
    async (_, change) => {
      const first = createProject({ displayName: 'First project record' });
      const second = createProject({
        budget: 2500,
        displayName: 'Second project record',
      });
      const firstEmployee = createPersonnel({
        name: 'First employee',
        projectId: 'P1',
      });
      const secondEmployee = createPersonnel({
        name: 'Second employee',
        projectId: 'P1',
      });
      setupHandlers(user, [first]);
      const viewer = vi.fn(() => HttpResponse.json(profile));
      const projects = vi.fn(() => HttpResponse.json([first]));
      const personnel = vi.fn(() => HttpResponse.json([firstEmployee]));
      server.use(
        http.get('/api/user/me', viewer),
        http.get('/api/project/by-iam/:iamId', projects),
        http.get('/api/project/personnel', personnel)
      );
      const { cleanup } = renderRoute({ initialPath });
      const pending = Promise.withResolvers<void>();
      const generating = Promise.withResolvers<File>();
      const interaction = userEvent.setup();
      try {
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        expect(viewer).toHaveBeenCalledTimes(2);
        viewer.mockClear();
        viewer.mockImplementationOnce(() =>
          HttpResponse.json({
            ...profile,
            roles: ['Manager', 'FinancialViewer'],
          })
        );
        window.dispatchEvent(new Event('visibilitychange'));
        await waitFor(() => expect(viewer).toHaveBeenCalledOnce());
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        expect(projects).toHaveBeenCalledTimes(1);
        expect(personnel).toHaveBeenCalledTimes(1);

        createFile.mockReturnValueOnce(generating.promise);
        await interaction.click(workbookButton());
        await waitFor(() => expect(createFile).toHaveBeenCalledTimes(1));
        server.use(
          http.get('/api/user/me', () =>
            HttpResponse.json({ ...profile, ...change })
          ),
          http.get('/api/project/by-iam/:iamId', () =>
            HttpResponse.json([second])
          ),
          http.get('/api/project/personnel', async () => {
            await pending.promise;
            return HttpResponse.json([secondEmployee]);
          })
        );
        window.dispatchEvent(new Event('visibilitychange'));
        await screen.findByRole('heading', { name: second.displayName });
        expect(workbookButton()).toBeDisabled();
        expect(screen.queryByText(/First employee/)).not.toBeInTheDocument();
        generating.resolve(file);
        pending.resolve();
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        expect(download).not.toHaveBeenCalled();
        await interaction.click(workbookButton());
        await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
        expect(createFile).toHaveBeenLastCalledWith({
          iamId: '1000',
          personnel: [secondEmployee],
          records: [second],
          summary: expect.objectContaining({
            totals: expect.objectContaining({ budget: 2500 }),
          }),
        });
      } finally {
        generating.resolve(file);
        pending.resolve();
        cleanup();
      }
    }
  );

  it.each([
    ['visibilitychange', { employeeId: '3000', iamId: '3000', id: 'user-3' }],
    ['focus', { employeeId: '3000', iamId: '3000', id: 'user-3' }],
    ['focus', { roles: ['Manager'] }],
  ] as const)(
    'rejects cached payroll on %s after the viewer loses access (%j)',
    async (event, change) => {
      setupHandlers(user, [createProject()]);
      server.use(
        http.get('/api/user/me', () => HttpResponse.json(profile)),
        http.get('/api/project/personnel', () =>
          HttpResponse.json([
            createPersonnel({ name: 'Previous employee', projectId: 'P1' }),
          ])
        )
      );
      const { cleanup } = renderRoute({ initialPath });
      const pending = Promise.withResolvers<void>();
      try {
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        server.use(
          http.get('/api/user/me', async () => {
            await pending.promise;
            return HttpResponse.json({ ...profile, ...change });
          }),
          http.get('/api/project/by-iam/:iamId', () =>
            HttpResponse.json({}, { status: 403 })
          )
        );
        window.dispatchEvent(new Event(event));
        await waitFor(() => expect(workbookButton()).toBeDisabled());
        pending.resolve();
        await screen.findByRole('heading', {
          name: 'You do not have access to this portfolio',
        });
        expect(
          screen.queryByRole('button', { name: 'Export Project Workbook' })
        ).not.toBeInTheDocument();
        expect(screen.queryByText(/Previous employee/)).not.toBeInTheDocument();
      } finally {
        pending.resolve();
        cleanup();
      }
    }
  );

  it.each(['settled', 'pending'])(
    'checks the viewer on dashboard reentry with %s payroll and skips unrelated pages',
    async (state) => {
      setupHandlers(user, [createProject()]);
      const payroll = Promise.withResolvers<void>();
      const pending = Promise.withResolvers<void>();
      const personnel = vi.fn(async () => {
        await payroll.promise;
        return HttpResponse.json([createPersonnel({ projectId: 'P1' })]);
      });
      server.use(http.get('/api/project/personnel', personnel));
      const { cleanup, queryClient, router } = renderRoute({ initialPath });
      try {
        await waitFor(() => expect(workbookButton()).toBeDisabled());
        await waitFor(() => expect(personnel).toHaveBeenCalledOnce());
        if (state === 'settled') {
          payroll.resolve();
          await waitFor(() => expect(workbookButton()).toBeEnabled());
        }
        await act(() => router.navigate({ to: '/me' }));
        await screen.findByText('Hello PI User!');
        const viewer = vi.fn(async () => {
          await pending.promise;
          return HttpResponse.json({ ...profile, id: 'new-viewer' });
        });
        server.use(
          http.get('/api/user/me', viewer),
          http.get('/api/project/by-iam/:iamId', () =>
            HttpResponse.json({}, { status: 403 })
          )
        );
        await act(async () => {
          window.dispatchEvent(new Event('focus'));
          window.dispatchEvent(new Event('visibilitychange'));
        });
        expect(viewer).not.toHaveBeenCalled();
        await act(() => router.navigate({ to: initialPath }));
        await waitFor(() => expect(workbookButton()).toBeDisabled());
        payroll.resolve();
        await waitFor(() =>
          expect(queryClient.isFetching({ queryKey: ['personnel'] })).toBe(0)
        );
        expect(personnel).toHaveBeenCalledOnce();
        await userEvent.setup().click(workbookButton());
        expect(workbookButton()).toBeDisabled();
        expect(createFile).not.toHaveBeenCalled();
        expect(viewer).toHaveBeenCalledOnce();
        pending.resolve();
        await screen.findByRole('heading', {
          name: 'You do not have access to this portfolio',
        });
      } finally {
        payroll.resolve();
        pending.resolve();
        cleanup();
      }
    }
  );

  it.each(['focus', 'visibilitychange', 'dashboard reentry'])(
    'requires a new profile on each %s even when the previous check is still pending',
    async (event) => {
      setupHandlers(user, [createProject()]);
      const first = Promise.withResolvers<void>();
      const latest = Promise.withResolvers<void>();
      const { cleanup, router } = renderRoute({ initialPath });
      try {
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        const checks = vi
          .fn()
          .mockImplementationOnce(async () => {
            await first.promise;
            return HttpResponse.json({ ...user, id: 'user-1', roles: [] });
          })
          .mockImplementationOnce(async () => {
            await latest.promise;
            return HttpResponse.json({ ...profile, id: 'other' });
          });
        server.use(
          http.get('/api/user/me', checks),
          http.get('/api/project/by-iam/:iamId', () =>
            HttpResponse.json({}, { status: 403 })
          )
        );
        window.dispatchEvent(
          new Event(event === 'dashboard reentry' ? 'focus' : event)
        );
        await waitFor(() => expect(checks).toHaveBeenCalledOnce());
        if (event === 'dashboard reentry') {
          await act(() => router.navigate({ to: '/me' }));
          await screen.findByText('Hello PI User!');
          await act(() => router.navigate({ to: initialPath }));
        } else {
          window.dispatchEvent(new Event(event));
        }
        await waitFor(() => expect(checks).toHaveBeenCalledTimes(2));
        first.resolve();
        await userEvent.setup().click(workbookButton());
        expect(workbookButton()).toBeDisabled();
        expect(createFile).not.toHaveBeenCalled();
        latest.resolve();
        await screen.findByRole('heading', {
          name: 'You do not have access to this portfolio',
        });
      } finally {
        first.resolve();
        latest.resolve();
        cleanup();
      }
    }
  );

  it.each(['focus', 'visibilitychange'])(
    'discards a file started before %s even when the same viewer returns',
    async (event) => {
      setupHandlers(user, [createProject()]);
      const viewer = vi.fn(() => HttpResponse.json(profile));
      server.use(http.get('/api/user/me', viewer));
      const { cleanup, queryClient } = renderRoute({ initialPath });
      const generating = Promise.withResolvers<File>();
      const interaction = userEvent.setup();
      try {
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        viewer.mockClear();
        createFile.mockReturnValueOnce(generating.promise);
        await interaction.click(workbookButton());
        await waitFor(() => expect(createFile).toHaveBeenCalledOnce());
        window.dispatchEvent(new Event(event));
        await waitFor(() => expect(viewer).toHaveBeenCalledOnce());
        await waitFor(() => expect(queryClient.isFetching()).toBe(0));
        generating.resolve(file);
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        expect(download).not.toHaveBeenCalled();
        await interaction.click(workbookButton());
        await waitFor(() =>
          expect(download).toHaveBeenCalledWith(file, file.name)
        );
        expect(viewer).toHaveBeenCalledOnce();
      } finally {
        generating.resolve(file);
        cleanup();
      }
    }
  );

  it('keeps denied payroll and exports hidden until a retry succeeds', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0 } },
    });
    setupHandlers(user, [createProject()]);
    const url = '/api/project/personnel';
    const pending = Promise.withResolvers<void>();
    server.use(
      http.get(url, () =>
        HttpResponse.json([
          createPersonnel({ name: 'Private staff', projectId: 'P1' }),
        ])
      )
    );
    const { cleanup } = renderRoute({ initialPath, queryClient });
    try {
      await screen.findByText(/Private staff/);
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      const section = within(
        screen.getByRole('heading', { name: 'Personnel' }).closest('section')!
      );
      expect(section.getByRole('button', { name: 'Export' })).toBeEnabled();
      const outage = vi.fn(() => new HttpResponse(null, { status: 503 }));
      const recovering = vi.fn(async () => {
        await pending.promise;
        return HttpResponse.json([
          createPersonnel({ name: 'Current staff', projectId: 'P1' }),
        ]);
      });
      server.use(
        http.get(url, () => new HttpResponse(null, { status: 403 }), {
          once: true,
        }),
        http.get(url, outage, { once: true }),
        http.get(url, recovering)
      );
      void queryClient.invalidateQueries({ queryKey: ['personnel', 'by-iam'] });
      const retry = await screen.findByRole('button', {
        name: 'Retry personnel',
      });
      expect(outage).not.toHaveBeenCalled();
      expect(section.queryByText(/Private staff/)).not.toBeInTheDocument();
      expect(section.queryByRole('button', { name: 'Export' })).toBeNull();
      expect(workbookButton()).toBeDisabled();
      await userEvent.setup().click(retry);
      await waitFor(() => expect(recovering).toHaveBeenCalledOnce());
      expect(outage).toHaveBeenCalledOnce();
      expect(section.queryByText(/Private staff/)).not.toBeInTheDocument();
      expect(section.queryByRole('button', { name: 'Export' })).toBeNull();
      expect(workbookButton()).toBeDisabled();
      pending.resolve();
      await section.findByText(/Current staff/);
      expect(section.getByRole('button', { name: 'Export' })).toBeEnabled();
      await waitFor(() => expect(workbookButton()).toBeEnabled());
    } finally {
      pending.resolve();
      cleanup();
    }
  });

  it.each([
    ['projects', 403],
    ['personnel', 403],
    ['features', 403],
    ['projects', 401],
    ['personnel', 401],
    ['features', 401],
  ] as const)(
    'blocks cached and in-progress downloads when the same viewer loses %s access (HTTP %i)',
    async (source, status) => {
      setupHandlers(user, [
        createProject(),
        createProject({ projectNumber: 'P2' }),
      ]);
      server.use(
        http.get('/api/project/personnel', () =>
          HttpResponse.json([createPersonnel({ projectId: 'P1' })])
        )
      );
      const { cleanup, queryClient } = renderRoute({ initialPath });
      const generating = Promise.withResolvers<File>();
      createFile.mockReturnValueOnce(generating.promise);
      try {
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        await userEvent.setup().click(workbookButton());
        await waitFor(() => expect(createFile).toHaveBeenCalledOnce());
        const deny = vi.fn(() => new HttpResponse(null, { status }));
        const endpoints = {
          features: '/api/system/features',
          personnel: '/api/project/personnel',
          projects: '/api/project/by-iam/:iamId',
        };
        server.use(http.get(endpoints[source], deny));
        const refresh = queryClient.invalidateQueries({
          queryKey:
            source === 'features' ? ['system', 'features'] : [source, 'by-iam'],
        });
        await (status === 403 || source === 'personnel'
          ? act(() => refresh)
          : waitFor(() => expect(deny).toHaveBeenCalledOnce()));
        await act(async () => {
          generating.resolve(file);
          await generating.promise;
        });
        expect(download).not.toHaveBeenCalled();
        if (source !== 'personnel' && status === 403) {
          await waitFor(() =>
            expect(
              screen.queryByRole('button', { name: /workbook/i })
            ).not.toBeInTheDocument()
          );
        } else {
          await waitFor(() => expect(workbookButton()).toBeDisabled());
          if (source === 'personnel') {
            expect(
              await screen.findByRole('button', { name: 'Retry personnel' })
            ).toBeEnabled();
          }
        }
      } finally {
        generating.resolve(file);
        cleanup();
      }
    }
  );

  it('offers a sign-in retry after a failed viewer check and recovers without a reload', async () => {
    setupHandlers(user, [createProject()]);
    const { cleanup, queryClient } = renderRoute({ initialPath });
    try {
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      server.use(
        http.get(
          '/api/user/me',
          () => new HttpResponse(null, { status: 503 }),
          { once: true }
        )
      );
      await act(() =>
        queryClient.invalidateQueries({ queryKey: ['users', 'me'] })
      );
      const retry = await screen.findByRole('button', {
        name: 'Retry sign-in check',
      });
      expect(
        screen.queryByRole('button', { name: /export project workbook/i })
      ).not.toBeInTheDocument();
      await userEvent.setup().click(retry);
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      expect(download).not.toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it('blocks export while flags refresh and resumes without refetching the viewer or finances', async () => {
    setupHandlers(user, [createProject()]);
    const flags = { projectWorkbookEnabled: true };
    server.use(
      http.get('/api/system/features', () => HttpResponse.json(flags))
    );
    const { cleanup, queryClient } = renderRoute({ initialPath });
    const pending = Promise.withResolvers<void>();
    try {
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      server.use(
        http.get('/api/system/features', async () => {
          await pending.promise;
          return HttpResponse.json(flags);
        })
      );
      const fetch = vi.spyOn(globalThis, 'fetch');
      try {
        const button = workbookButton();
        const refresh = queryClient.invalidateQueries({
          queryKey: ['system', 'features'],
        });
        button.click();
        await waitFor(() => expect(workbookButton()).toBeDisabled());
        await userEvent.setup().hover(workbookButton().closest('[tabindex]')!);
        expect(await screen.findByRole('tooltip')).toHaveTextContent(
          tooltipDefinitions.projectWorkbookLoading
        );
        expect(createFile).not.toHaveBeenCalled();
        pending.resolve();
        await act(() => refresh);
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        await userEvent.setup().click(workbookButton());
        await waitFor(() =>
          expect(download).toHaveBeenCalledWith(file, file.name)
        );
        expect(fetch).toHaveBeenCalledOnce();
      } finally {
        fetch.mockRestore();
      }
    } finally {
      pending.resolve();
      cleanup();
    }
  });

  it.each([true, false])(
    'waits for a personnel refresh before exporting (empty cache result %s)',
    async (empty) => {
      setupHandlers(user, [createProject()]);
      const old = createPersonnel({
        name: 'Previous employee',
        projectId: 'P1',
      });
      const updated = createPersonnel({
        name: 'Updated employee',
        projectId: 'P1',
      });
      const pending = Promise.withResolvers<void>();
      server.use(
        http.get('/api/project/personnel', () =>
          HttpResponse.json(empty ? [] : [old])
        )
      );
      const { cleanup, queryClient } = renderRoute({ initialPath });
      const interaction = userEvent.setup();
      const generating = Promise.withResolvers<File>();
      try {
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        createFile.mockReturnValueOnce(generating.promise);
        await interaction.click(workbookButton());
        await waitFor(() => expect(createFile).toHaveBeenCalledOnce());
        server.use(
          http.get('/api/project/personnel', async () => {
            await pending.promise;
            return HttpResponse.json([updated]);
          })
        );
        const refresh = queryClient.invalidateQueries({
          queryKey: ['personnel', 'by-iam'],
        });
        await act(async () => {
          generating.resolve(file);
          await generating.promise;
        });
        await waitFor(() => expect(workbookButton()).toBeDisabled());
        expect(download).not.toHaveBeenCalled();
        await interaction.hover(workbookButton().closest('[tabindex]')!);
        expect(await screen.findByRole('tooltip')).toHaveTextContent(
          tooltipDefinitions.projectWorkbookLoading
        );
        pending.resolve();
        await refresh;
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        await interaction.click(workbookButton());
        await waitFor(() =>
          expect(createFile).toHaveBeenLastCalledWith(
            expect.objectContaining({ personnel: [updated] })
          )
        );
        await waitFor(() => expect(download).toHaveBeenCalledOnce());
      } finally {
        generating.resolve(file);
        pending.resolve();
        cleanup();
      }
    }
  );

  it('requires an explicit retry after a personnel error and recovers from a workbook failure', async () => {
    setupHandlers(user, [createProject()]);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0 } },
    });
    server.use(
      http.get('/api/project/personnel', () =>
        HttpResponse.json({}, { status: 500 })
      )
    );
    const { cleanup } = renderRoute({ initialPath, queryClient });
    const interaction = userEvent.setup();
    try {
      const retry = await screen.findByRole('button', {
        name: 'Retry personnel',
      });
      expect(workbookButton()).toBeDisabled();
      await waitFor(() => expect(retry).toBeEnabled());
      server.use(
        http.get('/api/project/personnel', () => HttpResponse.json([]))
      );
      await interaction.click(retry);
      await waitFor(() => expect(workbookButton()).toBeEnabled());
      createFile.mockRejectedValueOnce(new Error('Failed to generate'));
      await interaction.click(workbookButton());
      expect(
        await screen.findByText(/could not create the workbook/i)
      ).toBeInTheDocument();
      expect(workbookButton()).toBeEnabled();
    } finally {
      cleanup();
    }
  });

  it('keeps existing exports available when the workbook feature is off', async () => {
    setupHandlers(user, [createProject()]);
    const viewer = vi.fn(() => HttpResponse.json(profile));
    server.use(
      http.get('/api/user/me', viewer),
      http.get('/api/system/features', () =>
        HttpResponse.json({
          projectCostsEnabled: true,
          projectWorkbookEnabled: false,
        })
      )
    );
    const { cleanup } = renderRoute({ initialPath });
    try {
      await screen.findByRole('link', { name: 'Project Costs' });
      expect(
        screen.queryByRole('button', { name: 'Export Project Workbook' })
      ).not.toBeInTheDocument();
      expect(
        screen.getAllByRole('button', { name: /export/i }).length
      ).toBeGreaterThan(0);
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
        window.dispatchEvent(new Event('visibilitychange'));
      });
      expect(viewer).toHaveBeenCalledOnce();
    } finally {
      cleanup();
    }
  });
});

describe('project detail page', () => {
  describe('nicknames', () => {
    it('rechecks stale membership on a project switch without showing cached editor history', async () => {
      setupHandlers({ employeeId: '1000', name: 'PI User' }, [
        createProject({ projectNickname: 'Startup' }),
        createProject({ projectNumber: 'P2' }),
      ]);
      serveNicknames(true, ['P1', 'P2']);
      const history = '/api/project/nicknames/P1/edit-info';
      server.use(
        http.get(history, () =>
          HttpResponse.json({
            updatedAt: '2026-01-03',
            updatedBy: 'Previous editor',
          })
        )
      );
      const { cleanup, queryClient, router } = renderRoute({
        initialPath: '/projects/1000/P1',
      });
      const user = userEvent.setup();
      const edit = { name: 'Edit Display Name for Test Project' };
      const release = Promise.withResolvers<void>();
      try {
        await user.click(await screen.findByRole('button', edit));
        await screen.findByText(/Previous editor/);
        await user.click(screen.getByRole('button', { name: 'Cancel' }));
        await act(() => router.navigate({ to: '/projects/1000/P2' }));
        // An interrupted permission refresh leaves the shared list stale.
        await act(() =>
          queryClient.invalidateQueries({
            queryKey: ['project-nicknames', 'editable'],
            refetchType: 'none',
          })
        );
        server.use(
          http.get('/api/project/nicknames/editable', async () => {
            await release.promise;
            return HttpResponse.json(['P2']);
          }),
          http.get(history, async () => {
            await release.promise;
            return new HttpResponse(null, { status: 503 });
          })
        );
        await act(() => router.navigate({ to: '/projects/1000/P1' }));
        await user.click(await screen.findByRole('button', edit));
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.queryByText(/Previous editor/)).not.toBeInTheDocument();
        release.resolve();
        await waitFor(() =>
          expect(screen.queryByRole('button', edit)).not.toBeInTheDocument()
        );
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      } finally {
        release.resolve();
        cleanup();
      }
    });

    it('drops nickname access and editor history when another viewer resumes the project', async () => {
      const viewer = {
        employeeId: '1000',
        id: 'user-1',
        name: 'PI User',
        roles: [],
        viewerScope: 'first',
      };
      setupHandlers(viewer, [createProject({ projectNickname: 'Startup' })]);
      const scopes: (string | null)[] = [];
      server.use(
        http.get('/api/user/me', () => HttpResponse.json(viewer)),
        http.get('/api/system/features', () =>
          HttpResponse.json({
            nicknamesEnabled: true,
            projectWorkbookEnabled: true,
          })
        ),
        http.get('/api/project/nicknames/editable', ({ request }) => {
          const scope = request.headers.get('X-Walter-Viewer');
          scopes.push(scope);
          return HttpResponse.json(scope === 'first' ? ['P1'] : []);
        }),
        http.get('/api/project/nicknames/P1/edit-info', ({ request }) =>
          request.headers.get('X-Walter-Viewer') === 'first'
            ? HttpResponse.json({
                updatedAt: '2026-01-03',
                updatedBy: 'First editor',
              })
            : new HttpResponse(null, { status: 403 })
        )
      );
      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });
      const edit = { name: 'Edit Display Name for Test Project' };
      try {
        await userEvent.click(await screen.findByRole('button', edit));
        await screen.findByText(/First editor/);
        viewer.viewerScope = 'second';
        await act(async () => {
          window.dispatchEvent(new Event('focus'));
        });
        await waitFor(() => expect(scopes).toEqual(['first', 'second']));
        await waitFor(() => expect(workbookButton()).toBeEnabled());
        expect(screen.queryByText(/First editor/)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', edit)).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('titles the page with the project nickname and keeps the official name', async () => {
      setupHandlers({ employeeId: '1000', name: 'PI User' }, [
        createProject({
          projectNickname: 'Smith startup',
          projectType: 'Internal',
        }),
      ]);
      serveNicknames(true);
      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });
      try {
        const heading = await screen.findByRole('heading', {
          level: 1,
          name: /Smith startup/,
        });
        expect(heading).toHaveTextContent('Test Project');
        // Title plus sidebar entry.
        expect(screen.getAllByText('Smith startup').length).toBeGreaterThan(1);
        expect(
          await screen.findByRole('button', {
            name: 'Edit Display Name for Test Project',
          })
        ).toBeInTheDocument();
        expect(
          await screen.findByRole('button', {
            name: 'Edit nickname for Task 1',
          })
        ).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('shows the nickname without pencils to a viewer who is not PI or PM', async () => {
      setupHandlers({ employeeId: '1000', name: 'PI User' }, [
        createProject({
          projectNickname: 'Smith startup',
          projectType: 'Internal',
        }),
      ]);
      serveNicknames(true, []);
      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });
      try {
        await screen.findByRole('heading', { level: 1, name: /Smith startup/ });
        await screen.findByText('T001');
        expect(
          screen.queryByRole('button', { name: /Edit (Display Name|nickname)/ })
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('shows no nicknames or pencils when the flag is off', async () => {
      setupHandlers({ employeeId: '1000', name: 'PI User' }, [createProject()]);
      serveNicknames(false);
      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });
      try {
        await screen.findByRole('heading', { level: 1, name: 'Test Project' });
        expect(screen.queryByText('Smith startup')).not.toBeInTheDocument();
        expect(
          screen.queryByRole('button', { name: /Edit (Display Name|nickname)/ })
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });
  });

  it.each([true, false])(
    'omits the projections action with flag %s',
    async (enabled) => {
      setupHandlers({ employeeId: '1000', name: 'PI User' }, [createProject()]);
      server.use(
        http.get('/api/system/features', () =>
          HttpResponse.json({ projectionsEnabled: enabled })
        )
      );
      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });
      try {
        await screen.findByRole('heading', { level: 1, name: 'Test Project' });
        const main = screen
          .getByRole('heading', { level: 1, name: 'Test Project' })
          .closest('main')!;
        expect(
          within(main).queryByRole('link', { name: 'Projections' })
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    }
  );

  it('shows project identity, Finjector action, status, and source in the top section', async () => {
    const projects = [createProject({ pmEmployeeId: '2000' })];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const heading = await screen.findByRole('heading', {
        level: 1,
        name: 'Test Project',
      });
      expect(heading).toBeInTheDocument();

      const topSection = heading.closest('section') as HTMLElement;
      const projectNumber = within(topSection).getByText('P1');
      expect(projectNumber.closest('a')).toBeNull();

      const finjectorLink = within(topSection).getByRole('link', {
        name: /Open in Finjector/,
      });
      expect(finjectorLink).toHaveAttribute(
        'href',
        'https://finjector.ucdavis.edu/details/P1-T001-ORG001-522201/'
      );
      expect(finjectorLink).toHaveAttribute('target', '_blank');
      expect(
        within(topSection).getByRole('button', { name: 'Copy chartstring' })
      ).toBeInTheDocument();
      const status = within(topSection).getByText('Active');
      expect(status).toBeInTheDocument();
      expect(status.querySelector('span')).toHaveClass('bg-success');
      expect(
        within(topSection).getByText('Sponsored Project')
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Task Details' })
      ).not.toBeInTheDocument();
      expect(
        within(topSection).getByText(
          'Source: Faculty & Department Portfolio Report (PPM)'
        )
      ).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('labels the badge with the PPM project type', async () => {
    const projects = [
      createProject({ pmEmployeeId: '2000', projectType: 'Capital' }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const heading = await screen.findByRole('heading', {
        level: 1,
        name: 'Test Project',
      });
      const topSection = heading.closest('section') as HTMLElement;
      expect(
        within(topSection).getByText('Capital Project')
      ).toBeInTheDocument();
      expect(
        within(topSection).queryByText('Sponsored Project')
      ).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('uses a neutral status dot for unknown project statuses', async () => {
    const projects = [
      createProject({ pmEmployeeId: '2000', projectStatusCode: 'ON_HOLD' }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const status = await screen.findByText('On Hold');

      expect(status.querySelector('span')).toHaveClass('bg-base-content/30');
    } finally {
      cleanup();
    }
  });

  it('shows Award Information for all users', async () => {
    const projects = [createProject({ pmEmployeeId: '2000' })];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      expect(await screen.findByText('Award Information')).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('shows a soft sponsored-color alert when the award ended in the past', async () => {
    const projects = [
      createProject({ awardEndDate: '2000-01-15', pmEmployeeId: '2000' }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const message = await screen.findByText('Award ended on 01/15/2000');
      const alert = message.closest('a');

      expect(alert).toHaveClass('alert-soft', 'alert-secondary');
    } finally {
      cleanup();
    }
  });

  it('shows a soft internal-color alert when an internal project ended in the past', async () => {
    const projects = [
      createProject({
        awardEndDate: '2000-01-15',
        pmEmployeeId: '2000',
        projectType: 'Internal',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const message = await screen.findByText('Award ended on 01/15/2000');
      const alert = message.closest('a');

      expect(alert).toHaveClass('alert-soft', 'alert-info');
    } finally {
      cleanup();
    }
  });

  it('shows the internal totals warning as a soft info alert', async () => {
    const projects = [
      createProject({
        awardEndDate: null,
        awardStartDate: null,
        pmEmployeeId: '2000',
        projectType: 'Internal',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const message = await screen.findByText(
        /totals for internal projects do not reflect transactions/i
      );
      const alert = message.closest('[role="alert"]');

      expect(alert).toHaveClass('alert-soft', 'alert-info');
    } finally {
      cleanup();
    }
  });

  it('shows the ended-award alert above other project alerts', async () => {
    const projects = [
      createProject({
        awardEndDate: '2000-01-15',
        balance: -500,
        pmEmployeeId: '2000',
        ppmBudBal: -500,
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const awardEndedMessage = await screen.findByText(
        'Award ended on 01/15/2000'
      );
      const negativeBalanceMessage = await screen.findByText(
        /has a negative balance/i
      );

      expect(
        awardEndedMessage.compareDocumentPosition(negativeBalanceMessage) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    } finally {
      cleanup();
    }
  });

  it('does not show an ended-award alert for invalid award end dates', async () => {
    const projects = [
      createProject({ awardEndDate: '2000-02-31', pmEmployeeId: '2000' }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      await screen.findByText('Project Manager');
      expect(screen.queryByText(/Award ended on/)).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('hides Award Information but shows project dates for internal projects', async () => {
    const projects = [
      createProject({
        awardEndDate: null,
        awardNumber: null,
        awardStartDate: null,
        projectType: 'Internal',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      await screen.findByText('Project Manager');
      expect(screen.queryByText('Award Information')).not.toBeInTheDocument();
      expect(screen.getByText('Project Start')).toBeInTheDocument();
      expect(screen.getByText('Project End')).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('shows an authorization error inside the projects layout for forbidden portfolios', async () => {
    server.use(
      http.get('/api/user/me', () =>
        HttpResponse.json({
          email: 'pi.user@example.com',
          employeeId: '1000',
          id: 'user-1',
          kerberos: 'piuser',
          name: 'PI User',
          roles: [],
        })
      ),
      http.get('/api/project/managed/by-iam/:iamId', () =>
        HttpResponse.json({ pis: [], projectManager: null })
      ),
      http.get('/api/project/by-iam/:iamId', ({ params }) => {
        if (params.iamId === '10212674') {
          return HttpResponse.json(
            { message: 'You are not allowed to view this portfolio.' },
            { status: 403 }
          );
        }

        return HttpResponse.json([]);
      }),
      http.get('/api/project/personnel', () => HttpResponse.json([])),
      http.get('/api/project/projection/:projectNumber', () =>
        HttpResponse.json(emptyProjection)
      ),
      http.get('/api/project/gl-ppm-reconciliation', () =>
        HttpResponse.json([])
      )
    );

    const { cleanup } = renderRoute({
      initialPath: '/projects/10212674',
    });

    try {
      expect(
        await screen.findByRole('heading', {
          name: 'You do not have access to this portfolio',
        })
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Walter can only show project portfolios you are allowed to open.'
        )
      ).toBeInTheDocument();
      expect(
        screen.getByText('You are not allowed to view this portfolio.')
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Projects' })
      ).toBeInTheDocument();
      expect(
        screen.queryByText('We could not reach the server')
      ).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  const burndownProjection: ProjectProjectionResult = {
    categories: [
      {
        budget: 500,
        committed: 0,
        expenditureCategory: '01 - Salaries and Wages',
        isPersonnel: 1,
        remainingNow: 400,
        spentToDate: 100,
      },
      {
        budget: 100,
        committed: 10,
        expenditureCategory: '04 - Supplies',
        isPersonnel: 0,
        remainingNow: 70,
        spentToDate: 20,
      },
      {
        budget: 60,
        committed: 0,
        expenditureCategory: '07 - Fellowships',
        isPersonnel: 0,
        remainingNow: 45,
        spentToDate: 15,
      },
    ],
    periods: [
      {
        actualAmount: 50,
        displayPeriod: 'May-26',
        expenditureCategory: '01 - Salaries and Wages',
        isPersonnel: 1,
        kind: 'actual',
        month: '2026-05',
        projectedAmount: 0,
        remaining: 400,
      },
      {
        actualAmount: 0,
        displayPeriod: 'Jun-26',
        expenditureCategory: '01 - Salaries and Wages',
        isPersonnel: 1,
        kind: 'blended',
        month: '2026-06',
        projectedAmount: 50,
        remaining: 350,
      },
      {
        actualAmount: 0,
        displayPeriod: 'Jul-26',
        expenditureCategory: '01 - Salaries and Wages',
        isPersonnel: 1,
        kind: 'projected',
        month: '2026-07',
        projectedAmount: 50,
        remaining: 300,
      },
      {
        actualAmount: 10,
        displayPeriod: 'May-26',
        expenditureCategory: '04 - Supplies',
        isPersonnel: 0,
        kind: 'actual',
        month: '2026-05',
        projectedAmount: 0,
        remaining: 80,
      },
      {
        actualAmount: 5,
        displayPeriod: 'May-26',
        expenditureCategory: '07 - Fellowships',
        isPersonnel: 0,
        kind: 'actual',
        month: '2026-05',
        projectedAmount: 0,
        remaining: 45,
      },
      {
        actualAmount: 0,
        displayPeriod: 'Jun-26',
        expenditureCategory: '04 - Supplies',
        isPersonnel: 0,
        kind: 'blended',
        month: '2026-06',
        projectedAmount: 5,
        remaining: 75,
      },
      {
        actualAmount: 0,
        displayPeriod: 'Jun-26',
        expenditureCategory: '07 - Fellowships',
        isPersonnel: 0,
        kind: 'blended',
        month: '2026-06',
        projectedAmount: 5,
        remaining: 40,
      },
      {
        actualAmount: 0,
        displayPeriod: 'Jul-26',
        expenditureCategory: '04 - Supplies',
        isPersonnel: 0,
        kind: 'projected',
        month: '2026-07',
        projectedAmount: 10,
        remaining: 65,
      },
      {
        actualAmount: 0,
        displayPeriod: 'Jul-26',
        expenditureCategory: '07 - Fellowships',
        isPersonnel: 0,
        kind: 'projected',
        month: '2026-07',
        projectedAmount: 5,
        remaining: 35,
      },
    ],
  };

  it('shows project action links when their features are enabled', async () => {
    const projects = [createProject({ pmEmployeeId: '2000' })];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const burndownLink = await screen.findByRole('link', {
        name: 'Project Burndown',
      });
      const projectCostsLink = screen.getByRole('link', {
        name: 'Project Costs',
      });
      const detailsSection = screen
        .getByText('Project Start')
        .closest('section') as HTMLElement;

      expect(
        within(detailsSection).getByRole('link', {
          name: 'Project Burndown',
        })
      ).toBe(burndownLink);
      expect(
        within(detailsSection).getByRole('link', {
          name: 'Project Costs',
        })
      ).toBe(projectCostsLink);
      expect(
        screen.queryByRole('link', { name: 'Expenditure Progress' })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Graph View' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Export' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Expand table' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Table View' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Expand graph' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('project-expenditure-progress-categories')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('project-burndown-chart')
      ).not.toBeInTheDocument();
      expect(burndownLink).toHaveAttribute('href', '/projectburndown/1000/P1');
      expect(projectCostsLink).toHaveAttribute('href', '/projectcosts/1000/P1');
    } finally {
      cleanup();
    }
  });

  it('links expense values to their project-cost category filter', async () => {
    const user = userEvent.setup();
    const projects = [
      createProject({ expenditureCategoryName: '07 - Travel' }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);
    server.use(
      http.get('/api/project/costs/:projectNumber', () => HttpResponse.json([]))
    );

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const categoryExpenseLink = await screen.findByRole('link', {
        name: /View project costs for 07 - Travel$/,
      });
      const totalExpensesLink = screen.getByRole('link', {
        name: /View all project costs$/,
      });

      expect(categoryExpenseLink).toHaveAttribute(
        'href',
        '/projectcosts/1000/P1?category=07+-+Travel'
      );
      expect(totalExpensesLink).toHaveAttribute(
        'href',
        '/projectcosts/1000/P1'
      );

      await user.click(categoryExpenseLink);

      const projectCostsTable = await screen.findByTestId(
        'project-costs-table'
      );
      expect(
        within(projectCostsTable).getByRole('button', {
          name: '07 - Travel',
        })
      ).toHaveAttribute('aria-pressed', 'true');
    } finally {
      cleanup();
    }
  });

  it('links every expenditure category, not just the original five', async () => {
    const user = userEvent.setup();
    const projects = [
      createProject({
        expenditureCategoryName: '04 - Equipment and Facilities',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);
    server.use(
      http.get('/api/project/costs/:projectNumber', () =>
        HttpResponse.json([
          {
            accountingPeriod: 'Sep-26',
            burdenedCost: 5000,
            documentEntry: 'Supplier Invoice',
            expenditureCategory: '04 - Equipment and Facilities',
            expenditureItemDate: '2026-09-15T00:00:00',
            expenditureType: '540000 - Equipment',
            transactionNumber: 1,
          },
        ])
      )
    );

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const categoryExpenseLink = await screen.findByRole('link', {
        name: /View project costs for 04 - Equipment and Facilities$/,
      });

      expect(categoryExpenseLink).toHaveAttribute(
        'href',
        '/projectcosts/1000/P1?category=04+-+Equipment+and+Facilities'
      );

      await user.click(categoryExpenseLink);

      const projectCostsTable = await screen.findByTestId(
        'project-costs-table'
      );
      expect(
        within(projectCostsTable).getByRole('button', {
          name: '04 - Equipment and Facilities',
        })
      ).toHaveAttribute('aria-pressed', 'true');
    } finally {
      cleanup();
    }
  });

  it('links task expense values to their project-cost task filter', async () => {
    const user = userEvent.setup();
    const projects = [
      createProject({
        awardEndDate: null,
        awardNumber: null,
        awardStartDate: null,
        projectType: 'Internal',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);
    server.use(
      http.get('/api/project/costs/:projectNumber', () => HttpResponse.json([]))
    );

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const taskExpenseLink = await screen.findByRole('link', {
        name: /View project costs for task T001$/,
      });

      expect(taskExpenseLink).toHaveAccessibleName(
        expect.stringContaining(taskExpenseLink.textContent!.trim())
      );

      expect(taskExpenseLink).toHaveAttribute(
        'href',
        '/projectcosts/1000/P1?task=T001'
      );
      expect(
        screen.getByRole('link', { name: /View all project costs$/ })
      ).toHaveAttribute('href', '/projectcosts/1000/P1');

      await user.click(taskExpenseLink);

      const projectCostsTable = await screen.findByTestId(
        'project-costs-table'
      );
      expect(
        within(projectCostsTable).getByRole('combobox', { name: 'Task' })
      ).toHaveValue('T001');
    } finally {
      cleanup();
    }
  });

  it('opens task details from the project and switches tasks without retaining the previous chart string', async () => {
    const user = userEvent.setup();
    const internal = {
      awardEndDate: null,
      awardNumber: null,
      awardStartDate: null,
      projectType: 'Internal',
    };
    setupHandlers({ employeeId: '1000', name: 'PI User' }, [
      createProject({
        ...internal,
        expenditureCategoryName: '03 - Supplies',
        taskNum: 'T001',
      }),
      createProject({
        ...internal,
        activityCode: 'A2',
        expenditureCategoryName: '07 - Travel',
        fundCode: 'F2',
        programCode: 'P2',
        projectOwningOrgCode: 'ORG2',
        taskName: 'Task 2',
        taskNum: 'T002',
      }),
    ]);

    const { cleanup, router } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      await user.click(
        await screen.findByRole('link', { name: 'Task Details' })
      );

      expect(await screen.findByText('03 - Supplies')).toBeInTheDocument();
      expect(screen.queryByText('07 - Travel')).not.toBeInTheDocument();
      const taskSelector = screen.getByRole('combobox', { name: /^Task:/ });
      await user.click(taskSelector);
      expect(screen.getByRole('listbox', { name: 'Task' })).toBeInTheDocument();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
      expect(taskSelector).toHaveFocus();

      await user.click(taskSelector);
      await user.click(screen.getByRole('option', { name: /T002/ }));
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

      expect(await screen.findByText('07 - Travel')).toBeInTheDocument();
      expect(screen.queryByText('03 - Supplies')).not.toBeInTheDocument();
      expect(router.state.location.search).toMatchObject({
        activity: 'A2',
        dept: 'ORG2',
        fund: 'F2',
        program: 'P2',
        task: 'T002',
      });
      expect(
        screen.getByRole('link', { name: /View project costs for task T002$/ })
      ).toHaveAttribute('href', '/projectcosts/1000/P1?task=T002');

      await user.click(screen.getByRole('link', { name: 'Project Details' }));
      expect(
        await screen.findByRole('link', {
          name: 'Details: View expenditure categories for task T001',
        })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', {
          name: 'Details: View expenditure categories for task T002',
        })
      ).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('drills from a task into its expenditure categories and costs', async () => {
    const user = userEvent.setup();
    const internal = {
      awardEndDate: null,
      awardNumber: null,
      awardStartDate: null,
      projectType: 'Internal',
    };
    const projects = [
      createProject({
        ...internal,
        activityCode: 'A1',
        balance: 25,
        budget: 100,
        commitments: 0,
        expenditureCategoryName: '07 - Travel',
        expenses: 75,
        fundCode: 'F1',
        programCode: 'P01',
        projectOwningOrgCode: 'ORG1',
        taskNum: 'T001',
      }),
      createProject({
        ...internal,
        activityCode: 'A1',
        balance: 0,
        budget: 200,
        commitments: 0,
        expenditureCategoryName: '03 - Supplies',
        expenses: 200,
        fundCode: 'F1',
        programCode: 'P01',
        projectOwningOrgCode: 'ORG1',
        taskNum: 'T001',
      }),
      createProject({
        ...internal,
        activityCode: 'A1',
        expenditureCategoryName: '01 - Salaries',
        fundCode: 'F1',
        programCode: 'P01',
        projectOwningOrgCode: 'ORG1',
        taskNum: 'T002',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);
    server.use(
      http.get('/api/project/costs/:projectNumber', () => HttpResponse.json([]))
    );

    const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

    try {
      await user.click(
        await screen.findByRole('link', {
          name: 'Details: View expenditure categories for task T001',
        })
      );

      await screen.findByRole('heading', {
        name: 'Expenditure Category Breakdown',
      });
      expect(
        screen.getByRole('combobox', {
          name: 'Task: T001 – Task 1 / ORG1 / F1 / P01 / A1',
        })
      ).toBeInTheDocument();
      expect(
        screen.queryByText('T001 / ORG1 / F1 / P01 / A1')
      ).not.toBeInTheDocument();
      expect(screen.queryByText('01 - Salaries')).not.toBeInTheDocument();
      expect(
        await screen.findByRole('link', {
          name: /View project costs for task T001$/,
        })
      ).toHaveAttribute('href', '/projectcosts/1000/P1?task=T001');

      await user.click(
        screen.getByRole('link', {
          name: /View project costs for 07 - Travel$/,
        })
      );

      const projectCostsTable = await screen.findByTestId(
        'project-costs-table'
      );
      expect(
        within(projectCostsTable).getByRole('combobox', { name: 'Task' })
      ).toHaveValue('T001');
    } finally {
      cleanup();
    }
  });

  it('keeps a task with a blank activity separate from the same task with one', async () => {
    const user = userEvent.setup();
    const internal = {
      awardEndDate: null,
      awardNumber: null,
      awardStartDate: null,
      fundCode: 'F1',
      programCode: 'P01',
      projectType: 'Internal',
      taskNum: 'T001',
    };
    setupHandlers({ employeeId: '1000', name: 'PI User' }, [
      createProject({
        ...internal,
        activityCode: null,
        expenditureCategoryName: '03 - Supplies',
      }),
      createProject({
        ...internal,
        activityCode: 'A1',
        expenditureCategoryName: '07 - Travel',
      }),
    ]);

    const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

    try {
      const [blankActivityLink] = await screen.findAllByRole('link', {
        name: 'Details: View expenditure categories for task T001',
      });
      await user.click(blankActivityLink);

      expect(await screen.findByText('03 - Supplies')).toBeInTheDocument();
      expect(screen.queryByText('07 - Travel')).not.toBeInTheDocument();

      await user.click(screen.getByRole('combobox', { name: /^Task:/ }));
      await user.click(screen.getByRole('option', { name: /A1/ }));
      expect(await screen.findByText('07 - Travel')).toBeInTheDocument();
      expect(screen.queryByText('03 - Supplies')).not.toBeInTheDocument();

      await user.click(screen.getByRole('combobox', { name: /^Task:/ }));
      await waitFor(() =>
        expect(screen.getByRole('option', { name: /A1/ })).toHaveFocus()
      );
      await user.keyboard('{Home}{Enter}');
      expect(await screen.findByText('03 - Supplies')).toBeInTheDocument();
      expect(screen.queryByText('07 - Travel')).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('hides the burndown link for expired projects', async () => {
    const projects = [createProject({ awardEndDate: '2000-01-01' })];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Test Project' });
      expect(
        screen.queryByRole('link', { name: /Project Burndown/ })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Project Costs' })
      ).toHaveAttribute('href', '/projectcosts/1000/P1');
    } finally {
      cleanup();
    }
  });

  it('shows the project burndown with rollup tabs on the burndown page', async () => {
    const user = userEvent.setup();
    const projects = [
      createProject({ pmEmployeeId: '2000' }),
      createProject({
        displayName: 'Switchable Projection Project',
        pmEmployeeId: '2000',
        projectName: 'Switchable Projection Project',
        projectNumber: 'P2',
      }),
      createProject({
        displayName: 'Internal Operations Project',
        pmEmployeeId: '2000',
        projectName: 'Internal Operations Project',
        projectNumber: 'P3',
        projectType: 'Internal',
      }),
    ];
    setupHandlers(
      { employeeId: '1000', name: 'PI User' },
      projects,
      burndownProjection
    );

    const { cleanup } = renderRoute({
      initialPath: '/projectburndown/1000/P1',
    });

    try {
      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: 'Test Project',
        })
      ).toBeInTheDocument();
      expect(screen.getByText('Project Burndown')).toBeInTheDocument();
      expect(
        await screen.findByTestId('project-burndown-chart')
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', {
          level: 2,
          name: 'Project Burndown',
        })
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(tooltipDefinitions.projectBurndown)
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          /Indirect Costs \(F&A\) are assessed based on the approved award\./
        )
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Expenditure Progress' })
      ).not.toBeInTheDocument();
      expect(screen.getByText('Starting Balance')).toBeInTheDocument();
      expect(screen.getByText('$660.00')).toBeInTheDocument();
      expect(screen.getByText('Current Balance')).toBeInTheDocument();
      const timelineSelect = screen.getByRole('combobox', {
        name: 'Timeline',
      });
      expect(timelineSelect).toHaveValue('project-end');
      expect(screen.queryByText('Projection')).not.toBeInTheDocument();

      await user.selectOptions(timelineSelect, '12-months');
      expect(timelineSelect).toHaveValue('12-months');
      expect(await screen.findByText('-$315.00')).toBeInTheDocument();
      expect(
        screen.queryByTestId('project-expenditure-progress')
      ).not.toBeInTheDocument();
      for (const label of screen.getAllByText(
        'Switchable Projection Project'
      )) {
        expect(label.closest('a')).toHaveAttribute(
          'href',
          '/projectburndown/1000/P2'
        );
      }
      for (const label of screen.getAllByText('Internal Operations Project')) {
        expect(label.closest('a')).toHaveAttribute('href', '/projects/1000/P3');
      }

      // Single-select: All Expenses is first and selected by default.
      const allExpensesTab = screen.getByRole('tab', {
        name: 'All Expenses',
      });
      expect(allExpensesTab).toHaveAttribute('aria-selected', 'true');

      const personnelTab = screen.getByRole('tab', {
        name: 'Personnel',
      });
      expect(personnelTab).toHaveAttribute('aria-selected', 'false');

      const nonPersonnelTab = screen.getByRole('tab', {
        name: 'Non-Personnel',
      });
      expect(nonPersonnelTab).toHaveAttribute('aria-selected', 'false');

      await user.click(nonPersonnelTab);
      expect(nonPersonnelTab).toHaveAttribute('aria-selected', 'true');
      expect(allExpensesTab).toHaveAttribute('aria-selected', 'false');
      expect(
        screen.getByRole('heading', { name: 'Non-Personnel' })
      ).toBeInTheDocument();

      const suppliesTab = screen.getByRole('tab', {
        name: '04 - Supplies',
      });
      const fellowshipsTab = screen.getByRole('tab', {
        name: '07 - Fellowships',
      });
      expect(suppliesTab).toHaveAttribute('aria-selected', 'false');
      expect(fellowshipsTab).toHaveAttribute('aria-selected', 'false');

      await user.click(suppliesTab);
      expect(suppliesTab).toHaveAttribute('aria-selected', 'true');
      expect(fellowshipsTab).toHaveAttribute('aria-selected', 'false');
      expect(
        screen.getByRole('heading', { name: 'Non-Personnel: Supplies' })
      ).toBeInTheDocument();

      await user.click(nonPersonnelTab);
      expect(suppliesTab).toHaveAttribute('aria-selected', 'false');
      expect(
        screen.getByRole('heading', { name: 'Non-Personnel' })
      ).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('shows project costs but hides burndown for internal projects', async () => {
    const projects = [
      createProject({
        awardEndDate: null,
        awardNumber: null,
        awardStartDate: null,
        pmEmployeeId: '2000',
        projectType: 'Internal',
      }),
    ];
    setupHandlers(
      { employeeId: '1000', name: 'PI User' },
      projects,
      burndownProjection
    );

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      await screen.findByText('Project Manager');
      expect(
        screen.queryByRole('link', { name: 'Expenditure Progress' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', {
          name: 'Project Burndown',
        })
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: 'Project Costs' })
      ).toHaveAttribute('href', '/projectcosts/1000/P1');
      expect(screen.queryByText('Project Burndown')).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('hides visualization actions when the feature flags are off', async () => {
    const projects = [
      createProject({
        expenditureCategoryName: '07 - Travel',
        pmEmployeeId: '2000',
      }),
    ];
    setupHandlers(
      { employeeId: '1000', name: 'PI User' },
      projects,
      burndownProjection
    );
    server.use(
      http.get('/api/system/features', () =>
        HttpResponse.json({
          burndownEnabled: false,
          expenditureProgressEnabled: false,
          projectCostsEnabled: false,
        })
      )
    );

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      await screen.findByText('Project Manager');
      expect(
        screen.queryByRole('link', { name: 'Expenditure Progress' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', {
          name: 'Project Burndown',
        })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Project Costs' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', {
          name: /View project costs for 07 - Travel$/,
        })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: /View all project costs$/ })
      ).not.toBeInTheDocument();
      expect(screen.queryByText('Project Burndown')).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('shows a tooltip for the Task Breakdown section heading', async () => {
    const user = userEvent.setup();
    const projects = [
      createProject({ pmEmployeeId: '2000', projectType: 'Internal' }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const label = await screen.findByText('Task Breakdown');
      await user.hover(label.parentElement as HTMLElement);

      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        tooltipDefinitions.taskBreakdown
      );
    } finally {
      cleanup();
    }
  });

  it.each(['Capital', 'Fabrication'])(
    'shows both breakdowns with per-task Finjector links for %s projects',
    async (projectType) => {
      const projects = [
        createProject({
          expenditureCategoryName: '01 - Salaries and Wages',
          fundCode: '13U00',
          pmEmployeeId: '2000',
          projectType,
        }),
        createProject({
          expenditureCategoryName: '03 - Supplies / Services / Other Expenses',
          fundCode: '20700',
          pmEmployeeId: '2000',
          projectType,
          taskName: 'Task 2',
          taskNum: 'T002',
        }),
      ];
      setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        const categoryHeading = await screen.findByRole('heading', {
          level: 2,
          name: 'Expenditure Category Breakdown',
        });
        const taskHeading = screen.getByRole('heading', {
          level: 2,
          name: 'Task Breakdown',
        });
        // Expenditure categories come first.
        expect(
          categoryHeading.compareDocumentPosition(taskHeading) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();

        expect(screen.getByText('13U00')).toBeInTheDocument();
        expect(screen.getByText('20700')).toBeInTheDocument();

        const finjectorLinks = screen.getAllByRole('link', {
          name: 'Open in Finjector',
        });
        expect(finjectorLinks.map((link) => link.getAttribute('href'))).toEqual(
          [
            expect.stringContaining('P1-T001-ORG001'),
            expect.stringContaining('P1-T002-ORG001'),
          ]
        );

        const topSection = screen
          .getByRole('heading', { level: 1, name: 'Test Project' })
          .closest('section') as HTMLElement;
        expect(
          within(topSection).queryByRole('link', { name: /Open in Finjector/ })
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole('link', { name: 'Task Details' })
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    }
  );

  it.each(['Sponsored Capital', 'Sponsored Fabrication'])(
    'keeps the sponsored layout for %s projects',
    async (projectType) => {
      const projects = [createProject({ pmEmployeeId: '2000', projectType })];
      setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        const heading = await screen.findByRole('heading', {
          level: 1,
          name: 'Test Project',
        });
        expect(
          within(heading.closest('section') as HTMLElement).getByRole('link', {
            name: /Open in Finjector/,
          })
        ).toBeInTheDocument();
        expect(screen.queryByText('Task Breakdown')).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    }
  );

  it('shows expenditure categories instead of task breakdown for sponsored projects', async () => {
    const user = userEvent.setup();
    const projects = [
      createProject({
        balance: 1200,
        budget: 3000,
        commitments: 300,
        expenditureCategoryName: '01 - Salaries and Wages',
        expenses: 1500,
        pmEmployeeId: '2000',
      }),
      createProject({
        balance: 2800,
        budget: 7000,
        commitments: 700,
        expenditureCategoryName: '03 - Supplies / Services / Other Expenses',
        expenses: 3500,
        pmEmployeeId: '2000',
        taskName: 'Task 2',
        taskNum: 'T002',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      expect(
        await screen.findByRole('heading', {
          name: 'Expenditure Category Breakdown',
        })
      ).toBeInTheDocument();
      expect(screen.queryByText('Task Breakdown')).not.toBeInTheDocument();
      expect(
        screen.getByText(
          'Expenses, commitments, and available balance by expenditure category.'
        )
      ).toBeInTheDocument();
      expect(
        screen.queryByPlaceholderText('Search all columns...')
      ).not.toBeInTheDocument();
      expect(screen.getByText('01 - Salaries and Wages')).toBeInTheDocument();
      expect(
        screen.getByText('03 - Supplies / Services / Other Expenses')
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Expand table' })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Details' })
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Graph View' }));

      expect(
        screen.getByTestId('project-expenditure-progress-categories')
      ).toBeInTheDocument();
      expect(screen.getByText('Salaries and Wages')).toBeInTheDocument();
      expect(
        screen.getByText('Supplies / Services / Other Expenses')
      ).toBeInTheDocument();
      expect(
        screen.queryByText('01 - Salaries and Wages')
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Table View' })
      ).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('places Award Information below Personnel', async () => {
    const projects = [createProject({ pmEmployeeId: '2000' })];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P1',
    });

    try {
      const breakdownHeading = await screen.findByRole('heading', {
        name: 'Expenditure Category Breakdown',
      });
      const awardHeading = screen.getByRole('heading', {
        name: 'Award Information',
      });
      const personnelHeading = screen.getByRole('heading', {
        name: 'Personnel',
      });

      expect(
        breakdownHeading.compareDocumentPosition(awardHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        personnelHeading.compareDocumentPosition(awardHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    } finally {
      cleanup();
    }
  });

  it('filters sidebar projects without hiding All Projects', async () => {
    const user = userEvent.setup();
    const projects = [
      createProject({
        displayName: 'Alpha Orchard Grant',
        projectName: 'Alpha Orchard Grant',
        projectNumber: 'P-001',
      }),
      createProject({
        displayName: 'Beta Soil Study',
        projectName: 'Beta Soil Study',
        projectNumber: 'P-002',
      }),
      createProject({
        displayName: 'Gamma Water Trial',
        projectName: 'Gamma Water Trial',
        projectNumber: 'P-003',
      }),
    ];
    setupHandlers({ employeeId: '1000', name: 'PI User' }, projects);

    const { cleanup } = renderRoute({
      initialPath: '/projects/1000/P-001',
    });

    try {
      await screen.findByText('Award Information');

      expect(screen.getAllByText('All Projects')).toHaveLength(2);
      expect(screen.getAllByText('Gamma Water Trial')).toHaveLength(2);

      await user.type(screen.getAllByLabelText('Search projects')[0], 'beta');

      expect(screen.getAllByText('All Projects')).toHaveLength(2);
      expect(screen.getAllByText('Beta Soil Study')).toHaveLength(2);
      expect(screen.queryByText('Gamma Water Trial')).not.toBeInTheDocument();

      await user.click(screen.getAllByLabelText('Clear project search')[0]);

      expect(screen.getAllByText('Gamma Water Trial')).toHaveLength(2);
    } finally {
      cleanup();
    }
  });

  describe('GL/PPM reconciliation alert gating', () => {
    const discrepantReconciliation = [
      {
        activityCode: null,
        activityDescription: null,
        financialDepartment: 'DEPT',
        fundCode: null,
        fundDescription: null,
        glActualAmount: -100,
        ppmBudBal: 0,
        ppmFundCode: 'PPMFUND',
        ppmFundDescription: null,
        programCode: null,
        programDescription: null,
        project: 'P1',
        projectDescription: null,
        remainingBalance: -100,
      },
    ];

    const setupDetailHandlers = ({
      projects,
      reconciliation = discrepantReconciliation,
      user,
    }: {
      projects: ProjectRecord[];
      reconciliation?: typeof discrepantReconciliation;
      user: { employeeId: string; name: string; roles: string[] };
    }) => {
      server.use(
        http.get('/api/user/me', () =>
          HttpResponse.json({
            email: `${user.name.toLowerCase()}@example.com`,
            employeeId: user.employeeId,
            id: 'user-1',
            kerberos: user.name.toLowerCase(),
            name: user.name,
            roles: user.roles,
          })
        ),
        http.get('/api/project/managed/by-iam/:iamId', () =>
          HttpResponse.json({ pis: [], projectManager: null })
        ),
        http.get('/api/project/by-iam/:iamId', () =>
          HttpResponse.json(projects)
        ),
        http.get('/api/project/personnel', () => HttpResponse.json([])),
        http.get('/api/project/projection/:projectNumber', () =>
          HttpResponse.json(emptyProjection)
        ),
        http.get('/api/project/gl-ppm-reconciliation', () =>
          HttpResponse.json(reconciliation)
        )
      );
    };

    it('shows balanced reconciliation alert for authorized project managers on internal project details', async () => {
      const projectNumber = 'P-Internal';
      const projects = [
        createProject({
          pmEmployeeId: '1000',
          projectNumber,
          projectType: 'Internal',
        }),
      ];
      setupDetailHandlers({
        projects,
        reconciliation: [],
        user: {
          employeeId: '1000',
          name: 'PM User',
          roles: [],
        },
      });

      const { cleanup } = renderRoute({
        initialPath: `/projects/1000/${projectNumber}`,
      });

      try {
        expect(
          await screen.findByText('Project Manager', {}, { timeout: 3000 })
        ).toBeInTheDocument();

        const message = await screen.findByText(
          'GL/PPM is Balanced. Click here to view.',
          {},
          { timeout: 3000 }
        );
        const alert = message.closest('a');

        expect(alert).toHaveClass('alert-soft', 'alert-success');
        expect(
          screen.getByRole('link', {
            name: 'GL/PPM is Balanced. Click here to view.',
          })
        ).toBe(alert);
        expect(alert?.parentElement).toHaveAttribute('role', 'alert');
        expect(
          screen.queryByRole('link', { name: /Reconciliation/ })
        ).not.toBeInTheDocument();
        expect(message.closest('a')).toHaveAttribute(
          'href',
          `/reports/reconciliation/${projectNumber}`
        );
      } finally {
        cleanup();
      }
    });

    it('hides balanced reconciliation alert on sponsored project details', async () => {
      const projects = [
        createProject({
          pmEmployeeId: '1000',
          projectType: 'Sponsored',
        }),
      ];
      setupDetailHandlers({
        projects,
        reconciliation: [],
        user: {
          employeeId: '1000',
          name: 'PM User',
          roles: [],
        },
      });

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        await screen.findByText('Project Manager');
        expect(
          screen.queryByText('GL/PPM is Balanced. Click here to view.')
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('hides discrepancy reconciliation alert on sponsored project details', async () => {
      const projects = [
        createProject({
          pmEmployeeId: '1000',
          projectType: 'Sponsored',
        }),
      ];
      setupDetailHandlers({
        projects,
        reconciliation: discrepantReconciliation,
        user: {
          employeeId: '1000',
          name: 'PM User',
          roles: [],
        },
      });

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        await screen.findByText('Project Manager');
        expect(
          screen.queryByText(/has a gl\/ppm reconciliation discrepancy/i)
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('hides reconciliation alert for project managers on Sponsored Capital project details', async () => {
      const projects = [
        createProject({
          pmEmployeeId: '1000',
          projectType: 'Sponsored Capital',
        }),
      ];
      setupDetailHandlers({
        projects,
        reconciliation: discrepantReconciliation,
        user: { employeeId: '1000', name: 'PM User', roles: [] },
      });

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        await screen.findByText('Project Manager');
        // Wait out the fetch so a late alert would be caught.
        await expect(
          screen.findByText(/gl\/ppm/i, {}, { timeout: 500 })
        ).rejects.toThrow();
      } finally {
        cleanup();
      }
    });

    it.each(['Capital', 'Fabrication'])(
      'shows balanced reconciliation alert for authorized project managers on %s project details',
      async (projectType) => {
        const projects = [createProject({ pmEmployeeId: '1000', projectType })];
        setupDetailHandlers({
          projects,
          reconciliation: [],
          user: { employeeId: '1000', name: 'PM User', roles: [] },
        });

        const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

        try {
          const message = await screen.findByText(
            'GL/PPM is Balanced. Click here to view.',
            {},
            { timeout: 3000 }
          );
          expect(message.closest('a')).toHaveClass('alert-success');
          expect(message.closest('a')).toHaveAttribute(
            'href',
            '/reports/reconciliation/P1'
          );
        } finally {
          cleanup();
        }
      }
    );

    it('shows discrepancy reconciliation alert for authorized project managers on capital project details', async () => {
      const projects = [
        createProject({ pmEmployeeId: '1000', projectType: 'Capital' }),
      ];
      setupDetailHandlers({
        projects,
        reconciliation: discrepantReconciliation,
        user: { employeeId: '1000', name: 'PM User', roles: [] },
      });

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        const message = await screen.findByText(
          /has a gl\/ppm reconciliation discrepancy/i,
          {},
          { timeout: 3000 }
        );
        expect(message.closest('a')).toHaveClass('alert-soft', 'alert-warning');
        expect(message.closest('a')).toHaveAttribute(
          'href',
          '/reports/reconciliation/P1'
        );
      } finally {
        cleanup();
      }
    });

    it('waits for reconciliation data before showing an alert', async () => {
      setupDetailHandlers({
        projects: [
          createProject({ pmEmployeeId: '1000', projectType: 'Internal' }),
        ],
        user: { employeeId: '1000', name: 'PM User', roles: [] },
      });
      let finishRequest!: () => void;
      const responseReady = new Promise<void>((resolve) => {
        finishRequest = resolve;
      });
      server.use(
        http.get('/api/project/gl-ppm-reconciliation', async () => {
          await responseReady;
          return HttpResponse.json(discrepantReconciliation);
        })
      );

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        await screen.findByRole('heading', { level: 1, name: 'Test Project' });
        expect(screen.queryByText(/gl\/ppm/i)).not.toBeInTheDocument();

        finishRequest();
        const message = await screen.findByText(
          /has a gl\/ppm reconciliation discrepancy/i
        );
        expect(message.closest('a')).toHaveClass('alert-warning');
      } finally {
        finishRequest();
        cleanup();
      }
    });

    it('hides reconciliation alerts when reconciliation fails', async () => {
      setupDetailHandlers({
        projects: [
          createProject({ pmEmployeeId: '1000', projectType: 'Internal' }),
        ],
        user: { employeeId: '1000', name: 'PM User', roles: [] },
      });
      server.use(
        http.get('/api/project/gl-ppm-reconciliation', () =>
          HttpResponse.json(
            { message: 'Reconciliation unavailable' },
            { status: 500 }
          )
        )
      );

      const { cleanup, queryClient } = renderRoute({
        initialPath: '/projects/1000/P1',
      });

      try {
        await waitFor(() =>
          expect(
            queryClient.getQueryCache().find({
              exact: false,
              queryKey: ['gl-ppm-reconciliation', 'P1'],
            })?.state.status
          ).toBe('error')
        );
        expect(screen.queryByText(/gl\/ppm/i)).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('hides reconciliation alert for PI viewing own capital project', async () => {
      const projects = [
        createProject({ pmEmployeeId: '2000', projectType: 'Capital' }),
      ];
      setupDetailHandlers({
        projects,
        user: { employeeId: '1000', name: 'PI User', roles: [] },
      });
      let reconciliationRequested = false;
      server.use(
        http.get('/api/project/gl-ppm-reconciliation', () => {
          reconciliationRequested = true;
          return HttpResponse.json(discrepantReconciliation);
        })
      );

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        await screen.findByText('Task Breakdown');
        expect(reconciliationRequested).toBe(false);
        expect(screen.queryByText(/gl\/ppm/i)).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('hides reconciliation alert for PI viewing own internal project', async () => {
      const projects = [
        createProject({ pmEmployeeId: '2000', projectType: 'Internal' }),
      ];
      setupDetailHandlers({
        projects,
        user: { employeeId: '1000', name: 'PI User', roles: [] },
      });

      const { cleanup } = renderRoute({ initialPath: '/projects/1000/P1' });

      try {
        await screen.findByText('Project Manager');
        expect(
          screen.queryByText(/has a gl\/ppm reconciliation discrepancy/i)
        ).not.toBeInTheDocument();
        expect(
          screen.queryByText(/gl ppm is balanced/i)
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });
  });
});
