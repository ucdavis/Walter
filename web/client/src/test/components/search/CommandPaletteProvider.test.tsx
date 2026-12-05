import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';
import { screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';

const defaultUser = {
  email: 'alpha@example.com',
  employeeId: '1000',
  iamId: 'IAM-1000',
  id: 'user-1',
  kerberos: 'alpha',
  name: 'Alpha User',
  roles: [],
};

const setUpPersonResolution = ({
  isProjectManager,
}: {
  isProjectManager: boolean;
}) => {
  server.use(
    http.get('/api/user/me', () =>
      HttpResponse.json({ ...defaultUser, roles: ['FinancialViewer'] })
    ),
    http.get('/api/search/catalog', () =>
      HttpResponse.json({ projects: [], reports: [] })
    ),
    http.get('/api/search/projects/team', () =>
      HttpResponse.json({
        myManagedProjects: [],
        myProjects: [],
        principalInvestigators: [],
        projects: [],
      })
    ),
    http.get('/api/search/projects', () => HttpResponse.json([])),
    http.get('/api/search/people', () =>
      HttpResponse.json([
        {
          email: 'patty@ucdavis.edu',
          iamId: 'IAM-PATTY',
          id: 'IAM-PATTY',
          isProjectManager,
          keywords: ['Patty Manager'],
          name: 'Patty Manager',
        },
      ])
    ),
    http.get('/api/project/managed/by-iam/:iamId', () =>
      HttpResponse.json({
        pis: [
          {
            employeeId: '2001',
            iamId: 'IAM-2001',
            name: 'PI One',
            projectCount: 1,
          },
        ],
        projectManager: {
          employeeId: 'PM-1',
          iamId: 'IAM-PATTY',
          name: 'Patty Manager',
        },
      })
    ),
    http.get('/api/project/by-iam/:iamId', () => HttpResponse.json([])),
    http.get('/api/project/personnel', () => HttpResponse.json([]))
  );
};

describe('CommandPaletteProvider', () => {
  it('opens via SearchButton click and autofocuses the input', async () => {
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(defaultUser)),
      http.get('/api/search/catalog', () =>
        HttpResponse.json({ projects: [], reports: [] })
      ),
      http.get('/api/search/projects/team', () =>
        HttpResponse.json({
          myManagedProjects: [],
          myProjects: [],
          principalInvestigators: [],
          projects: [],
        })
      )
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });

      const dialog = document.querySelector(
        'dialog.modal'
      ) as HTMLDialogElement;
      expect(dialog).toBeInTheDocument();
      expect(dialog.hasAttribute('open')).toBe(false);

      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: /search…/i }));

      await waitFor(() => expect(dialog).toHaveAttribute('open'));

      const input = await screen.findByPlaceholderText(
        'Search projects, people, reports...'
      );
      await waitFor(() => expect(input).toHaveFocus());

      await user.type(input, 'No matching projects');
      const empty = await screen.findByRole('option', {
        name: 'No matches found.',
      });
      expect(empty).toHaveAttribute('aria-disabled', 'true');
      await user.keyboard('{ArrowDown}{Enter}');
      expect(dialog).toHaveAttribute('open');
      expect(empty).toHaveAttribute('aria-selected', 'false');
    } finally {
      cleanup();
    }
  });

  it('toggles via Ctrl+K and closes on second press', async () => {
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(defaultUser)),
      http.get('/api/search/catalog', () =>
        HttpResponse.json({ projects: [], reports: [] })
      ),
      http.get('/api/search/projects/team', () =>
        HttpResponse.json({
          myManagedProjects: [],
          myProjects: [],
          principalInvestigators: [],
          projects: [],
        })
      )
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });
      const dialog = document.querySelector(
        'dialog.modal'
      ) as HTMLDialogElement;

      window.dispatchEvent(
        new KeyboardEvent('keydown', { ctrlKey: true, key: 'k' })
      );

      await waitFor(() => expect(dialog).toHaveAttribute('open'));

      window.dispatchEvent(
        new KeyboardEvent('keydown', { ctrlKey: true, key: 'k' })
      );

      await waitFor(() => expect(dialog).not.toHaveAttribute('open'));
    } finally {
      cleanup();
    }
  });

  it('fetches catalog once and reuses it across opens', async () => {
    let catalogRequests = 0;
    let teamProjectsRequests = 0;
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(defaultUser)),
      http.get('/api/search/catalog', () => {
        catalogRequests += 1;
        return HttpResponse.json({
          projects: [],
          reports: [
            {
              id: 'me',
              keywords: ['me', 'profile'],
              label: 'My Profile',
              to: '/me',
            },
          ],
        });
      }),
      http.get('/api/search/projects/team', () => {
        teamProjectsRequests += 1;
        return HttpResponse.json({
          myManagedProjects: [],
          myProjects: [
            {
              keywords: ['P-001', 'Alpha'],
              projectName: 'Project Alpha',
              projectNumber: 'P-001',
              projectPiIamId: 'IAM-2001',
            },
          ],
          principalInvestigators: [],
          projects: [
            {
              keywords: ['P-001', 'Alpha'],
              projectName: 'Project Alpha',
              projectNumber: 'P-001',
              projectPiIamId: 'IAM-2001',
            },
          ],
        });
      })
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });
      const dialog = document.querySelector(
        'dialog.modal'
      ) as HTMLDialogElement;
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: /search…/i }));
      await screen.findByText('Project Alpha');
      expect(catalogRequests).toBe(1);
      expect(teamProjectsRequests).toBe(1);

      // Ensure focus is inside the dialog so Escape is handled by cmdk.
      const input = screen.getByPlaceholderText(
        'Search projects, people, reports...'
      );
      input.focus();

      await user.keyboard('{Escape}');
      await waitFor(() => expect(dialog).not.toHaveAttribute('open'));

      await user.click(screen.getByRole('button', { name: /search…/i }));
      await screen.findByText('Project Alpha');
      expect(catalogRequests).toBe(1);
      expect(teamProjectsRequests).toBe(1);
      expect(screen.queryByText('Loading projects…')).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('resets query on close', async () => {
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(defaultUser)),
      http.get('/api/search/catalog', () =>
        HttpResponse.json({ projects: [], reports: [] })
      ),
      http.get('/api/search/projects/team', () =>
        HttpResponse.json({
          myManagedProjects: [],
          myProjects: [],
          principalInvestigators: [],
          projects: [],
        })
      )
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });
      const dialog = document.querySelector(
        'dialog.modal'
      ) as HTMLDialogElement;

      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: /search…/i }));

      const input = await screen.findByPlaceholderText(
        'Search projects, people, reports...'
      );
      await user.type(input, 'alpha');

      await user.keyboard('{Escape}');
      await waitFor(() => expect(dialog).not.toHaveAttribute('open'));

      await user.click(screen.getByRole('button', { name: /search…/i }));
      const inputReopen = await screen.findByPlaceholderText(
        'Search projects, people, reports...'
      );
      expect(inputReopen).toHaveValue('');
    } finally {
      cleanup();
    }
  });

  it('shows principal investigators under a PIs group', async () => {
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(defaultUser)),
      http.get('/api/search/catalog', () =>
        HttpResponse.json({ projects: [], reports: [] })
      ),
      http.get('/api/search/projects/team', () =>
        HttpResponse.json({
          myManagedProjects: [],
          myProjects: [],
          principalInvestigators: [
            {
              iamId: 'IAM-2001',
              keywords: ['Alice'],
              name: 'Alice Example',
            },
          ],
          projects: [],
        })
      )
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: /search…/i }));

      expect(await screen.findByText('PIs')).toBeInTheDocument();
      expect(await screen.findByText('Alice Example')).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('uses financial search endpoints and keeps seeded project sections separate for PM users', async () => {
    let teamProjectsRequests = 0;
    let financialProjectRequests = 0;
    let peopleRequests = 0;

    server.use(
      http.get('/api/user/me', () =>
        HttpResponse.json({ ...defaultUser, roles: ['FinancialViewer'] })
      ),
      http.get('/api/search/catalog', () =>
        HttpResponse.json({ projects: [], reports: [] })
      ),
      http.get('/api/search/projects/team', () => {
        teamProjectsRequests += 1;
        return HttpResponse.json({
          myManagedProjects: [
            {
              keywords: ['seeded', 'Seeded PM Project', 'SEED-001'],
              projectName: 'Seeded PM Project',
              projectNumber: 'SEED-001',
              projectPiIamId: 'IAM-2001',
            },
          ],
          myProjects: [
            {
              keywords: ['seeded', 'Seeded PI Project', 'SEED-PI-001'],
              projectName: 'Seeded PI Project',
              projectNumber: 'SEED-PI-001',
              projectPiIamId: 'IAM-2002',
            },
          ],
          principalInvestigators: [
            {
              iamId: 'IAM-2001',
              keywords: ['Alice Example'],
              name: 'Alice Example',
            },
          ],
          projects: [
            {
              keywords: ['seeded', 'Seeded PM Project', 'SEED-001'],
              projectName: 'Seeded PM Project',
              projectNumber: 'SEED-001',
              projectPiIamId: 'IAM-2001',
            },
            {
              keywords: ['seeded', 'Seeded PI Project', 'SEED-PI-001'],
              projectName: 'Seeded PI Project',
              projectNumber: 'SEED-PI-001',
              projectPiIamId: 'IAM-2002',
            },
          ],
        });
      }),
      http.get('/api/search/projects', ({ request }) => {
        financialProjectRequests += 1;
        const url = new URL(request.url);
        const query = url.searchParams.get('query') ?? '';
        if (query.toLowerCase().includes('fpaf')) {
          return HttpResponse.json([
            {
              keywords: ['FPAFST5328', 'Forest Ecology'],
              projectName: 'FPAFST5328: Forest Ecology',
              projectNumber: 'FPAFST5328',
            },
          ]);
        }
        return HttpResponse.json([]);
      }),
      http.get('/api/search/people', ({ request }) => {
        peopleRequests += 1;
        const url = new URL(request.url);
        const query = (url.searchParams.get('query') ?? '').toLowerCase();
        if (query.includes('esspang')) {
          return HttpResponse.json([
            {
              email: 'esspang@ucdavis.edu',
              iamId: 'IAM-ESSPANG',
              id: 'IAM-ESSPANG',
              isProjectManager: false,
              keywords: ['Edward Spang', 'esspang@ucdavis.edu'],
              name: 'Edward Spang',
            },
          ]);
        }
        return HttpResponse.json([]);
      })
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });

      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: /search…/i }));

      expect(await screen.findByText('My Projects')).toBeInTheDocument();
      expect(
        await screen.findByText('My Managed Projects')
      ).toBeInTheDocument();
      expect(await screen.findByText('PIs')).toBeInTheDocument();
      expect(await screen.findByText('Seeded PI Project')).toBeInTheDocument();
      expect(await screen.findByText('Seeded PM Project')).toBeInTheDocument();
      expect(await screen.findByText('Alice Example')).toBeInTheDocument();
      expect(teamProjectsRequests).toBe(1);

      const input = await screen.findByPlaceholderText(
        'Search projects, people, reports...'
      );
      await user.type(input, 'fpaf');

      expect(await screen.findByText('All Projects')).toBeInTheDocument();
      expect(
        await screen.findByText('FPAFST5328: Forest Ecology')
      ).toBeInTheDocument();
      expect(financialProjectRequests).toBeGreaterThan(0);
      expect(teamProjectsRequests).toBe(1);

      await user.clear(input);
      await user.type(input, 'esspang');

      expect(await screen.findByText('All People')).toBeInTheDocument();
      expect(await screen.findByText('Edward Spang')).toBeInTheDocument();
      expect(peopleRequests).toBeGreaterThan(0);
      expect(teamProjectsRequests).toBe(1);
    } finally {
      cleanup();
    }
  });

  it('shows start-typing helper text for financial users and limits project/people results to five', async () => {
    server.use(
      http.get('/api/user/me', () =>
        HttpResponse.json({ ...defaultUser, roles: ['FinancialViewer'] })
      ),
      http.get('/api/search/catalog', () =>
        HttpResponse.json({
          projects: [],
          reports: [
            {
              id: 'reports',
              keywords: ['reports'],
              label: 'All Reports',
              to: '/reports',
            },
          ],
        })
      ),
      http.get('/api/search/projects/team', () =>
        HttpResponse.json({
          myManagedProjects: Array.from({ length: 6 }, (_, i) => ({
            keywords: [`MANAGED-${i + 1}`],
            projectName: `Managed Project ${i + 1}`,
            projectNumber: `MANAGED-${i + 1}`,
            projectPiIamId: `IAM-MANAGED-PI-${i + 1}`,
          })),
          myProjects: Array.from({ length: 6 }, (_, i) => ({
            keywords: [`MINE-${i + 1}`],
            projectName: `My Project ${i + 1}`,
            projectNumber: `MINE-${i + 1}`,
          })),
          principalInvestigators: Array.from({ length: 6 }, (_, i) => ({
            iamId: `IAM-PI-${i + 1}`,
            keywords: [`PI ${i + 1}`],
            name: `PI ${i + 1}`,
          })),
          projects: [],
        })
      ),
      http.get('/api/search/projects', ({ request }) => {
        const url = new URL(request.url);
        const query = (url.searchParams.get('query') ?? '').toLowerCase();
        if (!query.includes('fpaf')) {
          return HttpResponse.json([]);
        }

        return HttpResponse.json(
          Array.from({ length: 6 }, (_, i) => ({
            keywords: [`FPAF${i + 1}`],
            projectName: `FPAF Project ${i + 1}`,
            projectNumber: `FPAF${i + 1}`,
          }))
        );
      }),
      http.get('/api/search/people', ({ request }) => {
        const url = new URL(request.url);
        const query = (url.searchParams.get('query') ?? '').toLowerCase();
        if (!query.includes('spang')) {
          return HttpResponse.json([]);
        }

        return HttpResponse.json(
          Array.from({ length: 6 }, (_, i) => ({
            email: `spang${i + 1}@ucdavis.edu`,
            iamId: `IAM-SPANG-${i + 1}`,
            id: `IAM-SPANG-${i + 1}`,
            isProjectManager: false,
            keywords: [`Spang ${i + 1}`],
            name: `Spang Person ${i + 1}`,
          }))
        );
      })
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: /search…/i }));

      expect(
        await screen.findByText(
          'Start typing to search all projects and people.'
        )
      ).toBeInTheDocument();
      expect(await screen.findByText('My Project 6')).toBeInTheDocument();
      expect(await screen.findByText('Managed Project 6')).toBeInTheDocument();
      expect(await screen.findByText('PI 6')).toBeInTheDocument();
      expect(await screen.findByText('All Reports')).toBeInTheDocument();

      const input = await screen.findByPlaceholderText(
        'Search projects, people, reports...'
      );
      await user.type(input, 'fpaf');

      expect(await screen.findByText('FPAF Project 1')).toBeInTheDocument();
      expect(await screen.findByText('FPAF Project 5')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByText('FPAF Project 6')).not.toBeInTheDocument()
      );

      await user.clear(input);
      await user.type(input, 'spang');

      expect(await screen.findByText('Spang Person 1')).toBeInTheDocument();
      expect(await screen.findByText('Spang Person 5')).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByText('Spang Person 6')).not.toBeInTheDocument()
      );
    } finally {
      cleanup();
    }
  });

  it('hides managed projects that do not have a PI IAM ID', async () => {
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(defaultUser)),
      http.get('/api/search/catalog', () =>
        HttpResponse.json({ projects: [], reports: [] })
      ),
      http.get('/api/search/projects/team', () =>
        HttpResponse.json({
          myManagedProjects: [
            {
              keywords: ['resolved', 'Resolved Managed Project'],
              projectName: 'Resolved Managed Project',
              projectNumber: 'RESOLVED-001',
              projectPiIamId: 'IAM-PI-2001',
            },
            {
              keywords: ['unresolved', 'Unresolved Managed Project'],
              projectName: 'Unresolved Managed Project',
              projectNumber: 'UNRESOLVED-001',
              projectPiIamId: null,
            },
          ],
          myProjects: [],
          principalInvestigators: [],
          projects: [],
        })
      )
    );

    const { cleanup } = renderRoute({ initialPath: '/styles' });

    try {
      await screen.findByRole('heading', { level: 1, name: 'Walter styles' });
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: /search…/i }));

      expect(
        await screen.findByText('Resolved Managed Project')
      ).toBeInTheDocument();
      expect(
        screen.queryByText('Unresolved Managed Project')
      ).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  describe('selecting a person from search', () => {
    it('navigates to the managed PIs page when the person is a project manager', async () => {
      setUpPersonResolution({ isProjectManager: true });

      const { cleanup, router } = renderRoute({ initialPath: '/styles' });

      try {
        await screen.findByRole('heading', { level: 1, name: 'Walter styles' });

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: /search…/i }));

        const input = await screen.findByPlaceholderText(
          'Search projects, people, reports...'
        );
        await user.type(input, 'patty');

        const result = await screen.findByText('Patty Manager');
        await user.click(result);

        await waitFor(() => {
          expect(router.state.location.pathname).toBe(
            '/principalInvestigators/IAM-PATTY'
          );
        });
      } finally {
        cleanup();
      }
    });

    it('navigates to the projects page when the person is not a project manager', async () => {
      setUpPersonResolution({ isProjectManager: false });

      const { cleanup, router } = renderRoute({ initialPath: '/styles' });

      try {
        await screen.findByRole('heading', { level: 1, name: 'Walter styles' });

        const user = userEvent.setup();
        await user.click(screen.getByRole('button', { name: /search…/i }));

        const input = await screen.findByPlaceholderText(
          'Search projects, people, reports...'
        );
        await user.type(input, 'patty');

        const result = await screen.findByText('Patty Manager');
        await user.click(result);

        await waitFor(() => {
          expect(router.state.location.pathname).toBe('/projects/IAM-PATTY');
        });
      } finally {
        cleanup();
      }
    });
  });
});
