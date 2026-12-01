import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';
import { staffingLine } from '@/test/fixtures/staffingList.ts';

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

const useHandlers = (roles = ['DepartmentViewer']) => {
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

describe('staffing list route', () => {
  it('shows a prompt and no list until something is picked', async () => {
    const bodies = useHandlers();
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
    const bodies = useHandlers();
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
    useHandlers();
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
    useHandlers();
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
    const bodies = useHandlers();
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

  it('redirects users without DepartmentViewer', async () => {
    useHandlers(['ProjectManager']);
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
