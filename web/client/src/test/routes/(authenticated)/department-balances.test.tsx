import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { downloadExcelCsv } from '@/lib/csv.ts';
import type { DepartmentBalanceRow } from '@/queries/departmentBalances.ts';
import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';

vi.mock('@/lib/csv.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/csv.ts')>();
  return { ...actual, downloadExcelCsv: vi.fn() };
});

beforeEach(() => {
  vi.mocked(downloadExcelCsv).mockClear();
});

const row = (
  project: string,
  projectDesc: string,
  endingBalance: number
): DepartmentBalanceRow => ({
  assets: 0,
  endingBalance,
  expenses: 0,
  liabilities: 0,
  netPosition: endingBalance,
  project,
  projectDesc,
  revenue: 0,
});

function setupHandlers() {
  server.use(
    http.get('/api/user/me', () =>
      HttpResponse.json({
        email: 'admin@example.com',
        employeeId: '1000',
        id: 'user-1',
        kerberos: 'admin',
        name: 'Admin User',
        roles: ['Admin'],
      })
    ),
    http.post('/api/departmentbalances/options', () => HttpResponse.json([])),
    http.post('/api/departmentbalances/query', () =>
      HttpResponse.json([
        row('P1', 'ALPHA', 100),
        row('P2', 'BETA', -300),
        row('P3', 'GAMMA', -50),
      ])
    ),
    http.get('/api/chartstringlabels', () => HttpResponse.json([]))
  );
}

describe('department balances page', () => {
  it('totals and exports only the rows matching the table filter', async () => {
    const user = userEvent.setup();
    setupHandlers();

    const { cleanup } = renderRoute({
      initialPath:
        '/reports/department-balances/?depts=ADNO006&period=Dec-26&fields=Project',
    });

    try {
      await screen.findByText('P2 — BETA');
      expect(screen.getAllByText('-$250.00')).toHaveLength(2);
      expect(screen.queryByText(/Showing \d+ rows?/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Export filtered' })
      ).not.toBeInTheDocument();

      await user.type(screen.getByPlaceholderText('Filter results...'), 'BETA');

      expect(screen.queryByText('-$250.00')).not.toBeInTheDocument();
      expect(screen.getAllByText('-$300.00')).toHaveLength(4);

      await user.click(screen.getByRole('button', { name: 'Export filtered' }));
      const [filtered, filteredName] =
        vi.mocked(downloadExcelCsv).mock.calls[0] ?? [];
      expect(filteredName).toBe('department-balances-Dec-26-filtered.csv');
      expect(String(filtered)).toContain('BETA');
      expect(String(filtered)).not.toContain('ALPHA');

      await user.click(screen.getByRole('button', { name: 'Export' }));
      const [all] = vi.mocked(downloadExcelCsv).mock.calls[1] ?? [];
      expect(String(all)).toContain('ALPHA');
      expect(String(all)).toContain('GAMMA');
    } finally {
      cleanup();
    }
  });
});
