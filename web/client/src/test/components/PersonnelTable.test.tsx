import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { aggregateByPosition } from '@/lib/projectPersonnel.ts';
import { PersonnelTable } from '@/components/project/PersonnelTable.tsx';
import { downloadExcelCsv } from '@/lib/csv.ts';
import { formatDate } from '@/lib/date.ts';
import { createPersonnel as createRecord } from '@/test/fixtures/project.ts';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

const personnelCsvHeader =
  '\ufeffName,Position Number,Position,Job Code,FTE,Project,Task,Dist %,Eff. Date,End Date,Future,Monthly Salary (Distributed),Monthly CBR (Distributed),Monthly Total';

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
  document.body.style.overflow = '';
  document.body.style.paddingRight = '';
});

describe('aggregateByPosition', () => {
  it('groups records by employee + position number', () => {
    const records = [
      createRecord({
        employeeId: '1001',
        positionNumber: '40001234',
        projectId: 'PROJ1',
      }),
      createRecord({
        employeeId: '1001',
        positionNumber: '40001234',
        projectId: 'PROJ2',
      }), // same position, diff project
      createRecord({
        employeeId: '1001',
        positionNumber: '40005678',
        projectId: 'PROJ1',
      }), // diff position
    ];

    const result = aggregateByPosition(records);

    expect(result).toHaveLength(2);
    const pos1 = result.find((p) => p.positionNumber === '40001234');
    const pos2 = result.find((p) => p.positionNumber === '40005678');
    expect(pos1?.distributions).toHaveLength(2);
    expect(pos2?.distributions).toHaveLength(1);
  });

  it('calculates actual salaries using FTE', () => {
    // monthlyRate from API is the 1.0 FTE rate; actual salary = monthlyRate * fte
    const records = [
      createRecord({
        compositeBenefitRate: 0.4,
        distributionPercent: 60,
        fte: 0.5,
        monthlyRate: 4000,
        positionNumber: '40001234',
        projectId: 'PROJ1',
      }),
      createRecord({
        compositeBenefitRate: 0.4,
        distributionPercent: 40,
        fte: 0.5,
        monthlyRate: 4000,
        positionNumber: '40001234',
        projectId: 'PROJ2',
      }),
    ];

    const [position] = aggregateByPosition(records);

    // Position level: actual salary = 4000 * 0.5 = 2000
    expect(position.monthlyRate).toBe(2000);
    expect(position.monthlyFringe).toBe(800); // 2000 * 0.4
    expect(position.monthlyTotal).toBe(2800);

    // Distribution level: actual salary * dist %
    const [dist1, dist2] = position.distributions;
    // 4000 * 0.5 * 60% = 1200
    expect(dist1.monthlyRate).toBe(1200);
    expect(dist1.monthlyFringe).toBeCloseTo(480); // 1200 * 0.4
    expect(dist1.monthlyTotal).toBeCloseTo(1680);
    // 4000 * 0.5 * 40% = 800
    expect(dist2.monthlyRate).toBe(800);
    expect(dist2.monthlyFringe).toBeCloseTo(320); // 800 * 0.4
    expect(dist2.monthlyTotal).toBeCloseTo(1120);
  });

  it('takes position figures from the current entry when a future entry comes first', () => {
    const records = [
      createRecord({ fte: 1, isFuture: true, monthlyRate: 9000 }),
      createRecord({ fte: 0.5, monthlyRate: 4000 }),
    ];

    const [position] = aggregateByPosition(records);

    expect(position.monthlyRate).toBe(2000);
    expect(position.isFutureOnly).toBe(false);
    expect(position.distributions.map((d) => d.record.isFuture)).toEqual([
      false,
      true,
    ]);
  });

  it('applies the earn code share to line salary but not position salary', () => {
    const records = [
      createRecord({
        distributionPercent: 100,
        earnCode: 'REG',
        earnCodeShare: 0.8,
        earnCodeStatus: 'Split',
        fte: 0.5,
        monthlyRate: 10_000,
        projectId: 'PROJ1',
      }),
      createRecord({
        distributionPercent: 50,
        earnCode: 'NNC',
        earnCodeShare: 0.2,
        earnCodeStatus: 'Split',
        fte: 0.5,
        monthlyRate: 10_000,
        projectId: 'PROJ2',
      }),
    ];

    const [position] = aggregateByPosition(records);

    // Position salary is the whole job: 10_000 * 0.5
    expect(position.monthlyRate).toBe(5000);
    // REG line: 10000 * 0.8 * 0.5 * 100%
    expect(position.distributions[0].monthlyRate).toBeCloseTo(4000);
    // NNC line: 10000 * 0.2 * 0.5 * 50%
    expect(position.distributions[1].monthlyRate).toBeCloseTo(500);
  });

  it('treats a missing earn code share as 1', () => {
    const [position] = aggregateByPosition([
      createRecord({ distributionPercent: 50, fte: 1, monthlyRate: 4000 }),
    ]);

    expect(position.distributions[0].monthlyRate).toBe(2000);
  });

  it('merges earn code lines on the same funding entry into one total', () => {
    const records = [
      createRecord({
        compositeBenefitRate: 0.4,
        distributionPercent: 100,
        earnCode: 'REG',
        earnCodeShare: 0.8,
        earnCodeStatus: 'Split',
        fte: 0.5,
        monthlyRate: 10_000,
      }),
      createRecord({
        compositeBenefitRate: 0.4,
        distributionPercent: 50,
        earnCode: 'NNC',
        earnCodeShare: 0.2,
        earnCodeStatus: 'Split',
        fte: 0.5,
        monthlyRate: 10_000,
      }),
    ];

    const [position] = aggregateByPosition(records);

    expect(position.distributions).toHaveLength(1);
    const [dist] = position.distributions;
    // 0.8 * 100% + 0.2 * 50%
    expect(dist.distributionPercent).toBeCloseTo(90);
    // REG 4000 + NNC 500
    expect(dist.monthlyRate).toBeCloseTo(4500);
    expect(dist.monthlyFringe).toBeCloseTo(1800);
    expect(dist.monthlyTotal).toBeCloseTo(6300);
  });

  it('keeps funding entries with different dates or tasks as separate rows', () => {
    const records = [
      createRecord({ earnCode: 'REG', task: 'T1' }),
      createRecord({ earnCode: 'NNC', task: 'T2' }),
      createRecord({
        earnCode: 'REG',
        fundingEffectiveDate: '2026-01-01T00:00:00.000Z',
        task: 'T1',
      }),
      createRecord({ earnCode: 'NNC', isFuture: true, task: 'T1' }),
    ];

    const [position] = aggregateByPosition(records);

    expect(position.distributions).toHaveLength(4);
  });

  it('leaves unsplit pay and distribution inputs unavailable', () => {
    const [position] = aggregateByPosition([
      createRecord({ earnCodeShare: null, earnCodeStatus: 'Unsplit' }),
    ]);

    expect(position.monthlyRate).toBeNull();
    expect(position.distributions[0]).toMatchObject({
      cbrRate: null,
      distributionPercent: null,
      incomplete: true,
      monthlyRate: null,
      salaryAtFte: null,
    });
  });

  it('marks positions with only future entries', () => {
    const [position] = aggregateByPosition([createRecord({ isFuture: true })]);

    expect(position.isFutureOnly).toBe(true);
  });

  it('separates same position number for different employees', () => {
    const records = [
      createRecord({ employeeId: '1001', positionNumber: '40001234' }),
      createRecord({
        employeeId: '1002',
        name: 'Doe, Jane',
        positionNumber: '40001234',
      }),
    ];

    const result = aggregateByPosition(records);

    expect(result).toHaveLength(2);
  });
});

describe('PersonnelTable', () => {
  it('displays name and position in combined format', () => {
    const records = [
      createRecord({ name: 'Smith, John', positionDescription: 'PROF-FY' }),
    ];

    render(<PersonnelTable data={records} />);

    expect(
      screen.getByText('Smith, John (1001) - PROF-FY')
    ).toBeInTheDocument();
  });

  it('displays FTE in expanded job details', async () => {
    const user = userEvent.setup();
    const records = [createRecord({ fte: 0.75 })];

    render(<PersonnelTable data={records} />);
    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    expect(screen.getByText('0.75')).toBeInTheDocument();
  });

  it('shows a tooltip on the FTE header in expanded job details', async () => {
    const user = userEvent.setup();
    render(<PersonnelTable data={[createRecord()]} />);

    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    const fteHeader = within(
      screen.getByRole('columnheader', { name: 'FTE' })
    ).getByText('FTE');
    const fteTrigger = fteHeader.parentElement as HTMLElement;

    expect(fteTrigger).toHaveAttribute('data-tooltip-placement', 'bottom');
    expect(fteTrigger).toHaveAttribute('tabIndex', '0');
    expect(fteHeader).toHaveClass('tooltip-label');

    await user.hover(fteTrigger);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      tooltipDefinitions.fte
    );
  });

  it('displays totals in footer', () => {
    const records = [
      createRecord({
        compositeBenefitRate: 0.4,
        employeeId: '1001',
        monthlyRate: 5000,
        positionNumber: '40001234',
      }), // monthly: 5000, fringe: 2000
      createRecord({
        compositeBenefitRate: 0.4,
        employeeId: '1002',
        monthlyRate: 4000,
        name: 'Doe, Jane',
        positionNumber: '40005678',
      }), // monthly: 4000, fringe: 1600
    ];

    render(<PersonnelTable data={records} />);

    // Total monthly rate: 5000 + 4000 = 9000
    expect(screen.getByText('$9,000.00')).toBeInTheDocument();
    // Total monthly fringe: 2000 + 1600 = 3600
    expect(screen.getByText('$3,600.00')).toBeInTheDocument();
    // Monthly total: 9000 + 3600 = 12600
    expect(screen.getByText('$12,600.00')).toBeInTheDocument();
  });

  it('totals distributed amounts rather than the full position amounts', async () => {
    const user = userEvent.setup();
    render(
      <PersonnelTable
        data={[
          createRecord({ distributionPercent: 40, projectId: 'PROJ1' }),
          createRecord({
            compositeBenefitRate: 0.2,
            distributionPercent: 20,
            projectId: 'PROJ2',
          }),
        ]}
      />
    );

    const footer = screen
      .getByText('Funding Distribution Totals')
      .closest('tr') as HTMLElement;
    expect(footer).toHaveTextContent('$3,000.00');
    expect(footer).toHaveTextContent('$1,000.00');
    expect(footer).toHaveTextContent('$4,000.00');
    expect(
      within(footer).getByRole('rowheader', {
        name: 'Funding Distribution Totals',
      })
    ).toHaveAttribute('scope', 'row');
    expect(within(footer).getAllByRole('cell')).toHaveLength(3);
    expect(within(footer).queryByRole('columnheader')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    expect(screen.getByText('$5,000.00')).toBeInTheDocument();
    expect(footer).toHaveTextContent('$3,000.00');
    expect(footer).toHaveTextContent('$1,000.00');
    expect(footer).toHaveTextContent('$4,000.00');
  });

  it('hides salary for unsplit people and leaves them out of totals with a warning', () => {
    const records = [
      createRecord({
        compositeBenefitRate: 0.4,
        earnCodeShare: 1,
        earnCodeStatus: 'BaseOnly',
        employeeId: '1001',
        monthlyRate: 5000,
        positionNumber: '40001234',
      }),
      createRecord({
        compositeBenefitRate: 0.4,
        earnCodeShare: null,
        earnCodeStatus: 'Unsplit',
        employeeId: '1002',
        monthlyRate: 4000,
        name: 'Doe, Jane',
        positionNumber: '40005678',
      }),
    ];

    render(<PersonnelTable data={records} />);

    // 5000 shows on Smith's row and in the footer; Doe's 4000 shows nowhere.
    expect(screen.getAllByText('$5,000.00')).toHaveLength(2);
    expect(screen.queryByText('$4,000.00')).not.toBeInTheDocument();
    expect(screen.queryByText('$9,000.00')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Funding information is incomplete for 1 person. Totals include known current amounts only.'
      )
    ).toBeInTheDocument();
  });

  it('distinguishes missing benefits from a zero rate on screen and in CSV', () => {
    render(
      <PersonnelTable
        data={[
          createRecord({
            accountCode: '01',
            compositeBenefitRate: null,
            distributionPercent: 60,
          }),
          createRecord({
            accountCode: '02',
            compositeBenefitRate: 0,
            distributionPercent: 40,
          }),
        ]}
      />
    );
    const partial = screen.getByText('60%').closest('tr')!;
    const complete = screen.getByText('40%').closest('tr')!;
    expect(partial).toHaveTextContent('Partial funding');
    expect(partial).toHaveTextContent('$3,000.00');
    expect(partial).not.toHaveTextContent('$0.00');
    expect(complete).toHaveTextContent('$2,000.00');
    expect(complete).toHaveTextContent('$0.00');
    const footer = screen
      .getByText('Funding Distribution Totals')
      .closest('tr')!;
    expect(footer).toHaveTextContent('$5,000.00');
    expect(footer).toHaveTextContent('$0.00');
    expect(screen.getByText(/incomplete for 1 person/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const [header, ...rows] = vi
      .mocked(downloadExcelCsv)
      .mock.calls[0][0].split('\r\n');
    expect(header).toBe(personnelCsvHeader);
    expect(rows).toContainEqual(
      expect.stringMatching(/"3,000\.00",,"3,000\.00"$/)
    );
    expect(rows).toContainEqual(
      expect.stringMatching(/"2,000\.00",0\.00,"2,000\.00"$/)
    );
  });

  it('leaves the footer unknown when no current amounts can be computed', () => {
    render(<PersonnelTable data={[createRecord({ monthlyRate: null })]} />);
    const footer = screen
      .getByText('Funding Distribution Totals')
      .closest('tr')!;
    expect(
      within(footer)
        .getAllByRole('cell')
        .map((cell) => cell.textContent)
    ).toEqual(['—', '—', '—']);
  });

  it('exports no amounts for unsplit people', () => {
    render(
      <PersonnelTable
        data={[
          createRecord({
            earnCodeShare: null,
            earnCodeStatus: 'Unsplit',
            monthlyRate: 4321,
          }),
        ]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    const csv = vi.mocked(downloadExcelCsv).mock.calls[0]?.[0];
    expect(csv).toContain('Smith, John');
    expect(csv).not.toContain('4,321');
    expect(csv).not.toContain('4321');
  });

  it('shows empty state when no data', () => {
    render(<PersonnelTable data={[]} />);
    expect(screen.getByText('No personnel found.')).toBeInTheDocument();
  });

  it('shows ending soon indicator for dates within 3 months', async () => {
    const twoMonthsFromNow = new Date();
    twoMonthsFromNow.setMonth(twoMonthsFromNow.getMonth() + 2);

    const records = [
      createRecord({
        jobEndDate: twoMonthsFromNow.toISOString(),
      }),
    ];

    render(<PersonnelTable data={records} />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    const trigger = screen.getByText(
      formatDate(twoMonthsFromNow.toISOString(), '')
    );
    fireEvent.focus(trigger);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      tooltipDefinitions.endingWithinThreeMonths
    );
  });

  it('shows funding distribution by default and job details when expanded', async () => {
    const user = userEvent.setup();
    const records = [createRecord({ projectDescription: 'Test Project' })];

    render(<PersonnelTable data={records} />);

    expect(screen.getByText('Project')).toBeInTheDocument();
    expect(screen.getByText('Test Project')).toBeInTheDocument();
    expect(screen.queryByText('Job Details')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    expect(screen.getByText('Job Details')).toBeInTheDocument();
    expect(screen.getByText('001234')).toBeInTheDocument();
    expect(screen.getAllByText('$5,000.00')).toHaveLength(3);
  });

  it('shows the Task on internal-project funding entries and a dash otherwise', async () => {
    const user = userEvent.setup();
    const records = [
      createRecord({
        positionNumber: '40001234',
        projectDescription: 'Internal Ops',
        projectId: 'PROJ1',
        projectType: 'Internal',
        task: '441000',
      }),
      createRecord({
        positionNumber: '40001234',
        projectDescription: 'NSF Grant',
        projectId: 'PROJ2',
        projectType: 'Sponsored',
        task: '778100',
      }),
    ];

    render(<PersonnelTable data={records} />);

    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    // Internal project surfaces its task; sponsored project hides it behind a dash.
    expect(screen.getByText('441000')).toBeInTheDocument();
    expect(screen.queryByText('778100')).not.toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows one total row per funding entry with no earn codes', async () => {
    const user = userEvent.setup();
    const records = [
      createRecord({
        earnCode: 'REG',
        earnCodeShare: 0.75,
        earnCodeStatus: 'Split',
        projectDescription: 'Grant A',
      }),
      createRecord({
        earnCode: 'NNC',
        earnCodeShare: 0.25,
        earnCodeStatus: 'Split',
        projectDescription: 'Grant A',
      }),
    ];

    render(<PersonnelTable data={records} />);
    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    expect(screen.getAllByText('Grant A')).toHaveLength(1);
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.queryByText('REG')).not.toBeInTheDocument();
    expect(screen.queryByText('NNC')).not.toBeInTheDocument();
  });

  it('exports one row per funding entry with no earn code column', () => {
    render(
      <PersonnelTable
        data={[
          createRecord({
            earnCode: 'REG',
            earnCodeShare: 0.75,
            earnCodeStatus: 'Split',
          }),
          createRecord({
            earnCode: 'NNC',
            earnCodeShare: 0.25,
            earnCodeStatus: 'Split',
          }),
        ]}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Export' }));

    const csv = vi.mocked(downloadExcelCsv).mock.calls[0]?.[0] ?? '';
    expect(csv).not.toContain('Earn Code');
    expect(csv).not.toContain('NNC');
    expect(csv.match(/Smith, John/g)).toHaveLength(1);
  });

  it('never shows the internal Unsplit status', async () => {
    const user = userEvent.setup();
    render(
      <PersonnelTable
        data={[
          createRecord({ earnCodeShare: null, earnCodeStatus: 'Unsplit' }),
        ]}
      />
    );
    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    expect(document.body).not.toHaveTextContent(/unsplit/i);
    expect(
      screen.getByText('Funding entry info not available')
    ).toBeInTheDocument();
  });

  it('shows a tooltip on the Mo. CBR header', async () => {
    const user = userEvent.setup();
    render(<PersonnelTable data={[createRecord()]} />);

    const label = screen.getByText('Mo. CBR');
    await user.hover(label.parentElement as HTMLElement);

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      tooltipDefinitions.monthlyCbr
    );
  });

  it('shows tooltips in the funding distribution subtable', async () => {
    const user = userEvent.setup();
    render(
      <PersonnelTable
        data={[createRecord({ projectDescription: 'Test Project' })]}
      />
    );

    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );

    const distLabel = screen.getByText('Dist %');
    await user.hover(distLabel.parentElement as HTMLElement);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      tooltipDefinitions.distributionPercent
    );

    await user.unhover(distLabel.parentElement as HTMLElement);

    const cbrLabel = screen.getByText('Mo. Job CBR');
    await user.hover(cbrLabel.parentElement as HTMLElement);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      tooltipDefinitions.monthlyCbr
    );
  });

  it('hides unfilled positions without offering a toggle', () => {
    const records = [
      createRecord({ name: 'Smith, John', positionNumber: '40001234' }),
      createRecord({
        employeeId: '',
        name: '',
        positionDescription: 'STDT 3',
        positionNumber: '40005678',
      }),
    ];

    render(<PersonnelTable data={records} />);

    expect(
      screen.getByText('Smith, John (1001) - PROF-FY')
    ).toBeInTheDocument();
    expect(screen.queryByText(/STDT 3/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /unfilled/i })
    ).not.toBeInTheDocument();
  });

  it('does not show the future toggle when no future entries exist', () => {
    render(<PersonnelTable data={[createRecord()]} />);

    expect(
      screen.queryByRole('button', { name: /future entries/i })
    ).not.toBeInTheDocument();
  });

  it('hides future entries by default and shows them when toggled', async () => {
    const user = userEvent.setup();
    const records = [
      createRecord({ projectDescription: 'Current Project' }),
      createRecord({
        fundingEffectiveDate: '2099-01-01T00:00:00.000Z',
        isFuture: true,
        monthlyRate: 9000,
        projectDescription: 'Future Project',
      }),
    ];

    render(<PersonnelTable data={records} />);

    const toggle = screen.getByRole('button', { name: /show future entries/i });
    expect(toggle).toHaveTextContent('Show future entries (1)');

    await user.click(
      screen.getByRole('button', { name: 'Smith, John (1001) - PROF-FY' })
    );
    expect(screen.getByText('Current Project')).toBeInTheDocument();
    expect(screen.queryByText('Future Project')).not.toBeInTheDocument();

    await user.click(toggle);

    expect(screen.getByText('Future Project')).toBeInTheDocument();
    expect(screen.getByText('Future')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /hide future entries/i })
    ).toBeInTheDocument();
  });

  it('keeps totals on current entries when future entries are shown', async () => {
    const user = userEvent.setup();
    const records = [
      createRecord({ monthlyRate: 5000 }),
      createRecord({
        fundingEffectiveDate: '2099-01-01T00:00:00.000Z',
        isFuture: true,
        monthlyRate: 9000,
      }),
      createRecord({
        employeeId: '1003',
        isFuture: true,
        monthlyRate: 7000,
        name: 'New, Hire',
        positionNumber: '40009999',
      }),
    ];

    render(<PersonnelTable data={records} />);
    await user.click(
      screen.getByRole('button', { name: /show future entries/i })
    );

    expect(screen.getByText(/New, Hire \(1003\)/)).toBeInTheDocument();
    // Footer: only the current 5000 salary and 2000 CBR count.
    const footer = screen
      .getByText('Funding Distribution Totals')
      .closest('tr') as HTMLElement;
    expect(footer).toHaveTextContent('$5,000.00');
    expect(footer).toHaveTextContent('$2,000.00');
    expect(footer).toHaveTextContent('$7,000.00');
  });

  it('renders only filtered data when passed filtered records', () => {
    const allPersonnel = [
      createRecord({
        employeeId: '1001',
        name: 'Adams, Alice',
        positionNumber: '40001111',
        projectId: 'PROJ1',
      }),
      createRecord({
        employeeId: '1002',
        name: 'Baker, Bob',
        positionNumber: '40002222',
        projectId: 'PROJ2',
      }),
    ];

    // Filter to only PROJ1
    const filtered = allPersonnel.filter((p) => p.projectId === 'PROJ1');

    render(<PersonnelTable data={filtered} />);

    expect(
      screen.getByText('Adams, Alice (1001) - PROF-FY')
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Baker, Bob (1002) - PROF-FY')
    ).not.toBeInTheDocument();
  });

  it('shows the filtered export action only when a search filter is active', () => {
    const records = [
      createRecord({
        employeeId: '1001',
        name: 'Adams, Alice',
        positionNumber: '40001111',
        projectDescription: 'Sunny Project',
      }),
      createRecord({
        employeeId: '1002',
        name: 'Baker, Bob',
        positionNumber: '40002222',
        projectDescription: 'Rainy Project',
      }),
    ];

    render(<PersonnelTable data={records} />);

    expect(screen.getByRole('button', { name: 'Export' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Export filtered' })
    ).not.toBeInTheDocument();

    fireEvent.input(
      screen.getByPlaceholderText('Search employees or projects...'),
      {
        target: { value: 'Sunny' },
      }
    );

    expect(
      screen.getByRole('button', { name: 'Export filtered' })
    ).toBeInTheDocument();
  });

  it('exports only filtered personnel when the filtered export button is used', () => {
    const records = [
      createRecord({
        employeeId: '1001',
        fundingEffectiveDate: '2024-07-01',
        name: 'Adams, Alice',
        positionNumber: '40001111',
        projectDescription: 'Sunny Project',
      }),
      createRecord({
        employeeId: '1002',
        name: 'Baker, Bob',
        positionNumber: '40002222',
        projectDescription: 'Rainy Project',
      }),
    ];

    render(<PersonnelTable data={records} />);

    fireEvent.input(
      screen.getByPlaceholderText('Search employees or projects...'),
      {
        target: { value: 'Sunny' },
      }
    );

    fireEvent.click(screen.getByRole('button', { name: 'Export filtered' }));

    expect(downloadExcelCsv).toHaveBeenCalledTimes(1);

    const csv = vi.mocked(downloadExcelCsv).mock.calls[0]?.[0];
    const filename = vi.mocked(downloadExcelCsv).mock.calls[0]?.[1];

    expect(csv.split('\r\n')[0]).toBe(personnelCsvHeader);
    expect(csv).toContain('Adams, Alice');
    expect(csv).toContain('Sunny Project');
    expect(csv).not.toContain('Baker, Bob');
    expect(csv).not.toContain('Rainy Project');
    expect(csv).toContain('07/01/2024');
    expect(filename).toBe('personnel-filtered.csv');
  });
  it.each(['1001', '001234', 'TASK-42'])(
    'searches personnel for %s',
    async (query) => {
      const user = userEvent.setup();
      render(
        <PersonnelTable
          data={[
            createRecord({ projectType: 'Internal', task: 'TASK-42' }),
            createRecord({
              employeeId: '1002',
              jobCode: '009999',
              jobEffectiveDate: '2022-01-01T00:00:00.000Z',
              monthlyRate: 9000,
              name: 'Baker, Bob',
              positionNumber: '40009999',
              projectType: 'Internal',
              task: 'OTHER',
            }),
          ]}
        />
      );
      await user.type(
        screen.getByRole('textbox', { name: 'Search personnel' }),
        query
      );
      expect(
        screen.getByRole('button', { name: /Smith, John/ })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Baker, Bob/ })
      ).not.toBeInTheDocument();
    }
  );

  it.each([
    ['100%', 100],
    ['33.33%', 33.3333],
  ] as const)(
    'searches displayed distribution percentages for %s',
    async (query, distributionPercent) => {
      const user = userEvent.setup();
      render(
        <PersonnelTable
          data={[
            createRecord({ distributionPercent, employeeId: '7001' }),
            createRecord({
              distributionPercent: 50,
              employeeId: '8002',
              monthlyRate: 6000,
              name: 'Baker, Bob',
              positionNumber: '40009999',
            }),
          ]}
        />
      );
      await user.type(
        screen.getByRole('textbox', { name: 'Search personnel' }),
        query
      );
      expect(
        screen.getByRole('button', { name: /Smith, John/ })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Baker, Bob/ })
      ).not.toBeInTheDocument();
    }
  );

  it.each(['Progress 50%', '50%'])(
    'matches project text ending in a percent sign for %s',
    async (query) => {
      const user = userEvent.setup();
      render(
        <PersonnelTable
          data={[
            createRecord({ projectDescription: 'Progress 50%' }),
            createRecord({
              employeeId: '8002',
              name: 'Baker, Bob',
              positionNumber: '40009999',
              projectDescription: 'Other project',
            }),
          ]}
        />
      );
      await user.type(
        screen.getByRole('textbox', { name: 'Search personnel' }),
        query
      );
      expect(
        screen.getByRole('button', { name: /Smith, John/ })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Baker, Bob/ })
      ).not.toBeInTheDocument();
    }
  );

  it('keeps single-digit searches from matching FTE, percentages, dates, or amounts', async () => {
    const user = userEvent.setup();
    render(
      <PersonnelTable
        data={[
          createRecord({ employeeId: '7001', projectId: 'ALPHA' }),
          createRecord({
            employeeId: '8002',
            jobCode: '009999',
            name: 'Baker, Bob',
            positionNumber: '87654322',
            projectId: 'BETA',
          }),
        ]}
      />
    );
    await user.type(
      screen.getByRole('textbox', { name: 'Search personnel' }),
      '1'
    );
    expect(
      screen.getByRole('button', { name: /Smith, John/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Baker, Bob/ })
    ).not.toBeInTheDocument();
  });

  it.each(['5000', formatDate('2020-01-01T00:00:00.000Z', '')])(
    'does not search financial amounts or dates for %s',
    async (query) => {
      const user = userEvent.setup();
      render(<PersonnelTable data={[createRecord()]} />);
      await user.type(
        screen.getByRole('textbox', { name: 'Search personnel' }),
        query
      );
      expect(
        screen.getByText('No matching personnel found.')
      ).toBeInTheDocument();
    }
  );

  it('expands and collapses only filtered positions and preserves hidden expansions', async () => {
    const user = userEvent.setup();
    render(
      <PersonnelTable
        data={[
          createRecord(),
          createRecord({
            employeeId: '1002',
            name: 'Baker, Bob',
            positionNumber: '40009999',
          }),
        ]}
      />
    );
    const search = screen.getByRole('textbox', { name: 'Search personnel' });
    await user.click(screen.getByRole('button', { name: 'Expand all' }));
    expect(screen.getByRole('button', { name: /Smith, John/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    expect(screen.getByRole('button', { name: /Baker, Bob/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await user.type(search, 'Smith');
    await user.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(screen.getByRole('button', { name: /Smith, John/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    await user.clear(search);
    expect(screen.getByRole('button', { name: /Baker, Bob/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await user.click(screen.getByRole('button', { name: /Baker, Bob/ }));
    await user.type(search, 'Baker');
    await user.click(screen.getByRole('button', { name: 'Expand all' }));
    await user.clear(search);
    expect(screen.getByRole('button', { name: /Smith, John/ })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(screen.getByRole('button', { name: /Baker, Bob/ })).toHaveAttribute(
      'aria-expanded',
      'true'
    );
  });

  it('links each expansion button to its own job details and supports keyboard toggling', async () => {
    const user = userEvent.setup();
    render(
      <PersonnelTable
        data={[createRecord(), createRecord({ positionNumber: '40009999' })]}
      />
    );
    const buttons = screen.getAllByRole('button', { name: /Smith, John/ });
    const ids = buttons.map((button) => button.getAttribute('aria-controls'));
    expect(new Set(ids).size).toBe(2);
    expect(document.getElementById(ids[0]!)).not.toBeVisible();
    buttons[0].focus();
    await user.keyboard('{Enter}');
    expect(document.getElementById(ids[0]!)).toBeVisible();
    expect(document.getElementById(ids[1]!)).not.toBeVisible();
    await user.keyboard(' ');
    expect(document.getElementById(ids[0]!)).not.toBeVisible();
  });

  it('sorts by distributed monthly funding numerically and keeps funding rows grouped', async () => {
    const user = userEvent.setup();
    render(
      <PersonnelTable
        data={[
          createRecord({
            distributionPercent: 10,
            monthlyRate: 10_000,
            projectDescription: 'Smith funding',
          }),
          createRecord({
            employeeId: '1002',
            monthlyRate: 2000,
            name: 'Baker, Bob',
            positionNumber: '40009999',
            projectDescription: 'Baker funding',
          }),
        ]}
      />
    );
    const names = () =>
      screen
        .getAllByRole('button', { name: /\(100[12]\)/ })
        .map((button) => button.textContent);
    expect(names()[0]).toContain('Baker');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Sort personnel by' }),
      'monthlyRate'
    );
    expect(names()[0]).toContain('Smith');
    expect(
      within(
        screen.getByRole('button', { name: /Smith/ }).closest('tbody')!
      ).getByText('Smith funding')
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: 'Ascending; switch to descending order',
      })
    );
    expect(
      screen.getByRole('button', {
        name: 'Descending; switch to ascending order',
      })
    ).toHaveTextContent('Descending');
    expect(names()[0]).toContain('Baker');
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Sort personnel by' }),
      'name'
    );
    expect(names()[0]).toContain('Smith');
  });

  it('restores focus and scrolling when the expanded table closes with Escape', async () => {
    const user = userEvent.setup();
    render(<PersonnelTable data={[createRecord()]} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expand table' }));
    const overlay = screen.getByRole('dialog', { name: 'Personnel table' });
    expect(within(overlay).getByRole('table')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    expect(
      screen.getByRole('button', { name: 'Collapse table' })
    ).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(overlay).not.toHaveAttribute('role');
    expect(overlay).not.toHaveAttribute('aria-label');
    expect(screen.getByRole('button', { name: 'Expand table' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });

  it('shows an empty search result without removing the search controls', async () => {
    const user = userEvent.setup();
    render(<PersonnelTable data={[createRecord()]} />);
    await user.type(
      screen.getByRole('textbox', { name: 'Search personnel' }),
      'no match'
    );
    expect(
      screen.getByText('No matching personnel found.')
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Expand all' })).toBeDisabled();
    await user.clear(screen.getByRole('textbox', { name: 'Search personnel' }));
    expect(screen.getByRole('button', { name: /Smith/ })).toBeInTheDocument();
  });

  it('allows future-only personnel to be shown when no current entries exist', async () => {
    const user = userEvent.setup();
    render(<PersonnelTable data={[createRecord({ isFuture: true })]} />);
    await user.click(
      screen.getByRole('button', { name: /Show future entries/ })
    );
    expect(screen.getByRole('button', { name: /Smith/ })).toBeInTheDocument();
    const footer = screen
      .getByText('Funding Distribution Totals')
      .closest('tr')!;
    expect(footer).toHaveTextContent('$0.00');
  });
});
