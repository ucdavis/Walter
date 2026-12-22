import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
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
  projectionSourceCatalogQueryOptions,
  recentProjectionsQueryOptions,
  type Projection,
} from '@/queries/projections.ts';
import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';

function handlePlan(plan: Projection, listed = true) {
  server.use(
    http.get('/api/projections/lookups', () =>
      HttpResponse.json(createAppointmentLookupsExample())
    ),
    http.get('/api/user/me', () => HttpResponse.json(projectionViewer)),
    http.get('/api/projections/by-iam/:iamId', () =>
      HttpResponse.json(listed ? [plan] : [])
    ),
    http.get('/api/projections/:id', () => HttpResponse.json(plan))
  );
}

const salaryInput = () =>
  screen.getByRole('textbox', { name: 'Full-time annual salary' });

describe('saved projection route', () => {
  it('keeps cached lists, recent plans, previews and sources private to their viewer', async () => {
    const plan = createSalaryExample();
    const client = new QueryClient();
    const read = (viewer: typeof projectionViewer) => [
      client.ensureQueryData(projectionListQueryOptions('IAM-PREVIEW', viewer)),
      client.ensureQueryData(recentProjectionsQueryOptions(viewer)),
      client.ensureQueryData(
        projectionQueryOptions(plan.id, viewer, projectionViewer.iamId)
      ),
      client.ensureQueryData(
        projectionSourceCatalogQueryOptions('IAM-PREVIEW', viewer)
      ),
    ];
    handlePlan(plan);
    server.use(
      http.get('/api/projections/recent', () => HttpResponse.json([plan])),
      http.get('/api/projections/by-iam/:iamId/sources', () =>
        HttpResponse.json([{ projectNumber: 'P1' }])
      )
    );
    try {
      await Promise.all(read(projectionViewer));
      server.use(
        http.get(
          '/api/projections/*',
          ({ request }) =>
            new HttpResponse(null, {
              status:
                request.headers.get('X-Walter-Viewer') === 'restricted'
                  ? 403
                  : 409,
            })
        )
      );
      const restricted = { ...projectionViewer, viewerScope: 'restricted' };
      await Promise.all(
        read(restricted).map((result) =>
          expect(result).rejects.toMatchObject({ status: 403 })
        )
      );
      const [list, recent, preview, sources] = await Promise.all(
        read(projectionViewer)
      );
      expect(list).toMatchObject([{ id: plan.id }]);
      expect(recent).toMatchObject([{ id: plan.id }]);
      expect(preview).toMatchObject({ id: plan.id });
      expect(sources).toMatchObject([{ projectNumber: 'P1' }]);
    } finally {
      client.clear();
    }
  });

  it('withdraws the salary editor and rechecks portfolio membership when the feature poll discovers a new viewer', async () => {
    const plan = createSalaryExample();
    handlePlan(plan);
    const route = renderRoute({
      initialPath: `/projections/IAM-PREVIEW/${plan.id}?section=staffing&appointment=101`,
    });
    const pending = Promise.withResolvers<void>();
    const scopes: (string | null)[] = [];
    try {
      await screen.findByRole('textbox', { name: 'Full-time annual salary' });
      const next = { ...projectionViewer, viewerScope: 'restricted' };
      server.use(
        http.get('/api/user/me', () => HttpResponse.json(next)),
        http.get('/api/system/features', ({ request }) =>
          request.headers.get('X-Walter-Viewer') === next.viewerScope
            ? HttpResponse.json({ projectionsEnabled: true })
            : new HttpResponse(null, { status: 409 })
        ),
        http.get('/api/projections/by-iam/:iamId', async ({ request }) => {
          scopes.push(request.headers.get('X-Walter-Viewer'));
          await pending.promise;
          return HttpResponse.json([]);
        }),
        http.get('/api/projections/:id', ({ request }) => {
          scopes.push(request.headers.get('X-Walter-Viewer'));
          return HttpResponse.json(plan);
        })
      );
      await act(async () => {
        await route.queryClient.invalidateQueries({
          queryKey: ['system', 'features'],
        });
      });
      await waitFor(() => expect(scopes).toEqual(['restricted']));
      expect(
        screen.queryByRole('textbox', { name: 'Full-time annual salary' })
      ).not.toBeInTheDocument();
      pending.resolve();
      await screen.findByText('This plan could not be found');
      expect(scopes).toEqual(['restricted']);
      expect(
        screen.queryByRole('button', { name: /^Save plan/ })
      ).not.toBeInTheDocument();
    } finally {
      pending.resolve();
      route.cleanup();
    }
  });

  it.each(['/projections/IAM-PREVIEW', '/projections/IAM-PREVIEW/1'])(
    'does not load projection data when disabled at %s',
    async (initialPath) => {
      handlePlan(createSalaryExample());
      let projectionReads = 0;
      server.use(
        http.get('/api/system/features', () =>
          HttpResponse.json({ projectionsEnabled: false })
        ),
        http.get('/api/projections/*', () => {
          projectionReads++;
          return HttpResponse.json([]);
        })
      );
      const route = renderRoute({ initialPath });
      try {
        await screen.findByText('Projections are not available.');
        expect(
          screen.getByRole('link', { name: 'Back to projects' })
        ).toHaveAttribute('href', '/projects/IAM-PREVIEW');
        expect(
          screen.queryByRole('button', { name: 'New plan' })
        ).not.toBeInTheDocument();
        expect(projectionReads).toBe(0);
      } finally {
        route.cleanup();
      }
    }
  );

  it('preserves an unapplied edit after disablement, saves it, and blocks reopening the plan', async () => {
    const plan = createSalaryExample();
    handlePlan(plan);
    const requests: Record<string, unknown>[] = [];
    const headers: Headers[] = [];
    server.use(
      http.put('/api/projections/:id', async ({ request }) => {
        headers.push(request.headers);
        const body = (await request.json()) as Record<string, unknown>;
        requests.push(body);
        return HttpResponse.json({
          ...plan,
          ...body,
          updatedAt: '2026-02-01T00:00:00Z',
        });
      })
    );
    const user = userEvent.setup();
    const route = renderRoute({
      initialPath: `/projections/IAM-PREVIEW/${plan.id}?section=staffing&appointment=101`,
    });
    try {
      await screen.findByRole('textbox', { name: 'Full-time annual salary' });
      await user.clear(salaryInput());
      await user.type(salaryInput(), '132000');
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
      expect(salaryInput()).toHaveValue('132000');
      await user.click(screen.getByRole('button', { name: 'Apply' }));
      await user.click(screen.getByRole('button', { name: 'Overview' }));
      expect(
        screen.queryByText('Projections are not available.')
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: `Duplicate plan ${plan.name}` })
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^Save plan/ }));
      await screen.findByRole('button', { name: '✓ Saved' });
      expect(requests).toHaveLength(1);
      expect(headers[0].get('Content-Type')).toBe('application/json');
      expect(headers[0].get('X-Walter-Viewer')).toBe(
        projectionViewer.viewerScope
      );
      expect(requests[0]).toMatchObject({
        content: { appointments: [{ monthlySalary: 11_000 }] },
      });

      await user.click(
        screen.getByRole('link', { name: 'Projections dashboard' })
      );
      await screen.findByText('Projections are not available.');
      await act(async () => {
        await route.router.navigate({
          params: { iamId: 'IAM-PREVIEW', projectionId: String(plan.id) },
          to: '/projections/$iamId/$projectionId',
        });
      });
      expect(
        await screen.findByText('Projections are not available.')
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^Save plan/ })
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it('preserves edits through query refresh and navigation, then saves exact versions through the real mutation', async () => {
    const plan = createSalaryExample();
    plan.updatedAt = '2026-01-02T12:34:56.1234567Z';
    plan.seededAt = '2026-01-01T00:00:00.1234567Z';
    for (const source of plan.content.fundingSources) {
      source.capturedAt = plan.seededAt;
    }
    handlePlan(plan);
    const requests: Record<string, unknown>[] = [];
    const savedVersion = '2026-01-03T12:34:56.7654321Z';
    server.use(
      http.put('/api/projections/:id', async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        requests.push(body);
        return HttpResponse.json({
          ...plan,
          content: body.content,
          name: body.name,
          updatedAt: savedVersion,
          updatedBy: 'preview-user',
        });
      })
    );
    const user = userEvent.setup();
    const route = renderRoute({
      initialPath: `/projections/IAM-PREVIEW/${plan.id}?section=staffing&appointment=101`,
    });
    try {
      await screen.findByRole('dialog');
      await screen.findByRole('textbox', { name: 'Full-time annual salary' });
      await user.clear(salaryInput());
      await user.type(salaryInput(), '132000');
      await user.click(screen.getByRole('button', { name: 'Apply' }));

      // An unavailable membership lookup must not interrupt an already-open draft.
      let membershipReads = 0;
      server.use(
        http.get('/api/projections/by-iam/:iamId', () => {
          membershipReads++;
          return new HttpResponse(null, { status: 500 });
        })
      );
      route.queryClient.removeQueries({
        queryKey: projectionListQueryOptions('IAM-PREVIEW', projectionViewer)
          .queryKey,
      });

      const refreshed = structuredClone(plan);
      refreshed.content.appointments[0].monthlySalary = 12_000;
      refreshed.updatedAt = '2026-01-02T18:00:00.0000001Z';
      await act(async () => {
        route.queryClient.setQueryData(
          projectionQueryOptions(
            plan.id,
            projectionViewer,
            projectionViewer.iamId
          ).queryKey,
          refreshed
        );
      });
      await user.click(screen.getByRole('button', { name: 'Overview' }));
      await user.click(screen.getByRole('button', { name: 'Staffing' }));
      expect(membershipReads).toBe(0);
      await user.click(
        screen.getByRole('button', {
          name: 'Edit appointment for Alex Example',
        })
      );
      expect(salaryInput()).toHaveValue('132000.00');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(screen.getByRole('button', { name: /^Save plan/ }));
      await waitFor(() => expect(requests).toHaveLength(1));
      expect(requests[0]).toEqual({
        content: {
          ...plan.content,
          appointments: [
            { ...plan.content.appointments[0], monthlySalary: 11_000 },
          ],
        },
        expectedSeededAt: plan.seededAt,
        expectedUpdatedAt: plan.updatedAt,
        name: plan.name,
      });
      await waitFor(() =>
        expect(
          route.queryClient.getQueryData<Projection>(
            projectionQueryOptions(
              plan.id,
              projectionViewer,
              projectionViewer.iamId
            ).queryKey
          )?.updatedAt
        ).toBe(savedVersion)
      );

      await user.click(
        screen.getByRole('button', {
          name: 'Edit appointment for Alex Example',
        })
      );
      await user.clear(salaryInput());
      await user.type(salaryInput(), '156000');
      await user.click(screen.getByRole('button', { name: 'Apply' }));
      await user.click(screen.getByRole('button', { name: /^Save plan/ }));
      await waitFor(() => expect(requests).toHaveLength(2));
      expect(requests[1]).toMatchObject({
        content: { appointments: [{ monthlySalary: 13_000 }] },
        expectedSeededAt: plan.seededAt,
        expectedUpdatedAt: savedVersion,
      });
      await screen.findByRole('button', { name: '✓ Saved' });
      await user.click(screen.getByRole('link', { name: 'Help' }));
      const latest = structuredClone(plan);
      latest.content.appointments[0].monthlySalary = 15_000;
      latest.updatedAt = '2026-01-04T12:34:56.7654321Z';
      handlePlan(latest);
      await act(async () => {
        await route.router.navigate({
          params: { iamId: 'IAM-PREVIEW', projectionId: String(plan.id) },
          search: { section: 'staffing' },
          to: '/projections/$iamId/$projectionId',
        });
      });
      expect(
        await screen.findByText('$180,000 annual salary')
      ).toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it('does not show an accessible plan under a different PI address', async () => {
    const plan = createSalaryExample();
    handlePlan(plan, false);
    const route = renderRoute({
      initialPath: `/projections/OTHER-IAM/${plan.id}?section=staffing`,
    });
    try {
      await screen.findByRole('alert');
      expect(
        screen.queryByRole('button', {
          name: 'Edit appointment for Alex Example',
        })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /^Save plan/ })
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });
});
