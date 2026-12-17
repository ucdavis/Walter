import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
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

// Smith: $180k total cost, 60% inside on 13U00, 40% outside on 13U02. Lee: $90k, 100% inside on 13U00.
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
    http.get('/api/staffinglist/what-if', () => new HttpResponse(null, { status: 204 })),
    http.put('/api/staffinglist/what-if', () => new HttpResponse(null, { status: 204 })),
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

/** Serves a saved what-if and records what the page saves. */
const mockWhatIf = (saved?: unknown) => {
  const puts: unknown[] = [];
  server.use(
    http.get('/api/staffinglist/what-if', () =>
      saved === undefined ? new HttpResponse(null, { status: 204 }) : HttpResponse.json(saved)
    ),
    http.put('/api/staffinglist/what-if', async ({ request }) => {
      puts.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    })
  );
  return puts;
};

const disclosure = (name: string) => screen.getByRole('button', { name: `Show funding for ${name}` });
const positionRow = (name: string) => disclosure(name).closest('tr') as HTMLElement;
const editor = (name: string) => screen.getByRole('table', { name: `Funding for ${name}` });

const openDepartment = async () => {
  mockStaffingApi();
  const route = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });
  await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });
  return route;
};

const openEditor = async (name: string) => {
  await userEvent.click(disclosure(name));
  return editor(name);
};

const setPercent = async (table: HTMLElement, fund: string, value: string) => {
  const input = within(table).getByRole('spinbutton', { name: `What-if % for ${fund}` });
  await userEvent.clear(input);
  await userEvent.type(input, value);
  await userEvent.tab();
};

describe('staffing list route', () => {
  it('uses one search field and selects multiple departments by keyboard', async () => {
    mockStaffingApi();
    const { cleanup, router } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      const input = await screen.findByRole('combobox', { name: 'Search financial departments' });
      expect(screen.getAllByRole('combobox')).toHaveLength(1);
      await userEvent.type(input, 'Dean');
      await screen.findByRole('option', { name: "ADNO001 — Dean's Office" });
      await userEvent.keyboard('{ArrowDown}{Enter}');
      await waitFor(() => expect(router.state.location.search).toEqual({ depts: 'ADNO001' }));
      expect(input).toHaveFocus();
      expect(input).toHaveValue('');
      expect(input).toHaveAttribute('aria-expanded', 'false');

      await userEvent.type(input, 'CA&ES');
      await screen.findByRole('option', { name: /AAES00C — CA&ES/ });
      await userEvent.keyboard('{ArrowDown}{Enter}');
      await waitFor(() => expect(router.state.location.search).toEqual({ depts: 'ADNO001,AAES00C' }));
      expect(within(screen.getByRole('list', { name: 'Selected financial departments' })).getAllByRole('button')).toHaveLength(2);
    } finally {
      cleanup();
    }
  });

  it('keeps the search usable while departments load and filters the results when they arrive', async () => {
    mockStaffingApi();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    server.use(http.get('/api/staffinglist/departments', async () => {
      await pending;
      return HttpResponse.json(departments);
    }));
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      const input = await screen.findByRole('combobox', { name: 'Search financial departments' });
      await userEvent.type(input, 'Dean');
      expect(input).toHaveValue('Dean');
      expect(screen.getByText('Loading departments…')).toHaveAttribute('role', 'status');
      expect(screen.queryByText(/No matching departments/)).not.toBeInTheDocument();
      finish();
      expect(await screen.findByRole('option', { name: "ADNO001 — Dean's Office" })).toBeInTheDocument();
      expect(screen.queryByRole('option', { name: /CA&ES/ })).not.toBeInTheDocument();
    } finally {
      finish();
      cleanup();
    }
  });

  it('offers retry when departments fail to load', async () => {
    mockStaffingApi();
    let fail = true;
    server.use(http.get('/api/staffinglist/departments', () => fail
      ? new HttpResponse(null, { status: 500 })
      : HttpResponse.json(departments)));
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      await userEvent.click(await screen.findByRole('combobox', { name: 'Search financial departments' }));
      expect(await screen.findByText('Could not load departments.')).toHaveAttribute('role', 'alert');
      fail = false;
      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByRole('option', { name: /ADNO001/ })).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('switches the selection type and keeps employee search after removing the last employee', async () => {
    const { cleanup, router } = await openDepartment();
    server.use(http.get('/api/staffinglist/employees', () => HttpResponse.json([
      { employeeId: '10000001', name: 'Pat Smith' },
    ])));

    try {
      await userEvent.click(screen.getByRole('radio', { name: 'Employees' }));
      await waitFor(() => expect(router.state.location.search).toEqual({}));
      expect(screen.queryByRole('list', { name: 'Selected financial departments' })).not.toBeInTheDocument();
      const input = screen.getByRole('combobox', { name: 'Search employees' });
      expect(screen.getAllByRole('combobox')).toHaveLength(1);
      await userEvent.type(input, 'Smith');
      expect(screen.getByText('Searching employees…')).toHaveAttribute('role', 'status');
      await userEvent.click(await screen.findByRole('option', { name: 'Pat Smith (10000001)' }));
      await waitFor(() => expect(router.state.location.search).toEqual({ employees: '10000001' }));
      const selected = screen.getByRole('list', { name: 'Selected employees' });
      await userEvent.click(within(selected).getByRole('button', { name: /^Remove / }));
      await waitFor(() => expect(router.state.location.search).toEqual({}));
      expect(screen.getByRole('radio', { name: 'Employees' })).toBeChecked();
      expect(input).toHaveFocus();
    } finally {
      cleanup();
    }
  });

  it('does not select stale employee results while the next search is loading', async () => {
    mockStaffingApi();
    server.use(http.get('/api/staffinglist/employees', ({ request }) => {
      const q = new URL(request.url).searchParams.get('q');
      return HttpResponse.json(q === 'Smith'
        ? [{ employeeId: '10000001', name: 'Pat Smith' }]
        : [{ employeeId: '20000002', name: 'Sam Lee' }]);
    }));
    const { cleanup, router } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      await userEvent.click(await screen.findByRole('radio', { name: 'Employees' }));
      const input = screen.getByRole('combobox', { name: 'Search employees' });
      await userEvent.type(input, 'Smith');
      await screen.findByRole('option', { name: 'Pat Smith (10000001)' });
      await userEvent.clear(input);
      await userEvent.type(input, 'Lee');
      expect(screen.queryByRole('option', { name: /Pat Smith/ })).not.toBeInTheDocument();
      await userEvent.keyboard('{ArrowDown}{Enter}');
      expect(router.state.location.search).toEqual({});
      expect(await screen.findByRole('option', { name: 'Sam Lee (20000002)' })).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('asks for 3 characters before searching employees', async () => {
    mockStaffingApi();
    let searches = 0;
    server.use(
      http.get('/api/staffinglist/employees', () => {
        searches += 1;
        return HttpResponse.json([]);
      })
    );
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      await userEvent.click(await screen.findByRole('radio', { name: 'Employees' }));
      await userEvent.type(screen.getByPlaceholderText('Search by name or employee ID…'), 'sm');

      expect(await screen.findByText('Type at least 3 characters')).toBeInTheDocument();
      expect(searches).toBe(0);
    } finally {
      cleanup();
    }
  });

  it('starts the employee search over when the picker reopens', async () => {
    mockStaffingApi();
    server.use(
      http.get('/api/staffinglist/employees', () =>
        HttpResponse.json([{ employeeId: '10000001', name: 'Pat Smith' }])
      )
    );
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      await userEvent.click(await screen.findByRole('radio', { name: 'Employees' }));
      await userEvent.type(screen.getByPlaceholderText('Search by name or employee ID…'), 'smi');
      expect(await screen.findByText('Pat Smith (10000001)')).toBeInTheDocument();

      await userEvent.keyboard('{Escape}');
      await userEvent.click(screen.getByRole('combobox', { name: 'Search employees' }));

      expect(screen.getByPlaceholderText('Search by name or employee ID…')).toHaveValue('');
      expect(await screen.findByText('Type at least 3 characters')).toBeInTheDocument();
      expect(screen.queryByText('Pat Smith (10000001)')).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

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

  it('shows one row per position in a captioned table', async () => {
    const bodies = mockStaffingApi();
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

    try {
      const table = await screen.findByRole('table', { name: 'Staffing list positions' });
      expect(bodies).toEqual([{ financialDepartments: ['ADNO001'] }]);
      expect(screen.queryByText(/as of/)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Export list' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Export fund totals' })).not.toBeInTheDocument();
      expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
        'Employee & position',
        'Funds',
        'FTE',
        'Monthly',
        'Annual salary',
        'CBR',
        'Total cost',
      ]);
      const smith = positionRow('Smith,Pat');
      expect(smith).toHaveTextContent('Analyst · 007920 · Position 40000001 · ID 10000001');
      expect(smith).not.toHaveTextContent('13U02');
      expect(smith).toHaveTextContent('1 fund');
      expect(smith).not.toHaveTextContent('lines');
      expect(smith).toHaveTextContent('1.00');
      expect(smith).toHaveTextContent('$180,000.00');
      expect(within(smith).getByText('50%')).toBeInTheDocument();
      expect(disclosure('Smith,Pat')).toHaveAttribute('aria-expanded', 'false');
    } finally {
      cleanup();
    }
  });

  it('hides positions with no lines in the selected departments', async () => {
    mockStaffingApi();
    server.use(
      http.post('/api/staffinglist/query', () =>
        HttpResponse.json([
          ...departmentLines,
          staffingLine({ accountCode: 'D', inSelection: false, positionNumber: '40000009' }),
        ])
      )
    );
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

    try {
      await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });
      expect(screen.getAllByRole('button', { name: 'Show funding for Smith,Pat' })).toHaveLength(1);
      expect(screen.queryByText('Position 40000009', { exact: false })).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('summarizes the whole result in one strip', async () => {
    const { cleanup } = await openDepartment();

    try {
      const strip = screen.getByRole('region', { name: 'Summary' });
      expect(within(strip).getByText('Positions').nextElementSibling).toHaveTextContent('2');
      expect(within(strip).getByText('Total FTE').nextElementSibling).toHaveTextContent('2.00');
      expect(within(strip).getByText('Total cost').nextElementSibling).toHaveTextContent('$270,000');
      expect(within(strip).getByText('CBR')).toBeInTheDocument();
      expect(strip).not.toHaveTextContent(/people|Appointment FTE|Before benefits/);
    } finally {
      cleanup();
    }
  });

  it('keeps fund totals in the funding comparison tab instead of beside the personnel table', async () => {
    const { cleanup } = await openDepartment();
    mockAppropriations([]);

    try {
      expect(screen.getByRole('table', { name: 'Staffing list positions' })).toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Totals by fund' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Totals by fund' })).not.toBeInTheDocument();

      await userEvent.click(fundingTab());
      await screen.findByRole('table', { name: 'Funding comparison by fund' });

      expect(fundingRow('13U00')).toHaveTextContent('$0$198,000$198,000$0-$198,000');
      expect(fundingRow('13U02')).toBeNull();

      await userEvent.click(screen.getByRole('tab', { name: 'Personnel commitments' }));
      expect(screen.getByRole('table', { name: 'Staffing list positions' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Totals by fund' })).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('marks people funded elsewhere and counts those lines with the switch', async () => {
    const { cleanup } = await openDepartment();

    try {
      expect(positionRow('Smith,Pat')).toHaveTextContent('Also funded elsewhere');

      const table = await openEditor('Smith,Pat');
      expect(within(table).queryByText('Other Unit')).not.toBeInTheDocument();
      expect(
        within(table).getByRole('rowheader', { name: /Outside these departments/ }).closest('tr')
      ).toHaveTextContent('40%$72,000.0040%$72,000.00');
      expect(within(table).getByText('Distribution total').closest('tr')).toHaveTextContent('100%');

      await userEvent.click(
        screen.getByRole('checkbox', {
          name: 'Include lines paid from funds outside these departments',
        })
      );
      expect(within(table).getByText('Other Unit')).toBeInTheDocument();
      expect(within(table).getByText('Outside')).toBeInTheDocument();
      expect(
        within(table).queryByRole('rowheader', { name: /Outside these departments/ })
      ).not.toBeInTheDocument();
      expect(positionRow('Smith,Pat')).toHaveTextContent('13U00, 13U02');
      expect(
        within(table).getByRole('cell', { name: /^13U02/ }).closest('tr')
      ).toHaveTextContent('$72,000.00');
    } finally {
      cleanup();
    }
  });

  it('opens the employee lookup from "All funding for this person"', async () => {
    const { cleanup, router } = await openDepartment();

    try {
      const table = await openEditor('Smith,Pat');
      await userEvent.click(
        within(table.closest('td') as HTMLElement).getByRole('button', {
          name: 'All funding for this person',
        })
      );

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
      await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });
      expect(bodies).toEqual([{ employeeIds: ['10000001'] }]);
      const table = await openEditor('Smith,Pat');
      expect(
        within(table).getByRole('cell', { name: /^13U02/ }).closest('tr')
      ).toHaveTextContent('$72,000.00');
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('keeps only one position open at a time', async () => {
    const { cleanup } = await openDepartment();

    try {
      await openEditor('Smith,Pat');
      await openEditor('Lee,Sam');

      expect(disclosure('Lee,Sam')).toHaveAttribute('aria-expanded', 'true');
      expect(disclosure('Smith,Pat')).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('table', { name: 'Funding for Smith,Pat' })).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('filters by text', async () => {
    const { cleanup } = await openDepartment();

    try {
      await userEvent.type(
        screen.getByRole('textbox', { name: 'Filter by name, employee ID, title or job code' }),
        'lee'
      );
      expect(screen.queryByRole('button', { name: 'Show funding for Smith,Pat' })).not.toBeInTheDocument();
      expect(disclosure('Lee,Sam')).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  describe('what-if', () => {
    const smithInside = '10000001|40000001|A|';

    it('recomputes the line and header and carries edits into funding comparison', async () => {
      const { cleanup } = await openDepartment();
      mockAppropriations([]);

      try {
        const table = await openEditor('Smith,Pat');
        await setPercent(table, '13U00', '40');

        const line = within(table)
          .getByRole('spinbutton', { name: 'What-if % for 13U00' })
          .closest('tr');
        expect(line).toHaveTextContent('$108,000.00');
        expect(line).toHaveTextContent('$72,000.00');
        expect(screen.getByText('1 what-if change · 1 position')).toBeInTheDocument();
        expect(positionRow('Smith,Pat')).toHaveTextContent('Edited');

        await userEvent.click(fundingTab());
        await screen.findByRole('table', { name: 'Funding comparison by fund' });
        expect(fundingRow('13U00')).toHaveTextContent('$198,000$162,000-$36,000');
      } finally {
        cleanup();
      }
    });

    it('shows one editable line per fund, whatever the rest of the chart string', async () => {
      mockStaffingApi();
      server.use(
        http.post('/api/staffinglist/query', () =>
          HttpResponse.json([
            staffingLine({ accountCode: 'A', activity: '202037', distributionPercent: 30 }),
            staffingLine({ accountCode: 'B', activity: '900095', distributionPercent: 30 }),
            staffingLine({ accountCode: 'C', distributionPercent: 40, fundCode: '13U02' }),
          ])
        )
      );
      const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

      try {
        await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });
        expect(positionRow('Smith,Pat')).toHaveTextContent('2 funds');

        const table = await openEditor('Smith,Pat');
        const inputs = within(table).getAllByRole('spinbutton', { name: 'What-if % for 13U00' });
        expect(inputs).toHaveLength(1);
        expect(inputs[0]).toHaveValue(60);
        expect(inputs[0].closest('tr')).toHaveTextContent('202037, 900095');

        await setPercent(table, '13U00', '40');
        expect(
          within(table.closest('td') as HTMLElement).getByText(
            'Distribution is 80%, but payroll needs exactly 100%.'
          )
        ).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('validates that the distribution adds up to 100%', async () => {
      const { cleanup } = await openDepartment();

      try {
        const table = await openEditor('Smith,Pat');
        const cell = table.closest('td') as HTMLElement;
        expect(within(cell).getByText('✓ Distribution is 100%')).toBeInTheDocument();

        await setPercent(table, '13U00', '40');

        expect(
          within(cell).getByText('Distribution is 80%, but payroll needs exactly 100%.')
        ).toBeInTheDocument();
        expect(within(table).getByText('Distribution total').closest('tr')).toHaveTextContent('80%');
      } finally {
        cleanup();
      }
    });

    it('shows pay with no known split as unknown and marks funding comparison totals partial', async () => {
      mockStaffingApi();
      mockAppropriations([]);
      server.use(
        http.post('/api/staffinglist/query', () =>
          HttpResponse.json([
            ...departmentLines,
            staffingLine({
              accountCode: 'D',
              earnCode: 'NNC',
              earnCodeShare: null,
              earnCodeStatus: 'Unsplit',
              employeeId: '30000003',
              name: 'Ng,Kai',
              positionNumber: '40000003',
            }),
          ])
        )
      );
      const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

      try {
        await screen.findByRole('button', { name: 'Show funding for Ng,Kai' });
        expect(positionRow('Ng,Kai')).toHaveTextContent('$180,000.00');

        const table = await openEditor('Ng,Kai');
        expect(
          within(table).getByText('Unknown, UCP-310 unavailable').closest('tr')
        ).toHaveTextContent('13U00');
        const total = within(table).getByText('Distribution total').closest('tr') as HTMLElement;
        expect(total).not.toHaveTextContent('0%');
        expect(total).toHaveTextContent('Unknown');

        await userEvent.click(fundingTab());
        expect(
          await screen.findByText(
            "These totals are partial. 1 position's pay can't be split across funds because its UCP-310 is unavailable."
          )
        ).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('adds a funding line and removes it', async () => {
      const { cleanup } = await openDepartment();

      try {
        const table = await openEditor('Smith,Pat');
        const cell = table.closest('td') as HTMLElement;
        await userEvent.click(within(cell).getByRole('button', { name: 'Add funding line' }));
        await userEvent.type(within(cell).getByRole('combobox', { name: 'Fund' }), '75172');
        await userEvent.type(within(cell).getByRole('spinbutton', { name: 'Percent of pay' }), '20');
        await userEvent.click(within(cell).getByRole('button', { name: 'Add' }));

        expect(
          within(table).getByRole('spinbutton', { name: 'What-if % for added 75172' }).closest('tr')
        ).toHaveTextContent('$36,000.00');

        await userEvent.click(within(cell).getByRole('button', { name: 'Remove 75172' }));
        expect(
          within(table).queryByRole('spinbutton', { name: 'What-if % for added 75172' })
        ).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('does not add a fund the position already has', async () => {
      const { cleanup } = await openDepartment();

      try {
        const table = await openEditor('Smith,Pat');
        const cell = table.closest('td') as HTMLElement;
        await userEvent.click(within(cell).getByRole('button', { name: 'Add funding line' }));
        await userEvent.type(within(cell).getByRole('combobox', { name: 'Fund' }), '13u00');
        await userEvent.type(within(cell).getByRole('spinbutton', { name: 'Percent of pay' }), '20');

        expect(within(cell).getByRole('button', { name: 'Add' })).toBeDisabled();
        expect(
          within(cell).getByText('13U00 is already on this position. Change its what-if % instead.')
        ).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('filters to edited positions', async () => {
      const { cleanup } = await openDepartment();

      try {
        const table = await openEditor('Smith,Pat');
        await setPercent(table, '13U00', '40');

        const pill = screen.getByRole('button', { name: 'Edited' });
        expect(pill).toHaveAttribute('aria-pressed', 'false');
        await userEvent.click(pill);

        expect(pill).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByRole('button', { name: 'Show funding for Lee,Sam' })).not.toBeInTheDocument();
        expect(disclosure('Smith,Pat')).toBeInTheDocument();
        expect(screen.getByText('1 of 2 positions')).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('filters to positions that are not at 100%', async () => {
      const { cleanup } = await openDepartment();

      try {
        const table = await openEditor('Smith,Pat');
        await setPercent(table, '13U00', '40');

        expect(screen.queryByRole('combobox', { name: 'Sort' })).not.toBeInTheDocument();

        const pill = screen.getByRole('button', { name: 'Not at 100%' });
        expect(pill).toHaveAttribute('aria-pressed', 'false');
        await userEvent.click(pill);

        expect(pill).toHaveAttribute('aria-pressed', 'true');
        expect(screen.queryByRole('button', { name: 'Show funding for Lee,Sam' })).not.toBeInTheDocument();
        expect(disclosure('Smith,Pat')).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('resets one position', async () => {
      const { cleanup } = await openDepartment();

      try {
        const table = await openEditor('Smith,Pat');
        await setPercent(table, '13U00', '40');
        await userEvent.click(
          within(table.closest('td') as HTMLElement).getByRole('button', { name: 'Revert this position' })
        );

        expect(within(table).getByRole('spinbutton', { name: 'What-if % for 13U00' })).toHaveValue(60);
        expect(screen.queryByText(/what-if change/)).not.toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('saves each edit once, when you leave the box', async () => {
      const { cleanup } = await openDepartment();
      const puts = mockWhatIf();

      try {
        const table = await openEditor('Smith,Pat');
        await setPercent(table, '13U00', '45');

        await waitFor(() => expect(puts).toEqual([{ added: [], percents: { [smithInside]: 45 } }]));
      } finally {
        cleanup();
      }
    });

    it('saves edits one at a time, in order', async () => {
      const { cleanup } = await openDepartment();
      const finished: unknown[] = [];
      let first = true;
      server.use(
        http.put('/api/staffinglist/what-if', async ({ request }) => {
          const body = await request.json();
          if (first) {
            first = false;
            await delay(200);
          }
          finished.push(body);
          return new HttpResponse(null, { status: 204 });
        })
      );

      try {
        const table = await openEditor('Smith,Pat');
        await setPercent(table, '13U00', '45');
        await setPercent(table, '13U00', '50');

        await waitFor(() => expect(finished).toHaveLength(2));
        expect(finished.at(-1)).toEqual({ added: [], percents: { [smithInside]: 50 } });
      } finally {
        cleanup();
      }
    });

    it('keeps edits after leaving the page and coming back', async () => {
      const { cleanup, router } = await openDepartment();
      let stored: unknown;
      server.use(
        http.get('/api/staffinglist/what-if', () =>
          stored === undefined ? new HttpResponse(null, { status: 204 }) : HttpResponse.json(stored)
        ),
        http.put('/api/staffinglist/what-if', async ({ request }) => {
          stored = await request.json();
          return new HttpResponse(null, { status: 204 });
        })
      );

      try {
        await setPercent(await openEditor('Smith,Pat'), '13U00', '45');
        await waitFor(() => expect(stored).toEqual({ added: [], percents: { [smithInside]: 45 } }));

        await router.navigate({ to: '/help' });
        await screen.findByRole('heading', { level: 1, name: 'Help' });
        await router.navigate({ href: '/reports/staffing-list?depts=ADNO001' });
        await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });

        const table = await openEditor('Smith,Pat');
        expect(within(table).getByRole('spinbutton', { name: 'What-if % for 13U00' })).toHaveValue(45);
      } finally {
        cleanup();
      }
    });

    it('restores the saved what-if and drops only stale edits on shown positions', async () => {
      mockStaffingApi();
      const puts = mockWhatIf({
        added: [],
        percents: { '10000001|40000001|Z|': 5, '99|99|Z|': 7, [smithInside]: 40 },
      });
      const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

      try {
        await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });
        const table = await openEditor('Smith,Pat');
        expect(within(table).getByRole('spinbutton', { name: 'What-if % for 13U00' })).toHaveValue(40);
        expect(
          screen.getByText('1 what-if change no longer matches current funding and was removed.')
        ).toBeInTheDocument();
        await waitFor(() =>
          expect(puts.at(-1)).toEqual({ added: [], percents: { '99|99|Z|': 7, [smithInside]: 40 } })
        );
      } finally {
        cleanup();
      }
    });

    it('says when the what-if cannot be loaded', async () => {
      mockStaffingApi();
      server.use(
        http.get('/api/staffinglist/what-if', () => new HttpResponse(null, { status: 500 }))
      );
      const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

      try {
        expect(await screen.findByRole('alert')).toHaveTextContent(
          'We could not load the staffing list.'
        );
      } finally {
        cleanup();
      }
    });

    it('says when an edit cannot be saved', async () => {
      const { cleanup } = await openDepartment();
      server.use(
        http.put('/api/staffinglist/what-if', () => new HttpResponse(null, { status: 500 }))
      );

      try {
        const table = await openEditor('Smith,Pat');
        await setPercent(table, '13U00', '40');
        await userEvent.tab();

        expect(await screen.findByText('Your what-if changes could not be saved.')).toBeInTheDocument();
      } finally {
        cleanup();
      }
    });

    it('reverts all shown positions and keeps what-if saved for others', async () => {
      mockStaffingApi();
      const puts = mockWhatIf({ added: [], percents: { '99|99|Z|': 7, [smithInside]: 40 } });
      const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

      try {
        await userEvent.click(await screen.findByRole('button', { name: 'Revert all' }));

        const table = await openEditor('Smith,Pat');
        expect(within(table).getByRole('spinbutton', { name: 'What-if % for 13U00' })).toHaveValue(60);
        expect(screen.queryByText(/what-if change/)).not.toBeInTheDocument();
        await waitFor(() => expect(puts.at(-1)).toEqual({ added: [], percents: { '99|99|Z|': 7 } }));
      } finally {
        cleanup();
      }
    });

    it('rounds the prefilled what-if % to two decimals', async () => {
      mockStaffingApi();
      server.use(
        http.post('/api/staffinglist/query', () =>
          HttpResponse.json([staffingLine({ distributionPercent: 100, earnCodeShare: 0.07 })])
        )
      );
      const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list?depts=ADNO001' });

      try {
        await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });
        const table = await openEditor('Smith,Pat');
        expect(
          (within(table).getByRole('spinbutton', { name: 'What-if % for 13U00' }) as HTMLInputElement)
            .value
        ).toBe('7');
      } finally {
        cleanup();
      }
    });

    it('shows only the title in the header', async () => {
      const { cleanup } = await openDepartment();

      try {
        expect(screen.queryByText(/Everyone funded|private draft/)).not.toBeInTheDocument();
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

const glRow = (fund: string, fundDesc: string, endingBalance: number) => ({
  assets: 0,
  endingBalance,
  expenses: 0,
  fund,
  fundDesc,
  liabilities: 0,
  netPosition: 0,
  periodName: 'Nov-26',
  revenue: 0,
});

const NEWEST_FIRST = [
  { code: 'Nov-26', name: 'Nov-26' },
  { code: 'Oct-26', name: 'Oct-26' },
];

/** Serves GL periods and balances and records each balances query. */
const mockAppropriations = (rows: ReturnType<typeof glRow>[] | 'error', periods = NEWEST_FIRST) => {
  const bodies: unknown[] = [];
  server.use(
    http.post('/api/departmentbalances/options', () => HttpResponse.json(periods)),
    http.post('/api/departmentbalances/query', async ({ request }) => {
      bodies.push(await request.json());
      return rows === 'error' ? new HttpResponse(null, { status: 500 }) : HttpResponse.json(rows);
    })
  );
  return bodies;
};

const fundingTab = () => screen.getByRole('tab', { name: 'Funding comparison' });
const fundingTable = () => screen.getByRole('table', { name: 'Funding comparison by fund' });
const fundingRow = (code: string) =>
  within(fundingTable())
    .queryByRole('rowheader', { name: new RegExp(`^${code}`) })
    ?.closest('tr') ?? null;
const fundingStrip = () => screen.getByRole('region', { name: 'Funding summary' });
const stripValue = (label: string) =>
  within(fundingStrip()).getByText(label).nextElementSibling as HTMLElement;

const openFunding = async (
  rows: Parameters<typeof mockAppropriations>[0],
  periods?: typeof NEWEST_FIRST
) => {
  const route = await openDepartment();
  const bodies = mockAppropriations(rows, periods);
  await userEvent.click(fundingTab());
  return { ...route, bodies };
};

/** Serves department lines with per-test overrides; Lee is the third line. */
const serveLines = (lines: ReturnType<typeof staffingLine>[]) =>
  server.use(http.post('/api/staffinglist/query', () => HttpResponse.json(lines)));

const openFiltered = async (query: string, lines = departmentLines) => {
  mockStaffingApi();
  serveLines(lines);
  const route = renderRoute({ initialPath: `/reports/staffing-list?depts=ADNO001&${query}` });
  await screen.findByText(/of \d+ positions|No funding lines match these filters/);
  return route;
};

const withLeeActivity = () =>
  departmentLines.map((l) => (l.employeeId === '20000002' ? { ...l, activity: '202037' } : l));

describe('staffing list filters', () => {
  it('shows funding filters after a department or employee is selected', async () => {
    mockStaffingApi();
    const { cleanup } = renderRoute({ initialPath: '/reports/staffing-list' });

    try {
      const input = await screen.findByRole('combobox', { name: 'Search financial departments' });
      expect(screen.queryByRole('group', { name: 'Filter funding lines' })).not.toBeInTheDocument();
      await userEvent.type(input, 'Dean');
      await userEvent.click(await screen.findByRole('option', { name: "ADNO001 — Dean's Office" }));
      const filters = await screen.findByRole('group', { name: 'Filter funding lines' });
      expect(within(filters).getByRole('combobox', { name: 'Activity' })).toBeInTheDocument();
      expect(within(filters).getByRole('combobox', { name: 'Fund' })).toBeInTheDocument();
      expect(within(filters).getByRole('combobox', { name: 'Project' })).toBeInTheDocument();
      expect(input.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      await userEvent.click(screen.getByRole('radio', { name: 'Employees' }));
      await waitFor(() => expect(screen.queryByRole('group', { name: 'Filter funding lines' })).not.toBeInTheDocument());
      expect(screen.getAllByRole('combobox')).toHaveLength(1);
    } finally {
      cleanup();
    }
  });

  it('narrows lines by activity from the URL', async () => {
    const { cleanup } = await openFiltered('activities=202037', withLeeActivity());
    mockAppropriations([]);

    try {
      expect(screen.getByRole('button', { name: 'Show funding for Lee,Sam' })).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Show funding for Smith,Pat' })
      ).not.toBeInTheDocument();
      await userEvent.click(fundingTab());
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      expect(fundingRow('13U00')).toHaveTextContent('$90,000$90,000');
    } finally {
      cleanup();
    }
  });

  it('writes picked funds to the URL', async () => {
    const { cleanup, router } = await openFiltered('outside=true');

    try {
      await userEvent.click(screen.getByText('Any fund'));
      await userEvent.click(await screen.findByRole('option', { name: /13U02 - Other Core/ }));

      await waitFor(() => {
        expect(router.state.location.search).toMatchObject({ funds: '13U02' });
      });
    } finally {
      cleanup();
    }
  });

  it('keeps filters when the outside switch changes', async () => {
    const { cleanup, router } = await openFiltered('funds=13U00');

    try {
      await userEvent.click(
        screen.getByRole('checkbox', {
          name: 'Include lines paid from funds outside these departments',
        })
      );

      await waitFor(() => {
        expect(router.state.location.search).toEqual({
          depts: 'ADNO001',
          funds: '13U00',
          outside: true,
        });
      });
    } finally {
      cleanup();
    }
  });

  it('rolls hidden lines into "Not in this view"', async () => {
    const { cleanup } = await openFiltered('outside=true&funds=13U00');

    try {
      const table = await openEditor('Smith,Pat');
      expect(
        within(table).getByRole('rowheader', { name: /Not in this view/ }).closest('tr')
      ).toHaveTextContent('40%$72,000.0040%$72,000.00');
      expect(within(table).getByText('Distribution total').closest('tr')).toHaveTextContent('100%');
    } finally {
      cleanup();
    }
  });

  it('says when no lines match the filters', async () => {
    const { cleanup } = await openFiltered('activities=000000');

    try {
      expect(screen.getByText('No funding lines match these filters.')).toBeInTheDocument();
      expect(screen.queryByRole('table', { name: 'Staffing list positions' })).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });
});

describe('staffing list funding comparison', () => {
  it('opens from a tab without changing the URL', async () => {
    const { cleanup, router } = await openFunding([]);

    try {
      expect(fundingTab()).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Personnel commitments' })).toHaveAttribute(
        'aria-selected',
        'false'
      );
      expect(router.state.location.search).toEqual({ depts: 'ADNO001' });
    } finally {
      cleanup();
    }
  });

  it('stays on the tab and follows the departments when they change', async () => {
    const { bodies, cleanup, router } = await openFunding([glRow('13U00', 'Core', 250_000)]);

    try {
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      await router.navigate({ href: '/reports/staffing-list?depts=ADNO001,ADNO002' });

      await waitFor(() => {
        expect(bodies.at(-1)).toMatchObject({ financialDepartments: ['ADNO001', 'ADNO002'] });
      });
      expect(fundingTab()).toHaveAttribute('aria-selected', 'true');
    } finally {
      cleanup();
    }
  });

  it('asks for ongoing appropriations in the newest period for the picked departments', async () => {
    const { bodies, cleanup } = await openFunding([glRow('13U00', 'Core', 250_000)]);

    try {
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      expect(bodies).toEqual([
        {
          accounts: ['775B00', '775B05'],
          dimensions: ['Fund'],
          financialDepartments: ['ADNO001'],
          periodName: 'Nov-26',
        },
      ]);
      expect(screen.getByText(/as of Nov-26/)).toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('compares appropriations with what-if cost per fund', async () => {
    const { cleanup } = await openFunding([
      glRow('13U00', 'Core', 250_000),
      glRow('13U20', 'ICR', 40_000),
    ]);

    try {
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      expect(
        within(fundingTable())
          .getAllByRole('columnheader')
          .map((h) => h.textContent)
      ).toEqual([
        'Fund',
        'Appropriations ongoing',
        'Current',
        'What-if',
        'Change in cost',
        'Staffing balance',
      ]);
      expect(fundingRow('13U00')).toHaveTextContent('$250,000$198,000$198,000$0$52,000');
      expect(fundingRow('13U20')).toHaveTextContent('$40,000$0$0$0$40,000');
      expect(fundingRow('13U02')).toBeNull();
      expect(screen.getByRole('tabpanel', { name: 'Funding comparison' })).not.toHaveTextContent(
        /net position/i
      );
    } finally {
      cleanup();
    }
  });

  it('shows staffing balances below zero in red and counts funds over', async () => {
    const { cleanup } = await openFunding([
      glRow('13U00', 'Core', 150_000),
      glRow('13U20', 'ICR', 40_000),
    ]);

    try {
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      expect(within(fundingRow('13U00') as HTMLElement).getByText('-$48,000')).toHaveClass(
        'text-error'
      );
      expect(
        within(fundingRow('13U20') as HTMLElement)
          .getAllByText('$40,000')
          .some((el) => el.classList.contains('text-error'))
      ).toBe(false);
      expect(stripValue('Staffing balance')).toHaveTextContent('-$8,000');
      expect(within(fundingStrip()).getByText('-$8,000')).toHaveClass('text-error');
      expect(stripValue('Funds over')).toHaveTextContent('1 of 2');
      expect(stripValue('Personnel commitments')).toHaveTextContent('$198,000');
    } finally {
      cleanup();
    }
  });

  it('asks for appropriations with the same filters', async () => {
    const bodies = mockAppropriations([glRow('13U00', 'Core', 250_000)]);
    const { cleanup } = await openFiltered(
      'activities=202037&funds=13U00&projects=K30ABC',
      withLeeActivity().map((l) => ({ ...l, projectId: 'K30ABC' }))
    );

    try {
      await userEvent.click(fundingTab());
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      expect(bodies.at(-1)).toMatchObject({
        activities: ['202037'],
        funds: ['13U00'],
        projects: ['K30ABC'],
      });
    } finally {
      cleanup();
    }
  });

  it('compares only filtered funds', async () => {
    mockAppropriations([glRow('13U00', 'Core', 250_000)]);
    const { cleanup } = await openFiltered('funds=13U00', [
      ...departmentLines,
      staffingLine({
        accountCode: 'E',
        employeeId: '20000002',
        fundCode: '19900',
        fundDescription: 'Gifts',
        monthlyRate: 5000,
        name: 'Lee,Sam',
        positionNumber: '40000003',
      }),
    ]);

    try {
      await userEvent.click(fundingTab());
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      expect(fundingRow('13U00')).not.toBeNull();
      expect(fundingRow('19900')).toBeNull();
    } finally {
      cleanup();
    }
  });

  it('stays on the tab when the outside switch changes', async () => {
    const { cleanup, router } = await openFunding([glRow('13U00', 'Core', 250_000)]);

    try {
      await screen.findByRole('table', { name: 'Funding comparison by fund' });
      await userEvent.click(
        screen.getByRole('checkbox', {
          name: 'Include lines paid from funds outside these departments',
        })
      );

      await waitFor(() => {
        expect(router.state.location.search).toEqual({ depts: 'ADNO001', outside: true });
      });
      expect(fundingTab()).toHaveAttribute('aria-selected', 'true');
      expect(fundingRow('13U02')).toBeNull();
    } finally {
      cleanup();
    }
  });

  it('hides the tabs when picking by employee', async () => {
    mockStaffingApi();
    const { cleanup } = renderRoute({
      initialPath: '/reports/staffing-list?employees=10000001',
    });

    try {
      await screen.findByRole('button', { name: 'Show funding for Smith,Pat' });
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(screen.queryByRole('region', { name: 'Totals by fund' })).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });

  it('says when appropriations cannot be loaded', async () => {
    const { cleanup } = await openFunding('error');

    try {
      expect(
        await screen.findByText('We could not load appropriations. Try again in a moment.')
      ).toHaveAttribute('role', 'alert');
    } finally {
      cleanup();
    }
  });

  it('says when no accounting periods are loaded', async () => {
    const { cleanup } = await openFunding([], []);

    try {
      expect(await screen.findByText('No GL balances are loaded yet.')).toBeInTheDocument();
      expect(screen.queryByText('Loading appropriations…')).not.toBeInTheDocument();
    } finally {
      cleanup();
    }
  });
});

describe('reports index staffing list card', () => {
  it.each([true, false])('follows staffingListEnabled=%s', async (enabled) => {
    server.use(
      http.get('/api/user/me', () => HttpResponse.json(user(['DepartmentViewer']))),
      http.get('/api/system/features', () =>
        HttpResponse.json({ staffingListEnabled: enabled })
      )
    );
    const { cleanup } = renderRoute({ initialPath: '/reports' });

    try {
      await screen.findByRole('link', { name: /GL Balance Review/ });
      await waitFor(() => {
        expect(screen.queryByRole('link', { name: /Staffing List/ }) !== null).toBe(enabled);
      });
    } finally {
      cleanup();
    }
  });
});
