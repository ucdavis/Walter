import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildProjectWorkbook } from '@/lib/excel/projectWorkbook.ts';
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
  it('round trips a sponsored project with native tables, dates, links and full-project totals', async () => {
    const project = createProject({
      awardNumber: '0012',
      expenditureCategoryName: 'Supplies',
      flowThroughFundsAmount: '2,345.67',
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
    expect(cover.getCell('D13').result).toBe(0.5);
    expect(cover.getCell('A17').value).toBe(1);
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

  it.each(['Internal', 'Fabrication', 'Capital'])(
    'retains every chart string, task and category for %s projects',
    (projectType) => {
      const project = createProject({
        awardNumber: null,
        expenditureCategoryName: 'Supplies',
        fundCode: '0001',
        projectType,
        taskNickname: 'Shared nickname',
        taskNum: '001',
      });
      const book = build([
        project,
        { ...project, expenses: 2 },
        { ...project, balance: 0, fundCode: '0002', taskStatus: 'Closed' },
        { ...project, expenditureCategoryName: 'Travel' },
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
      expect(tasks.getCell('D5').value).toBe('Closed');
      expect(tasks.getCell('H5').value).toBe(0);
      expect(tasks.getCell('K5').value).toBe('0002');
      expect(categories.getCell('C4').value).toBe(10_002);
      expect(detail.getCell('G4').value).toBe(5002);
      expect(detail.getCell('G5').value).toBe(5000);
      expect(detail.getCell('G6').value).toBe(5000);
      expect(
        detail.getCell('B2').text.includes('Internal project budgets')
      ).toBe(projectType === 'Internal');
      expect(personnel.getCell('B2').text).toContain('No personnel');
      expect(cover.getCell('A18').text).toContain('No personnel');
    }
  );

  it('keeps distribution inputs editable and rolls up current costs by position and distinct person', () => {
    const split = { earnCodeStatus: 'Split', fte: 0.8 };
    const [cover, , people, funding] = build(undefined, [
      entry({ isFuture: true, monthlyRate: 10_000 }),
      entry({ ...split, distributionPercent: 50, earnCodeShare: 0.6 }),
      entry({ ...split, distributionPercent: 100, earnCodeShare: 0.4 }),
      entry({ distributionPercent: 0, positionNumber: '00002' }),
      entry({ employeeId: 'PRIVATE-2', isFuture: true }),
    ]).worksheets;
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
    expect(people.getCell('G4').formula).toContain(
      'FundingLines[Position key],C4,FundingLines[Timing],"Current"'
    );
    expect(people.getCell('G4').result).toBeCloseTo(3920);
    expect(people.getCell('D6').value).toBe('Future only');
    expect(people.getCell('G6').value).toBeNull();
    expect(cover.getCell('A17').value).toBe(1);
    expect(cover.getCell('J17').value).toMatchObject({
      formula: 'SUM(PositionCosts[Project total])',
      result: 3920,
    });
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
    expect(cover.getCell('J17').value).toBe('—');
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
    expect(cover.getCell('A18').text).toContain('exclude 1 person');
    expect(cover.getCell('A17').value).toBe(2);
    expect(cover.getCell('J17').result).toBe(7000);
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
    expect(cover.getCell('D13').value).toBe('—');
    expect(cover.getCell('A17').value).toBe(0);
    expect(cover.getCell('A18').text).toContain('Only future');
    expect(people.getCell('D4').value).toBe('Future only');
    expect(funding.getCell('C4').value).toBe('Future');
    expect(awards.getCell('B4').value).toBe('First sponsor');
    expect(awards.getCell('B23').value).toBe('Next sponsor');
    expect(awards.model.rowBreaks).toHaveLength(1);
  });
});
