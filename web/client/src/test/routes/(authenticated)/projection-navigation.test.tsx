import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';
import { createSalaryExample } from '@/test/fixtures/projections.ts';

function setup(roles: string[], enabled = true, hasManagedPis = true) {
  const managed = vi.fn(() =>
    HttpResponse.json({
      pis: hasManagedPis
        ? [
            {
              employeeId: '2',
              iamId: 'PI-2',
              name: 'Example PI',
              projectCount: 1,
            },
            {
              employeeId: '3',
              iamId: null,
              name: 'Missing Identity',
              projectCount: 0,
            },
          ]
        : [],
      projectManager: null,
    })
  );
  const projections = vi.fn(() => HttpResponse.json([]));
  server.use(
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'user@example.com',
        employeeId: '1',
        iamId: 'SELF',
        id: 'user-1',
        isEmulating: false,
        kerberos: 'user',
        name: 'User',
        roles,
      })
    ),
    http.get('/api/system/features', () =>
      HttpResponse.json({ projectionsEnabled: enabled })
    ),
    http.get('/api/project/managed/by-iam/:iamId', managed),
    http.get('/api/projections/by-iam/:iamId', projections),
    http.get('/api/projections/recent', () => HttpResponse.json([])),
    http.get('/api/projections/by-iam/:iamId/sources', () =>
      HttpResponse.json([])
    ),
    http.get('/api/project/by-iam/:iamId', () => HttpResponse.json([]))
  );
  return { managed, projections };
}

describe('projection navigation', () => {
  it('shows recent plans with PI names above the managed investigator list', async () => {
    setup(['ProjectManager']);
    const plans = [1, 2, 3].map((id) => ({
      ...createSalaryExample(),
      createdAt: '2026-12-15T20:45:00Z',
      createdBy: 'original-creator',
      createdByName: 'Original Creator',
      id,
      name: `Recent plan ${id}`,
      piIamId: `PI-${id + 1}`,
      piName: `Principal Investigator ${id}`,
    }));
    server.use(
      http.get('/api/projections/recent', () => HttpResponse.json(plans)),
      http.get('/api/projections/:id', ({ params }) =>
        HttpResponse.json(plans.find((plan) => plan.id === Number(params.id)))
      )
    );
    const route = renderRoute({ initialPath: '/projections' });
    try {
      const recent = await screen.findByRole('region', {
        name: 'Latest projections',
      });
      await within(recent).findByRole('article', { name: plans[0].name });
      expect(within(recent).getAllByRole('article')).toHaveLength(3);
      for (const plan of plans) {
        const card = within(recent).getByRole('article', { name: plan.name });
        expect(
          within(card).getByText('PI', { exact: true })
        ).toBeInTheDocument();
        expect(within(card).getByText(plan.piName)).toBeInTheDocument();
        expect(within(card).getByText('Original Creator')).toBeInTheDocument();
        const createdDate = new Intl.DateTimeFormat('en-US', {
          day: '2-digit',
          month: '2-digit',
          year: '2-digit',
        }).format(new Date(plan.createdAt));
        expect(within(card).getByText(createdDate)).toHaveAttribute(
          'datetime',
          plan.createdAt
        );
        expect(
          within(card).getByRole('link', { name: `Open plan ${plan.name}` })
        ).toHaveAttribute('href', `/projections/${plan.piIamId}/${plan.id}`);
      }
      const investigators = screen.getByRole('region', {
        name: 'My Principal Investigators',
      });
      expect(
        within(investigators).getByRole('link', { name: 'Example PI' })
      ).toHaveAttribute('href', '/projections/PI-2');
      expect(
        recent.compareDocumentPosition(investigators) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    } finally {
      route.cleanup();
    }
  });

  it('keeps investigator navigation usable when recent plans fail to load', async () => {
    setup(['ProjectManager']);
    server.use(
      http.get(
        '/api/projections/recent',
        () => new HttpResponse(null, { status: 500 })
      )
    );
    const route = renderRoute({ initialPath: '/projections' });
    try {
      await screen.findByText('Unable to load latest projections');
      expect(screen.getByRole('link', { name: 'Example PI' })).toHaveAttribute(
        'href',
        '/projections/PI-2'
      );
      expect(
        screen.getByRole('button', { name: 'Try again' })
      ).toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it.each(['FinancialViewer', 'ProjectManager'])(
    'offers the PI chooser for %s with production destinations',
    async (role) => {
      setup([role]);
      const route = renderRoute({ initialPath: '/projections' });
      try {
        expect(
          await screen.findByRole('link', { name: 'Example PI' })
        ).toHaveAttribute('href', '/projections/PI-2');
        expect(
          screen.queryByRole('link', {
            name: 'View projections for Example PI',
          })
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole('link', { name: 'View projects for Example PI' })
        ).not.toBeInTheDocument();
        expect(
          screen.queryByRole('link', { name: /Missing Identity/ })
        ).not.toBeInTheDocument();
        expect(
          screen.getByText('Campus identity unavailable')
        ).toBeInTheDocument();
        const globalLinks = screen.queryAllByRole('link', {
          name: 'Projections',
        });
        expect(globalLinks).toHaveLength(1);
      } finally {
        route.cleanup();
      }
    }
  );

  it('redirects other users to their own planner', async () => {
    const { managed, projections } = setup([], true, false);
    const route = renderRoute({ initialPath: '/projections' });
    try {
      await screen.findByRole('button', { name: 'New plan' });
      expect(route.router.state.location.pathname).toBe('/projections/SELF');
      expect(managed).toHaveBeenCalledOnce();
      expect(projections).toHaveBeenCalledOnce();
      expect(screen.getByRole('link', { name: 'Projections' })).toHaveAttribute(
        'href',
        '/projections'
      );
    } finally {
      route.cleanup();
    }
  });

  it('recognizes portfolio managers without an application role', async () => {
    const { projections } = setup([]);
    const route = renderRoute({ initialPath: '/projections' });
    try {
      expect(
        await screen.findByRole('link', { name: 'Example PI' })
      ).toHaveAttribute('href', '/projections/PI-2');
      expect(route.router.state.location.pathname).toBe('/projections');
      expect(screen.getByRole('link', { name: 'Projections' })).toHaveAttribute(
        'href',
        '/projections'
      );
      expect(
        screen.queryByRole('link', { name: 'View projections for Example PI' })
      ).not.toBeInTheDocument();
      expect(projections).not.toHaveBeenCalled();
    } finally {
      route.cleanup();
    }
  });

  it('keeps the global chooser link for financial viewers without managed PIs', async () => {
    setup(['FinancialViewer'], true, false);
    const route = renderRoute({ initialPath: '/projections' });
    try {
      await screen.findByText(
        "You don't have any managed principal investigators to view yet."
      );
      expect(screen.getByRole('link', { name: 'Projections' })).toHaveAttribute(
        'href',
        '/projections'
      );
      expect(route.router.state.location.pathname).toBe('/projections');
    } finally {
      route.cleanup();
    }
  });

  it.each([
    { roles: [] },
    { roles: ['FinancialViewer'] },
    { roles: ['ProjectManager'] },
  ])(
    'blocks entry before portfolio requests when disabled for roles %j',
    async ({ roles }) => {
      const { managed, projections } = setup(roles, false);
      const route = renderRoute({ initialPath: '/projections' });
      try {
        await screen.findByText('Projections are not available.');
        expect(route.router.state.location.pathname).toBe('/projections');
        expect(managed).not.toHaveBeenCalled();
        expect(projections).not.toHaveBeenCalled();
        expect(
          screen.queryByRole('link', { name: 'Projections' })
        ).not.toBeInTheDocument();
      } finally {
        route.cleanup();
      }
    }
  );

  it.each([
    [true, ['Admin']],
    [false, ['Admin']],
    [true, ['FinancialViewer']],
  ])(
    'offers Describe a change on a plan with flag %s and roles %s',
    async (assistantEnabled, roles) => {
      setup(roles);
      server.use(
        http.get('/api/system/features', () =>
          HttpResponse.json({
            projectionAssistantEnabled: assistantEnabled,
            projectionsEnabled: true,
          })
        ),
        http.get('/api/projections/by-iam/:iamId', () =>
          HttpResponse.json([createSalaryExample()])
        ),
        http.get('/api/projections/:id', () =>
          HttpResponse.json(createSalaryExample())
        )
      );
      const route = renderRoute({ initialPath: '/projections/PI-2/1' });
      try {
        await screen.findByRole('navigation', { name: 'Plan sections' });
        const button = screen.queryByRole('button', {
          name: 'Describe a change',
        });
        if (assistantEnabled && roles.includes('Admin')) {
          expect(button).toBeInTheDocument();
        } else {
          expect(button).not.toBeInTheDocument();
        }
      } finally {
        route.cleanup();
      }
    }
  );

  it('removes chooser and global entry when the flag turns off', async () => {
    setup(['FinancialViewer']);
    const route = renderRoute({ initialPath: '/projections' });
    try {
      await screen.findByRole('link', { name: 'Example PI' });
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
      await screen.findByText('Projections are not available.');
      expect(
        screen.queryByRole('link', { name: 'Example PI' })
      ).not.toBeInTheDocument();
      await waitFor(() =>
        expect(
          screen.queryByRole('link', { name: 'Projections' })
        ).not.toBeInTheDocument()
      );
    } finally {
      route.cleanup();
    }
  });

  it.each([true, false])(
    'gates PI card shortcuts on the shared PI page with flag %s',
    async (enabled) => {
      setup(['FinancialViewer'], enabled);
      const route = renderRoute({ initialPath: '/principalInvestigators' });
      try {
        expect(
          await screen.findByRole('link', { name: 'Example PI' })
        ).toHaveAttribute('href', '/projects/PI-2');
        const shortcut = screen.queryByRole('link', {
          name: 'View projections for Example PI',
        });
        if (enabled) {
          expect(shortcut).toHaveAttribute('href', '/projections/PI-2');
        } else {
          expect(shortcut).not.toBeInTheDocument();
        }
      } finally {
        route.cleanup();
      }
    }
  );
});
