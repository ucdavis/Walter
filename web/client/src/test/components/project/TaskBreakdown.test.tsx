import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TaskBreakdown } from '@/components/project/TaskBreakdown.tsx';
import { downloadExcelCsv } from '@/lib/csv.ts';
import type { ProjectRecord } from '@/queries/project.ts';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

// The nickname editor has its own tests; keep it hidden here.
vi.mock('@/queries/projectNicknames.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/queries/projectNicknames.ts')>()),
  useCanEditNickname: () => false,
}));

vi.mock('@/lib/csv.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/csv.ts')>();

  return {
    ...actual,
    downloadExcelCsv: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.mocked(downloadExcelCsv).mockClear();
});

const createProject = (
  overrides: Partial<ProjectRecord> = {}
): ProjectRecord => ({
  activityCode: null,
  activityDesc: 'Activity',
  awardCloseDate: null,
  awardEndDate: '2099-12-31',
  awardName: null,
  awardNumber: 'AWD001',
  awardPi: null,
  awardStartDate: '2024-01-01',
  awardStatus: null,
  awardType: null,
  balance: 4000,
  billingCycle: null,
  budget: 10_000,
  commitments: 1000,
  contractAdministrator: null,
  copi: null,
  costShareRequiredBySponsor: null,
  displayName: 'P1: Test Project',
  expenditureCategoryName: null,
  expenses: 5000,
  flowThroughFundsAmount: null,
  flowThroughFundsEndDate: null,
  flowThroughFundsPrimarySponsor: null,
  flowThroughFundsReferenceAwardName: null,
  flowThroughFundsStartDate: null,
  fundCode: 'FUND1',
  fundDesc: 'Federal',
  grantAdministrator: null,
  ownerName: null,
  pa: null,
  pi: 'PI Name',
  pm: null,
  pmEmployeeId: null,
  postReportingPeriod: null,
  ppmBudBal: 4000,
  ppmBudget: 10_000,
  ppmCommitments: 1000,
  ppmExpenses: 5000,
  primarySponsorName: null,
  programCode: 'PROG1',
  programDesc: 'Program',
  projectBurdenCostRate: null,
  projectBurdenScheduleBase: null,
  projectEndDate: null,
  projectFund: null,
  projectName: 'Test Project',
  projectNumber: 'P1',
  projectOwningOrg: 'ORG001',
  projectOwningOrgCode: 'ORG001',
  projectStartDate: null,
  projectStatusCode: 'ACTIVE',
  projectType: 'Sponsored',
  purposeDesc: 'Research',
  sponsorAwardNumber: null,
  taskName: 'Task 1',
  taskNum: 'T001',
  taskStatus: 'Active',
  ...overrides,
});

const search = (value: string) =>
  fireEvent.input(screen.getByPlaceholderText('Search all columns...'), {
    target: { value },
  });

describe('TaskBreakdown', () => {
  it('shows a tooltip for the Commitments table header', async () => {
    const user = userEvent.setup();
    render(
      <TaskBreakdown
        isInternal={false}
        projectNumber="P1"
        records={[createProject()]}
      />
    );

    const commitmentsLabel = screen.getByText('Commitments');
    const commitmentsTrigger = commitmentsLabel.parentElement as HTMLElement;

    expect(commitmentsTrigger).toHaveAttribute(
      'data-tooltip-placement',
      'bottom'
    );
    expect(commitmentsTrigger).toHaveAttribute('tabIndex', '0');
    expect(commitmentsLabel).toHaveClass('tooltip-label');

    await user.hover(commitmentsTrigger);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      tooltipDefinitions.commitment
    );
  });

  it('shows a tooltip for the Balance table header', async () => {
    const user = userEvent.setup();
    render(
      <TaskBreakdown
        isInternal={false}
        projectNumber="P1"
        records={[createProject()]}
      />
    );

    const balanceHeaders = screen.getAllByText('Balance');
    const balanceLabel = balanceHeaders[0];
    const balanceTrigger = balanceLabel.parentElement as HTMLElement;

    expect(balanceTrigger).toHaveAttribute('data-tooltip-placement', 'bottom');
    expect(balanceTrigger).toHaveAttribute('tabIndex', '0');
    expect(balanceLabel).toHaveClass('tooltip-label');

    await user.hover(balanceTrigger);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      tooltipDefinitions.balance
    );
  });

  it('shows a Finjector action beside each internal task', () => {
    render(
      <TaskBreakdown
        isInternal={true}
        projectNumber="P1"
        records={[createProject({ taskNum: 'T001' })]}
      />
    );

    expect(screen.getByText('T001').closest('a')).toBeNull();

    const link = screen.getByRole('link', { name: 'Open in Finjector' });
    expect(link).toHaveAttribute(
      'href',
      'https://finjector.ucdavis.edu/details/P1-T001-ORG001-522201/'
    );
    expect(link).toHaveAttribute('target', '_blank');
    const iconTooltip = link.querySelector('[data-tip="Open in Finjector"]');
    expect(iconTooltip).toHaveClass('tooltip', 'tooltip-bottom');
    expect(iconTooltip?.firstElementChild).toHaveClass(
      'btn',
      'btn-ghost',
      'btn-xs'
    );
    expect(
      screen.getByRole('button', { name: 'Copy chartstring' })
    ).toHaveClass('btn', 'btn-ghost', 'btn-xs');
  });

  it('does not link tasks to Finjector for sponsored projects', () => {
    render(
      <TaskBreakdown
        isInternal={false}
        projectNumber="P1"
        records={[createProject({ taskNum: 'T001' })]}
      />
    );

    expect(
      screen.queryByRole('link', { name: /T001/ })
    ).not.toBeInTheDocument();
    expect(screen.getByText('T001')).toBeInTheDocument();
  });

  it('shows chartstring values in separate columns', () => {
    render(
      <TaskBreakdown
        isInternal={false}
        projectNumber="P1"
        records={[createProject({ activityCode: 'ACT1' })]}
      />
    );

    for (const value of ['ORG001', 'FUND1', 'PROG1', 'ACT1']) {
      expect(screen.getByText(value)).toHaveClass('tooltip-label');
    }

    for (const header of ['Dept', 'Fund', 'Program', 'Activity']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeVisible();
    }
  });

  it('keeps purposes together in the dashboard task row and CSV', () => {
    render(
      <TaskBreakdown
        isInternal={true}
        projectNumber="P1"
        records={[
          createProject({ expenses: 10, purposeCode: '001' }),
          createProject({ expenses: 20, purposeCode: '002' }),
        ]}
      />
    );
    expect(screen.getByText('T001').closest('tr')).toHaveTextContent('$30.00');
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const [header, ...rows] = vi
      .mocked(downloadExcelCsv)
      .mock.calls[0][0].split('\r\n');
    expect(header).not.toContain('Purpose');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain(',30.00,');
  });

  it('shows chartfield details when hovering their table cells', async () => {
    const user = userEvent.setup();
    render(
      <TaskBreakdown
        isInternal={false}
        projectNumber="P1"
        records={[
          createProject({
            activityCode: 'ACT1',
            projectOwningOrg: 'Animal Science Department',
          }),
        ]}
      />
    );

    await user.hover(screen.getByText('ORG001').parentElement as HTMLElement);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Animal Science Department'
    );

    await user.hover(screen.getByText('FUND1').parentElement as HTMLElement);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Federal');
  });

  it('shows the filtered export action only when a search filter is active', () => {
    render(
      <TaskBreakdown
        isInternal={false}
        projectNumber="P1"
        records={[
          createProject({
            activityCode: 'SUN',
            activityDesc: 'Sunny Activity',
            taskName: 'Sunny Task',
            taskNum: 'T001',
          }),
          createProject({
            activityCode: 'RAIN',
            activityDesc: 'Rainy Activity',
            fundCode: 'FUND2',
            programCode: 'PROG2',
            taskName: 'Rainy Task',
            taskNum: 'T002',
          }),
        ]}
      />
    );

    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Export filtered' })
    ).not.toBeInTheDocument();

    fireEvent.input(screen.getByPlaceholderText('Search all columns...'), {
      target: { value: 'SUN' },
    });

    expect(
      screen.getByRole('button', { name: 'Export filtered' })
    ).toBeInTheDocument();
  });

  it('exports only filtered task breakdown rows when the filtered export button is used', () => {
    render(
      <TaskBreakdown
        isInternal={false}
        projectNumber="P1"
        records={[
          createProject({
            activityCode: 'SUN',
            activityDesc: 'Sunny Activity',
            taskName: 'Sunny Task',
            taskNum: 'T001',
          }),
          createProject({
            activityCode: 'RAIN',
            activityDesc: 'Rainy Activity',
            fundCode: 'FUND2',
            programCode: 'PROG2',
            taskName: 'Rainy Task',
            taskNum: 'T002',
          }),
        ]}
      />
    );

    fireEvent.input(screen.getByPlaceholderText('Search all columns...'), {
      target: { value: 'SUN' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Export filtered' }));

    expect(downloadExcelCsv).toHaveBeenCalledTimes(1);

    const csv = vi.mocked(downloadExcelCsv).mock.calls[0]?.[0];
    const filename = vi.mocked(downloadExcelCsv).mock.calls[0]?.[1];

    expect(csv).toContain('Sunny Task');
    expect(csv).toContain('SUN');
    expect(csv).not.toContain('Rainy Task');
    expect(csv).not.toContain('RAIN');
    expect(filename).toBe('task-breakdown-P1-filtered.csv');
  });

  describe('with nicknames', () => {
    const renderWithNicknames = () =>
      render(
        <TaskBreakdown
          isInternal={false}
          projectNumber="P1"
          records={[
            createProject({
              taskName: 'Sunny Task',
              taskNickname: 'Equipment',
              taskNum: 'T001',
            }),
            createProject({
              fundCode: 'FUND2',
              taskName: 'Rainy Task',
              taskNum: 'T002',
            }),
          ]}
        />
      );

    it('shows the task nickname and the official task name only on hover', async () => {
      renderWithNicknames();
      expect(screen.queryByText('Sunny Task')).not.toBeInTheDocument();
      expect(screen.getByText('Rainy Task')).toBeInTheDocument();
      await userEvent.setup().hover(screen.getByText('Equipment'));
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'Sunny Task'
      );
    });

    it('finds a task by nickname and by official name', () => {
      renderWithNicknames();
      search('Equipment');
      expect(screen.getByText('T001')).toBeInTheDocument();
      expect(screen.queryByText('Rainy Task')).not.toBeInTheDocument();
      search('Sunny');
      expect(screen.getByText('Equipment')).toBeInTheDocument();
      expect(screen.queryByText('Rainy Task')).not.toBeInTheDocument();
    });

    it('exports the task nickname beside the official name', () => {
      renderWithNicknames();
      fireEvent.click(screen.getByRole('button', { name: 'Export' }));
      const csv = vi.mocked(downloadExcelCsv).mock.calls[0]?.[0];
      expect(csv).toContain('Task Name,Task Nickname');
      expect(csv).toContain('Sunny Task,Equipment');
    });
  });
});
