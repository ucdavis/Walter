import ExcelJS from 'exceljs';
import { describe, expect, it, vi } from 'vitest';
import {
  buildProjectWorkbook,
  createProjectWorkbookFile,
} from '@/lib/excel/projectWorkbook.ts';
import { summarizeProjectByNumber } from '@/lib/projectSummary.ts';
import type { PersonnelRecord } from '@/queries/personnel.ts';
import { createPersonnel, createProject } from '@/test/fixtures/project.ts';

const entry = (overrides: Partial<PersonnelRecord> = {}) =>
  createPersonnel({
    employeeId: 'PRIVATE-1',
    positionNumber: '00001',
    projectId: 'P1',
    ...overrides,
  });

function build(records = [createProject()], personnel: PersonnelRecord[] = []) {
  const summary = summarizeProjectByNumber(records, 'P1')!;
  return buildProjectWorkbook(
    { iamId: 'pi id', personnel, records, summary },
    '2026-07-05',
    'https://walter.example'
  );
}

describe('project workbook', () => {
  it('prepares the selected project as a file dated in local time', async () => {
    const records = [createProject()];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 6, 5, 23, 30));
    try {
      const file = await createProjectWorkbookFile({
        iamId: '1000',
        personnel: [],
        records,
        summary: summarizeProjectByNumber(records, 'P1')!,
      });
      expect(file.name).toBe('Walter_P1_2026-07-05.xlsx');
      expect(file.type).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(file.size).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('round trips a sponsored project with native tables, dates, links and full-project totals', async () => {
    const project = createProject({
      awardNumber: '0012',
      expenditureCategoryName: 'Supplies',
      flowThroughFundsAmount: '2,345.67',
      primarySponsorName: 'Research sponsor',
      projectBurdenCostRate: '0.5925',
      projectNickname: '=1+2',
      sponsorAwardNumber: '00042',
    });
    const other = createProject({
      displayName: 'PRIVATE-2',
      projectNumber: 'P2',
    });
    const original = build(
      [project, other],
      [entry(), entry({ name: 'PRIVATE-3', projectId: 'P2' })]
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await original.xlsx.writeBuffer());
    expect(book.worksheets.map((s) => s.name)).toEqual([
      'Overview',
      'Expenditure Categories',
      'Personnel',
      'Funding',
      'Award Information',
    ]);
    const [cover, categories, people, funding, award] = book.worksheets;
    expect(cover.pageSetup).toMatchObject({
      fitToHeight: 1,
      fitToWidth: 1,
      orientation: 'landscape',
    });
    expect(cover.getCell('A2').value).toBe('=1+2');
    expect(cover.getCell('A3').value).toBe('Test Project');
    expect(cover.getCell('I4').value).toEqual(new Date('2026-07-05T00:00:00Z'));
    expect(cover.getCell('J1').hyperlink).toBe(
      'https://walter.example/projects/pi%20id/P1'
    );
    expect(cover.getCell('A21').hyperlink).toContain('Expenditure Categories');
    expect(cover.getCell('J12').value).toEqual({
      formula: 'SUM(ProjectCategories[Balance])',
      result: 4000,
    });
    expect(cover.getCell('A13').text).toBe('Share of budget');
    expect(cover.getCell('D13').value).toBe(0.5);
    expect(cover.getCell('A17').value).toBe(1);
    expect(cover.getCell('C8').value).toBe('0012');
    expect(cover.getCell('I8').value).toBe('Research sponsor');
    for (const detail of [categories, people, funding]) {
      expect(detail.views[0]).toMatchObject({ state: 'frozen', ySplit: 3 });
      expect(detail.getTables()).toHaveLength(1);
      expect(detail.getCell('A1').hyperlink).toContain('Overview');
    }
    expect(categories.getCell('B5').formula).toBe(
      'SUBTOTAL(109,ProjectCategories[Budget])'
    );
    expect(categories.getCell('B5').result).toBe(10_000);
    expect(people.getCell('B4').value).toBe('00001');
    expect(people.getCell('I4').value).toBe('001234');
    expect(funding.getCell('E4').value).toEqual(
      new Date('2025-07-01T00:00:00Z')
    );
    expect(funding.getCell('G4').dataValidation).toMatchObject({
      formulae: [0, 1],
      type: 'decimal',
    });
    expect(award.getCell('B2').value).toBe('0012');
    expect(award.getCell('B5').value).toBe('00042');
    expect(award.getCell('B13').value).toBe(0.5925);
    expect(award.getCell('B25').value).toBe(2345.67);
    for (const sheet of book.worksheets) {
      expect(JSON.stringify(sheet.getSheetValues())).not.toContain('PRIVATE-');
    }
  });

  it('keeps distinct task purposes when their codes are missing', () => {
    const project = createProject({
      awardNumber: null,
      expenditureCategoryName: 'Supplies',
      projectType: 'Internal',
      purposeCode: null,
      purposeDesc: 'Teaching',
      taskNum: '0002',
    });
    const [, tasks, , categories] = build([
      project,
      { ...project, expenses: 500, purposeDesc: 'Research' },
      { ...project, expenses: 250 },
    ]).worksheets;
    expect(tasks.getCell('R4').text).toBe('Teaching');
    expect(tasks.getCell('F4').value).toBe(5250);
    expect(tasks.getCell('R5').text).toBe('Research');
    expect(tasks.getCell('F5').value).toBe(500);
    expect(categories.getCell('S4').text).toBe('Teaching');
    expect(categories.getCell('G4').value).toBe(5250);
    expect(categories.getCell('S5').text).toBe('Research');
    expect(categories.getCell('G5').value).toBe(500);
  });

  it.each(['Internal', 'Fabrication', 'Capital'])(
    'retains every chart string, task and category for %s projects',
    (projectType) => {
      const project = createProject({
        awardNumber: null,
        copi: 'Extra investigator',
        expenditureCategoryName: 'Supplies',
        fundCode: '0001',
        pa: 'Extra administrator',
        projectType,
        purposeCode: '001',
        purposeDesc: 'Research',
        taskNickname: 'Shared nickname',
        taskNum: '001',
      });
      const book = build([
        project,
        { ...project, expenses: 2 },
        {
          ...project,
          balance: 0,
          fundCode: '0002',
          taskNum: '002',
          taskStatus: 'Inactive',
        },
        { ...project, expenditureCategoryName: 'Travel' },
        {
          ...project,
          expenses: 7,
          purposeCode: '002',
          purposeDesc: 'Teaching',
        },
        { ...project, expenses: 3, purposeCode: '003' },
        {
          ...project,
          balance: 0,
          budget: 0,
          commitments: 0,
          expenses: 0,
          taskNum: '003',
        },
        { ...project, expenses: 11, fundCode: '0002' },
      ]);
      expect(book.worksheets.map((s) => s.name)).toEqual([
        'Overview',
        'Tasks',
        'Expenditure Categories',
        'Task Categories',
        'Personnel',
      ]);
      const [cover, tasks, categories, detail, personnel] = book.worksheets;
      expect(tasks.getCell('A4').value).toBe('001');
      expect(tasks.getCell('B4').value).toBe('Shared nickname');
      expect(tasks.getCell('D5').value).toBe('Inactive');
      expect(detail.getCell('A6').text).toBe('002');
      expect(tasks.getCell('A8').text).toBe('003');
      expect(detail.getCell('A9').text).toBe('003');
      expect(tasks.getCell('H5').value).toBe(0);
      expect(tasks.getCell('K5').value).toBe('0002');
      expect(tasks.getCell('K4').value).toBe('0001');
      expect(tasks.getCell('Q4').value).toBe('001');
      expect(tasks.getCell('R4').value).toBe('Research');
      expect(tasks.getCell('F4').value).toBe(10_002);
      expect(tasks.getCell('Q6').value).toBe('002');
      expect(tasks.getCell('R6').value).toBe('Teaching');
      expect(tasks.getCell('F6').value).toBe(7);
      expect(tasks.getCell('Q7').value).toBe('003');
      expect(tasks.getCell('F7').value).toBe(3);
      expect(tasks.getCell('A9').value).toBe('001');
      expect(tasks.getCell('K9').value).toBe('0002');
      expect(tasks.getCell('F9').value).toBe(11);
      expect(categories.getCell('C4').value).toBe(10_023);
      expect(detail.getCell('A4').value).toBe('001');
      expect(detail.getCell('L4').value).toBe('0001');
      expect(detail.getCell('R4').value).toBe('001');
      expect(detail.getCell('S4').value).toBe('Research');
      expect(detail.getCell('G4').value).toBe(5002);
      expect(detail.getCell('G5').value).toBe(5000);
      expect(detail.getCell('G6').value).toBe(5000);
      expect(detail.getCell('R7').value).toBe('002');
      expect(detail.getCell('S7').value).toBe('Teaching');
      expect(detail.getCell('G7').value).toBe(7);
      expect(detail.getCell('R8').value).toBe('003');
      expect(detail.getCell('G8').value).toBe(3);
      expect(detail.getCell('A10').value).toBe('001');
      expect(detail.getCell('L10').value).toBe('0002');
      expect(detail.getCell('G10').value).toBe(11);
      expect(
        detail.getCell('B2').text.includes('Internal project budgets')
      ).toBe(projectType === 'Internal');
      expect(personnel.getCell('B2').text).toContain('No personnel');
      expect(cover.getCell('A18').text).toContain('No personnel');
      expect(cover.getCell('C6').value).toBe('PI Name');
      expect(cover.getCell('I6').value).toBe('PM Name');
      expect(cover.getCell('A8').value).toBeNull();
      expect(JSON.stringify(cover.getSheetValues())).not.toContain('Extra ');
    }
  );

  it.each(['Internal', 'Sponsored', 'Capital', 'Fabrication'])(
    'keeps distinct %s funding tasks but displays task codes only for Internal projects',
    (projectType) => {
      const book = build(
        [createProject({ projectType })],
        [
          entry({ distributionPercent: 70, projectType, task: '0001' }),
          entry({ distributionPercent: 30, projectType, task: '0002' }),
        ]
      );
      const funding = book.getWorksheet('Funding')!;
      expect(funding.getCell('G4').value).toBe(0.7);
      expect(funding.getCell('G5').value).toBe(0.3);
      expect([
        funding.getCell('D4').value,
        funding.getCell('D5').value,
      ]).toEqual(projectType === 'Internal' ? ['0001', '0002'] : [null, null]);
    }
  );

  it('keeps account codes and editable shares distinct while combining earn codes within each account', () => {
    const [cover, , people, funding] = build(undefined, [
      entry({
        accountCode: '001',
        distributionPercent: 50,
        earnCode: 'REG',
        earnCodeShare: 0.8,
        earnCodeStatus: 'Split',
      }),
      entry({
        accountCode: '002',
        distributionPercent: 50,
        earnCode: 'REG',
        earnCodeShare: 0.8,
        earnCodeStatus: 'Split',
      }),
      entry({
        accountCode: '001',
        distributionPercent: 100,
        earnCode: 'NNC',
        earnCodeShare: 0.2,
        earnCodeStatus: 'Split',
      }),
    ]).worksheets;
    expect(funding.getCell('P3').value).toBe('Account code');
    expect(funding.getCell('P4').value).toBe('001');
    expect(funding.getCell('P5').value).toBe('002');
    expect(funding.getCell('G4').value).toBeCloseTo(0.6);
    expect(funding.getCell('G5').value).toBeCloseTo(0.4);
    expect(funding.getCell('H4').result).toBeCloseTo(3000);
    expect(funding.getCell('H5').result).toBeCloseTo(2000);
    expect(funding.getCell('H5').formula).toBe('G5*K5');
    expect(funding.getCell('G5').dataValidation.type).toBe('decimal');
    expect(funding.getCell('A6').value).toBe('Visible total');
    expect(people.getCell('E4').result).toBe(5000);
    expect(cover.getCell('J17').result).toBe(7000);
  });

  it('keeps distribution inputs editable and rolls up current costs by position and distinct person', async () => {
    const split = { earnCodeStatus: 'Split', fte: 0.8 };
    const original = build(undefined, [
      entry({ isFuture: true, monthlyRate: 10_000 }),
      entry({ ...split, distributionPercent: 50, earnCodeShare: 0.6 }),
      entry({ ...split, distributionPercent: 100, earnCodeShare: 0.4 }),
      entry({ distributionPercent: 0, positionNumber: '00002' }),
      entry({ employeeId: 'PRIVATE-2', isFuture: true }),
    ]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await original.xlsx.writeBuffer());
    const [cover, , people, funding] = book.worksheets;
    expect(funding.getCell('G4').value).toBeCloseTo(0.7);
    expect(funding.getCell('K4').value).toBeCloseTo(4000);
    expect(funding.getCell('H4').value).toMatchObject({
      formula: 'G4*K4',
      result: 2800,
    });
    expect(funding.getCell('I4').formula).toBe('H4*L4');
    expect(funding.getCell('J4').formula).toBe('H4+I4');
    expect(funding.getCell('C5').value).toBe('Future');
    expect(funding.getCell('K5').value).toBe(10_000);
    expect(funding.getCell('G6').value).toBe(0);
    expect(funding.getCell('K6').value).toBe(5000);
    expect(people.getCell('C4').text).toBe('P001');
    expect(funding.getCell('O4').text).toBe('P001');
    for (const [source, position, overview] of [
      ['Project salary', 'E4', 'D17'],
      ['Project CBR', 'F4', 'G17'],
      ['Project total', 'G4', 'J17'],
    ]) {
      expect(people.getCell(position).formula).toBe(
        `SUMIFS(FundingLines[${source}],FundingLines[Position key],C4,FundingLines[Timing],"Current")`
      );
      expect(cover.getCell(overview).formula).toBe(
        `SUM(PositionCosts[${source}])`
      );
    }
    expect(people.getCell('G4').result).toBeCloseTo(3920);
    expect(people.getCell('D6').value).toBe('Future only');
    expect(people.getCell('G6').value).toBeNull();
    expect(cover.getCell('A17').value).toBe(1);
    expect(cover.getCell('J17').result).toBe(3920);
  });

  it('never writes unattributable salary or an empty position and calls out missing funding', () => {
    const book = build(undefined, [
      entry({
        distributionPercent: 33,
        earnCodeStatus: 'Unsplit',
        monthlyRate: 987_654,
      }),
      entry({ employeeId: 'PRIVATE-2', monthlyRate: 123_456, name: '' }),
    ]);
    const [cover, , people, funding] = book.worksheets;
    expect(cover.getCell('A18').text).toContain('Monthly costs are unknown');
    expect(cover.getCell('J17').value).toBeNull();
    expect(people.getCell('G5').value).toBeNull();
    expect(funding.getCell('J5').value).toBeNull();
    expect(people.getCell('M4').value).toBeNull();
    expect(people.getCell('G4').value).toBeNull();
    expect(funding.getCell('M4').text).toContain('not available');
    for (const column of ['G', 'H', 'I', 'J', 'K', 'L']) {
      expect(funding.getCell(`${column}4`).value).toBeNull();
    }
    for (const sheet of book.worksheets) {
      expect(JSON.stringify(sheet.getSheetValues())).not.toMatch(
        /987654|123456|PRIVATE-/
      );
    }
  });

  it('flags a partial total without hiding known pay', () => {
    const [cover] = build(undefined, [
      entry({ earnCodeStatus: 'Unsplit' }),
      entry({ employeeId: 'PRIVATE-2' }),
    ]).worksheets;
    expect(cover.getCell('A18').text).toBe(
      'Funding information is incomplete for 1 person. Totals include known current amounts only.'
    );
    expect(cover.getCell('A17').value).toBe(2);
    expect(cover.getCell('J17').result).toBe(7000);
  });

  it.each([true, false])(
    'includes the known current costs of one person with mixed funding (missing first %s)',
    (missingFirst) => {
      const known = entry({ accountCode: 'A', distributionPercent: 60 });
      const missing = entry({
        accountCode: 'B',
        earnCodeStatus: 'Unsplit',
        monthlyRate: 987_654,
      });
      const [cover, , people, funding] = build(undefined, [
        ...(missingFirst ? [missing, known] : [known, missing]),
        entry({ earnCodeStatus: 'Unsplit', positionNumber: '00002' }),
        entry({ isFuture: true, monthlyRate: 100_000 }),
      ]).worksheets;
      expect(cover.getCell('A17').value).toBe(1);
      expect(cover.getCell('A18').text).toBe(
        'Funding information is incomplete for 1 person. Totals include known current amounts only.'
      );
      expect(cover.getCell('J17').result).toBe(4200);
      expect(people.getCell('Q4').text).toBe('Partial current funding');
      expect(people.getCell('E4').result).toBe(3000);
      expect(people.getCell('F4').result).toBe(1200);
      expect(people.getCell('M4').value).toBe(5000);
      expect(people.getCell('G5').value).toBeNull();
      expect(funding.getCell(missingFirst ? 'K4' : 'K5').value).toBeNull();
      for (const sheet of [people, funding]) {
        expect(JSON.stringify(sheet.getSheetValues())).not.toMatch(
          /987654|PRIVATE-/
        );
      }
    }
  );

  it('preserves salary without inventing a CBR rate or a benefit amount', async () => {
    const original = build(undefined, [entry({ compositeBenefitRate: null })]);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await original.xlsx.writeBuffer());
    const [cover, , people, funding] = book.worksheets;
    expect(funding.getCell('H4').value).toEqual({
      formula: 'G4*K4',
      result: 5000,
    });
    expect(funding.getCell('G4').dataValidation).toMatchObject({
      formulae: [0, 1],
    });
    expect(funding.getCell('L4').value).toBeNull();
    expect(funding.getCell('I4').value).toBeNull();
    expect(funding.getCell('I5').value).toBeNull();
    expect(funding.getCell('M4').text).toContain('Partial');
    expect(people.getCell('M4').value).toBe(5000);
    expect(people.getCell('N4').value).toBeNull();
    expect(people.getCell('O4').value).toBeNull();
    expect(people.getCell('F4').value).toBeNull();
    expect(people.getCell('F5').value).toBeNull();
    expect(people.getCell('Q4').text).toContain('Partial');
    expect(cover.getCell('D17').result).toBe(5000);
    expect(cover.getCell('G17').value).toBeNull();
    expect(cover.getCell('J17').result).toBe(5000);
    expect(cover.getCell('A18').text).toContain('known current amounts only');
  });

  it.each(['fte', 'monthlyRate', 'distributionPercent'] as const)(
    'leaves uncomputable current dollars blank when %s is missing',
    (field) => {
      const [cover, , people, funding] = build(undefined, [
        entry({ [field]: null }),
        entry({ isFuture: true }),
      ]).worksheets;
      for (const address of ['H4', 'I4', 'J4']) {
        expect(funding.getCell(address).value).toBeNull();
      }
      expect(funding.getCell('G4').value).toBe(
        field === 'distributionPercent' ? null : 1
      );
      expect(funding.getCell('G4').dataValidation).toBeUndefined();
      expect(funding.getCell('G4').fill).not.toEqual(
        expect.objectContaining({ pattern: 'solid' })
      );
      expect(funding.getCell('G5').fill).toMatchObject({ pattern: 'solid' });
      expect(funding.getCell('G5').dataValidation).toMatchObject({
        formulae: [0, 1],
      });
      expect(funding.getCell('M4').text).toContain('not available');
      expect(funding.getCell('J5').result).toBe(7000);
      expect(funding.getCell('J6').formula).toBe(
        'IF(SUBTOTAL(102,FundingLines[Project total]),SUBTOTAL(109,FundingLines[Project total]),"")'
      );
      expect(people.getCell('M4').value).toBe(
        field === 'distributionPercent' ? 5000 : null
      );
      expect(people.getCell('G4').value).toBeNull();
      expect(people.getCell('Q4').text).toContain('not available');
      expect(cover.getCell('A18').text).toContain('Monthly costs are unknown');
      for (const address of ['D17', 'G17', 'J17']) {
        expect(cover.getCell(address).value).toBeNull();
      }
    }
  );

  it('keeps known zero pay without offering to scale a split with no salary basis', () => {
    const split = entry({
      distributionPercent: 0,
      earnCodeShare: 0.5,
      earnCodeStatus: 'Split',
    });
    const funding = build(undefined, [
      split,
      { ...split, monthlyRate: null },
    ]).getWorksheet('Funding')!;
    expect(funding.getCell('G4').value).toBe(0);
    expect(funding.getCell('G4').dataValidation).toBeUndefined();
    expect(funding.getCell('H4').value).toBe(0);
    expect(funding.getCell('K4').value).toBeNull();
  });

  it.each([false, true])(
    'does not offer edits when a zero split has a fixed known benefit (future %s)',
    (isFuture) => {
      const split = entry({
        distributionPercent: 0,
        earnCodeShare: 0.6,
        earnCodeStatus: 'Split',
        isFuture,
      });
      const [cover, , people, funding] = build(undefined, [
        split,
        { ...split, compositeBenefitRate: null, earnCodeShare: 0.4 },
      ]).worksheets;
      expect(funding.getCell('G4').value).toBe(0);
      expect(funding.getCell('H4').result).toBe(0);
      expect(funding.getCell('I4').value).toBe(0);
      expect(funding.getCell('L4').value).toBeNull();
      expect(funding.getCell('G4').dataValidation).toBeUndefined();
      expect(funding.getCell('G4').fill).not.toEqual(
        expect.objectContaining({ pattern: 'solid' })
      );
      if (!isFuture) {
        expect(people.getCell('F4').result).toBe(0);
        expect(cover.getCell('G17').result).toBe(0);
      }
    }
  );

  it('keeps zero rates, pay, FTE and shares distinct from unavailable inputs', () => {
    const [cover, , people, funding] = build(undefined, [
      entry({ accountCode: 'A', compositeBenefitRate: 0 }),
      entry({ accountCode: 'B', monthlyRate: 0 }),
      entry({ accountCode: 'C', fte: 0 }),
      entry({ accountCode: 'D', distributionPercent: 0 }),
      entry({ accountCode: 'E', compositeBenefitRate: null, isFuture: true }),
    ]).worksheets;
    expect(funding.getCell('L4').value).toBe(0);
    expect(funding.getCell('I4').result).toBe(0);
    expect(funding.getCell('G7').dataValidation).toMatchObject({
      formulae: [0, 1],
    });
    for (const row of [5, 6, 7]) {
      expect(funding.getCell(`H${row}`).result).toBe(0);
      expect(funding.getCell(`J${row}`).result).toBe(0);
    }
    expect(funding.getCell('M8').text).toContain('Partial');
    expect(people.getCell('F4').result).toBe(0);
    expect(cover.getCell('G17').result).toBe(0);
    expect(cover.getCell('J17').result).toBe(5000);
    expect(cover.getCell('A18').text).toContain('current funding only');
  });

  it('retains known benefits in a partial split without reporting a false blended rate', () => {
    const [cover, , people, funding] = build(undefined, [
      entry({ earnCodeShare: 0.6, earnCodeStatus: 'Split' }),
      entry({
        compositeBenefitRate: null,
        earnCodeShare: 0.4,
        earnCodeStatus: 'Split',
      }),
    ]).worksheets;
    expect(funding.getCell('L4').value).toBeNull();
    expect(funding.getCell('I4').value).toEqual({
      formula: 'G4*(1200/1)',
      result: 1200,
    });
    expect(funding.getCell('G4').dataValidation).toMatchObject({
      formulae: [0, 1],
    });
    expect(funding.getCell('M4').text).toContain('Partial');
    expect(people.getCell('G4').result).toBe(6200);
    expect(cover.getCell('G17').result).toBe(1200);
    expect(cover.getCell('J17').result).toBe(6200);
  });

  it('uses nonnegative budget shares while retaining signed credits and the reported overrun', () => {
    const [cover] = build([
      createProject({ balance: -500, commitments: -1000, expenses: -2000 }),
    ]).worksheets;
    expect(cover.getCell('D12').result).toBe(-2000);
    expect(cover.getCell('G12').result).toBe(-1000);
    expect(cover.getCell('J12').result).toBe(-500);
    expect(cover.getCell('D13').value).toBe(0);
    expect(cover.getCell('G13').value).toBe(0);
    expect(cover.getCell('J13').value).toBe(0.05);
    expect(cover.getCell('J13').numFmt).toContain('over');
  });

  it.each([0, -500])(
    'labels the $10,000 component basis when the reported budget is %i',
    (budget) => {
      const [cover] = build([
        createProject({
          balance: 4000,
          budget,
          commitments: 1000,
          expenses: 5000,
        }),
      ]).worksheets;
      expect(cover.getCell('A12').result).toBe(budget);
      expect(cover.getCell('A13').text).toBe('Share of $10,000.00');
      expect(cover.getCell('D13').value).toBe(0.5);
      expect(cover.getCell('G13').value).toBe(0.1);
      expect(cover.getCell('J13').value).toBe(0.4);
    }
  );

  it('counts expenses once when offsetting budget cents leave a $100 overrun', () => {
    const [cover] = build([
      createProject({ balance: 0.1, budget: 0.1, commitments: 0, expenses: 0 }),
      createProject({ balance: 0.2, budget: 0.2, commitments: 0, expenses: 0 }),
      createProject({
        balance: -100.3,
        budget: -0.3,
        commitments: 0,
        expenses: 100,
      }),
    ]).worksheets;
    expect(cover.getCell('A12').result).toBe(0);
    expect(cover.getCell('J12').result).toBe(-100);
    expect(cover.getCell('A13').text).toBe('Share of $100.00');
    expect(cover.getCell('D13').value).toBe(1);
    expect(cover.getCell('G13').value).toBe(0);
    expect(cover.getCell('J13').value).toBeNull();
  });

  it('shows no share basis when every amount cancels to the cent', () => {
    const [cover] = build(
      [0.1, 0.2, -0.3].map((amount) =>
        createProject({
          balance: -amount,
          budget: amount,
          commitments: amount,
          expenses: amount,
        })
      )
    ).worksheets;
    expect(cover.getCell('A13').text).toBe('No basis for shares');
    expect(cover.getCell('J13').value).toBe(0);
  });

  it('handles only future funding, zero budget, and multiple awards without combining sponsors', () => {
    const first = createProject({
      budget: 0,
      primarySponsorName: 'First sponsor',
    });
    const second = {
      ...first,
      awardNumber: '0002',
      primarySponsorName: 'Next sponsor',
    };
    const [cover, , people, funding, awards] = build(
      [first, first, second],
      [entry({ isFuture: true })]
    ).worksheets;
    expect(cover.getCell('A13').text).toBe('Share of $30,000.00');
    expect(cover.getCell('D13').value).toBe(0.5);
    expect(cover.getCell('G13').value).toBe(0.1);
    expect(cover.getCell('J13').value).toBe(0.4);
    expect(cover.getCell('A17').value).toBe(0);
    expect(cover.getCell('A18').text).toContain('Only future');
    expect(cover.getCell('C8').text).toBe(
      'AWD001 · First sponsor\n0002 · Next sponsor'
    );
    expect(cover.getCell('J8').hyperlink).toContain('Award Information');
    expect(people.getCell('D4').value).toBe('Future only');
    expect(funding.getCell('C4').value).toBe('Future');
    expect(awards.getCell('B4').value).toBe('First sponsor');
    expect(awards.getCell('B23').value).toBe('Next sponsor');
    expect(awards.model.rowBreaks).toHaveLength(1);
  });

  it('shortens a long single sponsor only on the cover', () => {
    const sponsor = 'Shared sponsor '.repeat(12).trim();
    const book = build([createProject({ primarySponsorName: sponsor })]);
    expect(book.getWorksheet('Overview')!.getCell('I8').text).toBe(
      `${sponsor.slice(0, 61)}…`
    );
    expect(book.getWorksheet('Award Information')!.getCell('B4').value).toBe(
      sponsor
    );
  });

  it('bounds the printed award summary while preserving every full sponsor on the reference sheet', async () => {
    const sponsor = 'Shared sponsor '.repeat(12).trim();
    const original = build(
      ['001', '002', '003', '004'].map((awardNumber) =>
        createProject({ awardNumber, primarySponsorName: sponsor })
      )
    );
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await original.xlsx.writeBuffer());
    const cover = book.getWorksheet('Overview')!;
    expect(cover.pageSetup).toMatchObject({
      fitToHeight: 1,
      fitToWidth: 1,
      orientation: 'landscape',
    });
    expect(cover.getCell('A8').text).toBe('Awards (2 of 4)');
    expect(cover.getCell('C8').text.split('\n')).toEqual([
      expect.stringMatching(/^001 · Shared sponsor .*…$/),
      expect.stringMatching(/^002 · Shared sponsor .*…$/),
    ]);
    expect(cover.getCell('J8').hyperlink).toContain('Award Information');
    const awards = book.getWorksheet('Award Information')!;
    expect(awards.getCell('B59').value).toBe('004');
    expect(awards.getCell('B61').value).toBe(sponsor);
  });
});
