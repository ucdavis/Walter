import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';
import { staffingLine } from '@/test/fixtures/staffingList.ts';
import { whatIfStorageKey } from '@/lib/staffingWhatIfStorage.ts';

const user = (roles: string[]) => ({
  email: 'viewer@example.com',
  employeeId: '1000',
  id: 'user-1',
  kerberos: 'viewer',
  name: 'Department Viewer',
  roles,
});

const departmentLines = [
  staffingLine({ accountCode: 'A', distributionPercent: 60 }),
  staffingLine({
    accountCode: 'B',
    distributionPercent: 40,
    financialDept: 'ADNO999',
    financialDeptDescription: 'Other Unit',
    fundCode: '13U02',
    fundDescription: 'Other Core',
    inSelection: false,
  }),
  staffingLine({
    accountCode: 'C',
    employeeId: '20000002',
    monthlyRate: 5000,
    name: 'Lee,Sam',
    positionNumber: '40000002',
  }),
];

const departments = [
  { code: 'AAES00C', level: 'Parent', name: 'CA&ES' },
  { code: 'ADNO001', level: 'Leaf', name: "Dean's Office" },
];

const mockStaffingApi = (roles = ['DepartmentViewer']) => {
  const bodies: unknown[] = [];
  server.use(
    http.get('/api/user/me', () => HttpResponse.json(user(roles))),
    http.get('/api/staffinglist/departments', () => HttpResponse.json(departments)),
    http.get('/api/staffinglist/employees', () => HttpResponse.json([])),
    http.post('/api/staffinglist/query', async ({ request }) => {
      const body = (await request.json()) as { employeeIds?: string[] };
      bodies.push(body);
      return HttpResponse.json(
        body.employeeIds
          ? departmentLines
              .filter((l) => l.employeeId === body.employeeIds?.[0])
              .map((l) => ({ ...l, inSelection: true }))
          : departmentLines
      );
    })
  );
  return bodies;
};

const totalsPanel = () => screen.getByRole('region', { name: 'Totals by fund' });

const openDepartment = async () => {
  mockStaffingApi();
  const route = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });
  const smith = await screen.findByRole('article', { name: 'Smith,Pat' });
  return { ...route, smith };
};

const setPercent = async (smith: HTMLElement, fund: string, value: string) => {
  const input = within(smith).getByRole('spinbutton', { name: `New % for ${fund}` });
  await userEvent.clear(input);
  await userEvent.type(input, value);
};

describe('staffing list route', () => {
  it('shows a prompt and no list until something is picked', async () => {
    const bodies = mockStaffingApi();
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      expect(
        await screen.findByText('Pick financial departments or employees to see a staffing list.')
      ).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Staffing List' })).toBeInTheDocument();
      expect(bodies).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it('loads the list for a department and shows fund totals', async () => {
    const bodies = mockStaffingApi();
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

    try {
      expect(await screen.findByText('Smith,Pat')).toBeInTheDocument();
      expect(screen.getByText('Lee,Sam')).toBeInTheDocument();
      expect(bodies).toEqual([{ financialDepartments: ['ADNO001'] }]);

      const row = within(totalsPanel()).getByRole('row', { name: /13U00/ });
      expect(row).toHaveTextContent('$198,000.00');
      expect(within(totalsPanel()).getByText('Selected departments only')).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('hides outside lines by default, marks the person, and shows them with the switch', async () => {
    mockStaffingApi();
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

    try {
      const smith = await screen.findByRole('article', { name: 'Smith,Pat' });
      expect(within(smith).getByText('Also funded elsewhere')).toBeInTheDocument();
      expect(within(smith).queryByText('Other Unit')).not.toBeInTheDocument();
      expect(within(totalsPanel()).queryByRole('row', { name: /13U02/ })).not.toBeInTheDocument();

      await userEvent.click(within(smith).getByRole('button', { name: 'Show funding elsewhere' }));
      expect(within(smith).getByText('Other Unit')).toBeInTheDocument();

      await userEvent.click(
        screen.getByRole('checkbox', { name: 'Include funding outside selected departments' })
      );
      expect(within(totalsPanel()).getByRole('row', { name: /13U02/ })).toHaveTextContent('$72,000.00');
      expect(within(totalsPanel()).getByText('All funding for these people')).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('opens the employee lookup from "All funding for this person"', async () => {
    mockStaffingApi();
    const { cleanup, router } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

    try {
      const smith = await screen.findByRole('article', { name: 'Smith,Pat' });
      await userEvent.click(within(smith).getByRole('button', { name: 'All funding for this person' }));

      await waitFor(() => {
        expect(router.state.location.search).toEqual({ employees: '10000001' });
      });
    } finally {
      cleanup();
    }
  });

  it('loads an employee lookup without the switch', async () => {
    const bodies = mockStaffingApi();
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?employees=10000001' });

    try {
      const smith = await screen.findByRole('article', { name: 'Smith,Pat' });
      expect(within(smith).getByText('Other Unit')).toBeInTheDocument();
      expect(bodies).toEqual([{ employeeIds: ['10000001'] }]);
      expect(
        screen.queryByRole('checkbox', { name: 'Include funding outside selected departments' })
      ).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  describe('what-if', () => {
    const storageKey = whatIfStorageKey('user-1', { codes: ['ADNO001'], kind: 'departments' });
    const smithInside = '10000001|40000001|A|';

    beforeEach(() => {
      localStorage.clear();
    });

    it('edits a line percent and shows current, what-if and change in the totals', async () => {
      const { cleanup, smith } = await openDepartment();

      try {
        await setPercent(smith, '13U00', '40');

        const row = within(totalsPanel()).getByRole('row', { name: /13U00/ });
        expect(row).toHaveTextContent('$198,000.00');
        expect(row).toHaveTextContent('$162,000.00');
        expect(row).toHaveTextContent('-$36,000.00');
        const line = within(smith).getByRole('spinbutton', { name: 'New % for 13U00' }).closest('tr');
        expect(line).toHaveTextContent('$108,000.00');
        expect(line).toHaveTextContent('$72,000.00');
      } finally {
        cleanup();
      }
    });

    it('adds a funding line and removes it', async () => {
      const { cleanup, smith } = await openDepartment();

      try {
        await userEvent.click(within(smith).getByRole('button', { name: 'Add funding line' }));
        await userEvent.type(within(smith).getByRole('combobox', { name: 'Fund' }), '75172');
        await userEvent.type(within(smith).getByRole('spinbutton', { name: 'Percent of pay' }), '20');
        await userEvent.click(within(smith).getByRole('button', { name: 'Add' }));

        expect(within(totalsPanel()).getByRole('row', { name: /75172/ })).toHaveTextContent(
          '+$36,000.00'
        );

        await userEvent.click(within(smith).getByRole('button', { name: 'Remove 75172' }));
        expect(within(totalsPanel()).queryByRole('row', { name: /75172/ })).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('flags an edited position that does not add to 100%', async () => {
      const { cleanup, smith } = await openDepartment();

      try {
        await setPercent(smith, '13U00', '40');

        expect(within(smith).getByText('80% of pay, 20% short')).toBeInTheDocument();
        expect(
          within(totalsPanel()).getByText('1 position in the what-if does not add up to 100% of pay.')
        ).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('shows every line of an edited position, outside ones included', async () => {
      const { cleanup, smith } = await openDepartment();

      try {
        expect(within(smith).queryByText('Other Unit')).not.toBeInTheDocument();
        await setPercent(smith, '13U00', '40');
        expect(within(smith).getByText('Other Unit')).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('keeps what-if after reload and says when stale edits were dropped', async () => {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ added: [], percents: { '99|99|Z|': 5, [smithInside]: 40 } })
      );
      const { cleanup, smith } = await openDepartment();

      try {
        expect(
          await within(smith).findByRole('spinbutton', { name: 'New % for 13U00' })
        ).toHaveValue(40);
        expect(
          screen.getByText('1 what-if change no longer matches current funding and was removed.')
        ).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(storageKey) ?? '{}')).toEqual({
          added: [],
          percents: { [smithInside]: 40 },
        });
      } finally {
        cleanup();
      }
    });

    it('reset all clears the what-if', async () => {
      localStorage.setItem(storageKey, JSON.stringify({ added: [], percents: { [smithInside]: 40 } }));
      const { cleanup, smith } = await openDepartment();

      try {
        const input = await within(smith).findByRole('spinbutton', { name: 'New % for 13U00' });
        await waitFor(() => expect(input).toHaveValue(40));

        await userEvent.click(within(totalsPanel()).getByRole('button', { name: 'Reset all' }));

        expect(within(smith).getByRole('spinbutton', { name: 'New % for 13U00' })).toHaveValue(60);
        expect(localStorage.getItem(storageKey)).toBeNull();
      } finally {
        cleanup();
      }
    });

    it('puts the what-if controls above the totals table so they are reachable', async () => {
      const { cleanup } = await openDepartment();

      try {
        const reset = within(totalsPanel()).getByRole('button', { name: 'Reset all' });
        const table = within(totalsPanel()).getByRole('table');
        expect(reset.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      } finally {
        cleanup();
      }
    });

    it('rounds the prefilled New % to two decimals', async () => {
      mockStaffingApi();
      server.use(
        http.post('/api/staffinglist/query', () =>
          HttpResponse.json([staffingLine({ distributionPercent: 100, earnCodeShare: 0.07 })])
        )
      );
      const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

      try {
        const smith = await screen.findByRole('article', { name: 'Smith,Pat' });
        expect(within(smith).getByRole('spinbutton', { name: 'New % for 13U00' })).toHaveValue(7);
        expect(
          (within(smith).getByRole('spinbutton', { name: 'New % for 13U00' }) as HTMLInputElement).value
        ).toBe('7');
      } finally {
        cleanup();
      }
    });

    it('labels the what-if as a private draft', async () => {
      const { cleanup } = await openDepartment();

      try {
        expect(
          within(totalsPanel()).getByText(
            'This what-if is a private draft on this computer. It changes nothing in UCPath.'
          )
        ).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });
  });

  it('redirects users without DepartmentViewer', async () => {
    mockStaffingApi(['ProjectManager']);
    server.use(
      http.get('/api/project/by-iam/:iamId', () => HttpResponse.json([])),
      http.get('/api/project/personnel', () => HttpResponse.json([]))
    );
    const { cleanup, router } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

    try {
      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/');
      });
    } finally {
      cleanup();
    }
  });
});
