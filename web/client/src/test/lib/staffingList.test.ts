import { describe, expect, it } from 'vitest';
import {
  EMPTY_WHAT_IF,
  filterPositions,
  fundLineCurrent,
  fundLineWhatIf,
  fundLines,
  fundTotals,
  groupPositions,
  lineKey,
  countsInView,
  hiddenShare,
  lineFilterOptions,
  lineSharePercent,
  matchesFilters,
  NO_FILTERS,
  positionBalance,
  positionsInView,
  selectedPositions,
  setFundPercent,
  setLinePercent,
  staffingExportRows,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import { staffingLine } from '@/test/fixtures/staffingList.ts';

const edit = (percents: Record<string, number>, added: WhatIfState['added'] = []): WhatIfState => ({
  added,
  percents,
});

describe('groupPositions', () => {
  it('groups lines by employee and position and costs the whole position', () => {
    const positions = groupPositions([
      staffingLine({ accountCode: 'A', distributionPercent: 60 }),
      staffingLine({ accountCode: 'B', distributionPercent: 40, fundCode: '13U02' }),
      staffingLine({ accountCode: 'C', positionNumber: '40000002' }),
    ]);

    expect(positions).toHaveLength(2);
    expect(positions[0]).toMatchObject({
      annualBenefits: 60_000,
      annualSalary: 120_000,
      key: '10000001|40000001',
      totalCost: 180_000,
    });
    expect(positions[0].lines).toHaveLength(2);
  });

  it('sorts by name, then position number', () => {
    const positions = groupPositions([
      staffingLine({ employeeId: '2', name: 'Zed,A' }),
      staffingLine({ employeeId: '1', name: 'Abe,B', positionNumber: '9' }),
      staffingLine({ employeeId: '1', name: 'Abe,B', positionNumber: '1' }),
    ]);

    expect(positions.map((p) => p.key)).toEqual(['1|1', '1|9', '2|40000001']);
  });

  it('marks positions with outside lines', () => {
    const [position] = groupPositions([
      staffingLine({ accountCode: 'A', distributionPercent: 60 }),
      staffingLine({ accountCode: 'B', distributionPercent: 40, inSelection: false }),
    ]);

    expect(position.hasOutsideLines).toBe(true);
  });
});

describe('selectedPositions', () => {
  it('drops positions with no lines in the selection', () => {
    const positions = selectedPositions([
      staffingLine({ accountCode: 'A', inSelection: false }),
      staffingLine({ accountCode: 'B', inSelection: false, positionNumber: '40000002' }),
      staffingLine({ accountCode: 'C', positionNumber: '40000002' }),
    ]);

    expect(positions.map((p) => p.key)).toEqual(['10000001|40000002']);
    expect(positions[0].lines).toHaveLength(2);
  });
});

describe('lineSharePercent', () => {
  it('folds earn code share into the line percent', () => {
    expect(lineSharePercent(staffingLine({ distributionPercent: 50, earnCodeShare: 0.4 }))).toBeCloseTo(20);
  });

  it('returns null for Unsplit lines', () => {
    expect(
      lineSharePercent(staffingLine({ earnCodeShare: null, earnCodeStatus: 'Unsplit' }))
    ).toBeNull();
  });
});

describe('lineKey', () => {
  it('keys a line by employee, position, combo code and earn code', () => {
    expect(lineKey(staffingLine({ earnCode: 'REG' }))).toBe('10000001|40000001|COMBO1|REG');
  });
});

const insideOutside = () =>
  groupPositions([
    staffingLine({ accountCode: 'A', distributionPercent: 60 }),
    staffingLine({
      accountCode: 'B',
      distributionPercent: 40,
      fundCode: '13U02',
      inSelection: false,
    }),
  ]);

describe('fundTotals', () => {

  it('counts only in-selection lines by default', () => {
    const totals = fundTotals(insideOutside(), { includeOutside: false, state: EMPTY_WHAT_IF });

    expect(totals.rows).toEqual([
      { change: 0, current: 108_000, fundCode: '13U00', fundDescription: 'Core', whatIf: 108_000 },
    ]);
    expect(totals.current).toBe(108_000);
  });

  it('counts every line with includeOutside', () => {
    const totals = fundTotals(insideOutside(), { includeOutside: true, state: EMPTY_WHAT_IF });

    expect(totals.rows.map((r) => [r.fundCode, r.current])).toEqual([
      ['13U00', 108_000],
      ['13U02', 72_000],
    ]);
    expect(totals.current).toBe(180_000);
  });

  it('leaves Unsplit lines out of totals', () => {
    const positions = groupPositions([
      staffingLine({ accountCode: 'A' }),
      staffingLine({
        accountCode: 'B',
        earnCodeShare: null,
        earnCodeStatus: 'Unsplit',
        fundCode: '19977',
      }),
    ]);

    const totals = fundTotals(positions, { includeOutside: true, state: EMPTY_WHAT_IF });

    expect(totals.rows.map((r) => r.fundCode)).toEqual(['13U00']);
  });

  it('counts a person with no CBR in missingRateCount and still costs salary', () => {
    const positions = groupPositions([staffingLine({ compositeBenefitRate: null })]);

    const totals = fundTotals(positions, { includeOutside: false, state: EMPTY_WHAT_IF });

    expect(positions[0].annualBenefits).toBeNull();
    expect(positions[0].totalCost).toBe(120_000);
    expect(totals.current).toBe(120_000);
    expect(totals.missingRateCount).toBe(1);
  });

  it('counts positions with pay that has no known split in view', () => {
    const unsplit = { earnCode: 'NNC', earnCodeShare: null, earnCodeStatus: 'Unsplit' };
    const positions = groupPositions([
      staffingLine({ accountCode: 'A', ...unsplit }),
      staffingLine({ accountCode: 'B', ...unsplit, inSelection: false, positionNumber: '40000002' }),
      staffingLine({ accountCode: 'C', positionNumber: '40000003' }),
    ]);

    expect(
      fundTotals(positions, { includeOutside: false, state: EMPTY_WHAT_IF }).unknownSplitCount
    ).toBe(1);
    expect(
      fundTotals(positions, { includeOutside: true, state: EMPTY_WHAT_IF }).unknownSplitCount
    ).toBe(2);
  });

  it('computes what-if totals and change from edited percents and added lines', () => {
    const positions = groupPositions([staffingLine({ accountCode: 'A', distributionPercent: 60 })]);
    const [line] = positions[0].lines;
    const state = edit({ [lineKey(line)]: 40 }, [
      {
        activity: null,
        fundCode: '13U02',
        fundDescription: null,
        id: 'x',
        percent: 20,
        positionKey: positions[0].key,
      },
    ]);

    const totals = fundTotals(positions, { includeOutside: false, state });

    expect(totals.rows).toEqual([
      { change: -36_000, current: 108_000, fundCode: '13U00', fundDescription: 'Core', whatIf: 72_000 },
      { change: 36_000, current: 0, fundCode: '13U02', fundDescription: null, whatIf: 36_000 },
    ]);
    expect(totals.whatIf).toBe(108_000);
  });

  it('counts added lines as inside the selection', () => {
    const positions = insideOutside();
    const state = edit({}, [
      { activity: null, fundCode: '75172', fundDescription: null, id: 'x', percent: 10, positionKey: positions[0].key },
    ]);

    const totals = fundTotals(positions, { includeOutside: false, state });

    expect(totals.rows.find((r) => r.fundCode === '75172')?.whatIf).toBe(18_000);
  });

  it('counts unbalanced edited positions only', () => {
    const positions = groupPositions([
      staffingLine({ accountCode: 'A', distributionPercent: 60 }),
      staffingLine({ accountCode: 'B', distributionPercent: 30, fundCode: '13U02' }),
    ]);

    expect(fundTotals(positions, { includeOutside: true, state: EMPTY_WHAT_IF }).unbalancedCount).toBe(0);

    const state = edit({ [lineKey(positions[0].lines[0])]: 50 });
    expect(fundTotals(positions, { includeOutside: true, state }).unbalancedCount).toBe(1);
  });
});

describe('positionBalance', () => {
  it('sums what-if percents including added lines', () => {
    const [position] = groupPositions([staffingLine({ accountCode: 'A', distributionPercent: 100 })]);
    const state = edit({ [lineKey(position.lines[0])]: 70 }, [
      { activity: null, fundCode: '13U02', fundDescription: null, id: 'x', percent: 20, positionKey: position.key },
    ]);

    expect(positionBalance(position, state)).toEqual({ checkable: true, sum: 90 });
  });

  it('is not checkable when a line is Unsplit', () => {
    const [position] = groupPositions([
      staffingLine({ accountCode: 'A', distributionPercent: 60 }),
      staffingLine({ accountCode: 'B', earnCodeShare: null, earnCodeStatus: 'Unsplit' }),
    ]);
    const state = edit({ [lineKey(position.lines[0])]: 50 });

    expect(positionBalance(position, state).checkable).toBe(false);
    expect(fundTotals([position], { includeOutside: true, state }).unbalancedCount).toBe(0);
  });
});

describe('filterPositions', () => {
  const positions = groupPositions([
    staffingLine({ employeeId: '11111111', jobCode: '007920', name: 'Smith,Pat', positionDescription: 'Analyst' }),
    staffingLine({ employeeId: '22222222', jobCode: '004722', name: 'Lee,Sam', positionDescription: 'Director' }),
  ]);

  it.each([
    ['smith', '11111111'],
    ['2222', '22222222'],
    ['director', '22222222'],
    ['007920', '11111111'],
  ])('matches %s', (text, employeeId) => {
    expect(filterPositions(positions, text).map((p) => p.employeeId)).toEqual([employeeId]);
  });

  it('returns everything for blank text', () => {
    expect(filterPositions(positions, '  ')).toHaveLength(2);
  });
});

describe('staffingExportRows', () => {
  it('emits one row per line of an edited position plus one per added line', () => {
    const positions = insideOutside();
    const [inside] = positions[0].lines;
    const state = edit({ [lineKey(inside)]: 50 }, [
      { activity: null, fundCode: '75172', fundDescription: null, id: 'x', percent: 10, positionKey: positions[0].key },
    ]);

    const rows = staffingExportRows(positions, state, false);

    expect(rows.map((r) => r.fundCode)).toEqual(['13U00', '13U02', '75172']);
    expect(rows[0]).toMatchObject({
      addedInWhatIf: false,
      currentAmount: 108_000,
      currentPercent: 60,
      fundCode: '13U00',
      totalCost: 180_000,
      whatIfAmount: 90_000,
      whatIfPercent: 50,
    });
    expect(rows[2]).toMatchObject({
      addedInWhatIf: true,
      currentAmount: null,
      currentPercent: null,
      fundCode: '75172',
      whatIfAmount: 18_000,
      whatIfPercent: 10,
    });
  });

  it('includes outside lines with includeOutside', () => {
    expect(staffingExportRows(insideOutside(), EMPTY_WHAT_IF, true).map((r) => r.fundCode)).toEqual([
      '13U00',
      '13U02',
    ]);
  });

  it('leaves out the outside share of a fund charged both inside and outside', () => {
    const positions = groupPositions([
      staffingLine({ accountCode: 'A', distributionPercent: 30 }),
      staffingLine({
        accountCode: 'B',
        distributionPercent: 30,
        financialDept: 'ADNO999',
        inSelection: false,
      }),
      staffingLine({ accountCode: 'C', distributionPercent: 40, fundCode: '13U02' }),
    ]);

    const rows = staffingExportRows(positions, EMPTY_WHAT_IF, false);

    expect(rows.find((r) => r.fundCode === '13U00')).toMatchObject({
      currentAmount: 54_000,
      currentPercent: 30,
    });
  });
});

describe('null text from the 391', () => {
  it('groups and filters positions whose name or title is null', () => {
    const positions = groupPositions([
      staffingLine({ employeeId: '1', name: null as unknown as string }),
      staffingLine({ employeeId: '2', positionDescription: null as unknown as string }),
    ]);

    expect(positions.map((p) => p.name)).toEqual(['', 'Smith,Pat']);
    expect(filterPositions(positions, 'smith').map((p) => p.employeeId)).toEqual(['2']);
  });
});

describe('staffingExportRows for edited positions', () => {
  it('includes outside lines of an edited position in the default view', () => {
    const positions = insideOutside();
    const [, outside] = positions[0].lines;
    const state = edit({ [lineKey(outside)]: 50 });

    const rows = staffingExportRows(positions, state, false);

    expect(rows.map((r) => [r.fundCode, r.whatIfPercent])).toEqual([
      ['13U00', 60],
      ['13U02', 50],
    ]);
  });
});

const sharedFund = () =>
  groupPositions([
    staffingLine({ accountCode: 'A', activity: '202037', distributionPercent: 30 }),
    staffingLine({
      accountCode: 'B',
      activity: '900095',
      distributionPercent: 30,
      financialDept: 'ADNO999',
      financialDeptDescription: 'Other Unit',
      inSelection: false,
    }),
    staffingLine({ accountCode: 'C', distributionPercent: 40, fundCode: '13U02' }),
  ])[0];

describe('fundLines', () => {
  it('collapses lines on the same fund into one line, whatever the rest of the chart string', () => {
    const funds = fundLines(sharedFund());

    expect(funds.map((f) => [f.fundCode, f.lines.length])).toEqual([
      ['13U00', 2],
      ['13U02', 1],
    ]);
    expect(funds[0]).toMatchObject({
      activities: ['202037', '900095'],
      departments: ['ADNO001', 'ADNO999'],
      inSelection: true,
      outside: true,
    });
  });

  it('leaves out lines outside the picked departments unless asked', () => {
    const funds = fundLines(sharedFund(), false);

    expect(funds.map((f) => [f.fundCode, f.lines.length])).toEqual([
      ['13U00', 1],
      ['13U02', 1],
    ]);
    expect(funds[0]).toMatchObject({ departments: ['ADNO001'], outside: false });
  });

  it('sums the share of pay outside the picked departments', () => {
    const position = sharedFund();
    const [, outsideLine] = position.lines;

    expect(
      hiddenShare(position, setLinePercent(EMPTY_WHAT_IF, outsideLine, 10), false, NO_FILTERS)
    ).toEqual({
      current: 30,
      funds: 1,
      whatIf: 10,
    });
    expect(
      hiddenShare(groupPositions([staffingLine()])[0], EMPTY_WHAT_IF, false, NO_FILTERS)
    ).toBeNull();
  });

  it('sums current and what-if percents across the fund', () => {
    const [core] = fundLines(sharedFund());

    expect(fundLineCurrent(core)).toBe(60);
    expect(fundLineWhatIf(core, EMPTY_WHAT_IF)).toBe(60);
  });

  it('spreads a fund percent across its lines in proportion to their current split', () => {
    const [core] = fundLines(sharedFund());

    const state = setFundPercent(EMPTY_WHAT_IF, core, 40);

    expect(state.percents).toEqual({
      [lineKey(core.lines[0])]: 20,
      [lineKey(core.lines[1])]: 20,
    });
    expect(fundLineWhatIf(core, state)).toBe(40);
  });

  it('clears the edit when the fund goes back to its current percent', () => {
    const [core] = fundLines(sharedFund());

    const state = setFundPercent(setFundPercent(EMPTY_WHAT_IF, core, 40), core, 60);

    expect(state.percents).toEqual({});
  });

  it('cannot be edited when one of its lines is Unsplit', () => {
    const [core] = fundLines(
      groupPositions([
        staffingLine({ accountCode: 'A', distributionPercent: 60 }),
        staffingLine({ accountCode: 'B', earnCodeShare: null, earnCodeStatus: 'Unsplit' }),
      ])[0]
    );

    expect(fundLineCurrent(core)).toBeNull();
    expect(fundLineWhatIf(core, EMPTY_WHAT_IF)).toBeNull();
  });
});

describe('staffingExportRows per fund', () => {
  it('emits one row per person per fund', () => {
    const positions = groupPositions([
      staffingLine({ accountCode: 'A', activity: '202037', distributionPercent: 30 }),
      staffingLine({ accountCode: 'B', activity: '900095', distributionPercent: 70 }),
    ]);

    const rows = staffingExportRows(positions, EMPTY_WHAT_IF, false);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      activity: '202037, 900095',
      currentPercent: 100,
      fundCode: '13U00',
    });
  });
});

const funds = (codes: string[]) => ({ ...NO_FILTERS, funds: codes });

describe('line filters', () => {
  it('matches any value within a filter and every filter across them', () => {
    const line = staffingLine({ activity: '202037', projectId: 'K30ABC' });
    const both = (fund: string) => ({ ...NO_FILTERS, activities: ['202037'], funds: [fund] });

    expect(matchesFilters(line, NO_FILTERS)).toBe(true);
    expect(matchesFilters(line, funds(['13U00', '13U02']))).toBe(true);
    expect(matchesFilters(line, both('13U00'))).toBe(true);
    expect(matchesFilters(line, both('13U02'))).toBe(false);
  });

  it('does not match a blank activity or project against a picked one', () => {
    expect(
      matchesFilters(staffingLine({ activity: null }), { ...NO_FILTERS, activities: ['202037'] })
    ).toBe(false);
    expect(
      matchesFilters(staffingLine({ projectId: '' }), { ...NO_FILTERS, projects: ['K30ABC'] })
    ).toBe(false);
  });

  it('counts a matching outside line only with includeOutside', () => {
    const [inside, outside] = insideOutside()[0].lines;

    expect(countsInView(outside, true, funds(['13U02']))).toBe(true);
    expect(countsInView(outside, false, funds(['13U02']))).toBe(false);
    expect(countsInView(inside, true, funds(['13U02']))).toBe(false);
  });

  it('totals only matching lines but keeps what-if added lines', () => {
    const positions = insideOutside();
    const state = edit({}, [
      {
        activity: null,
        fundCode: '19977',
        fundDescription: null,
        id: 'x',
        percent: 10,
        positionKey: positions[0].key,
      },
    ]);
    const codes = (s: WhatIfState) =>
      fundTotals(positions, { filters: funds(['13U02']), includeOutside: true, state: s }).rows.map(
        (r) => r.fundCode
      );

    expect(codes(EMPTY_WHAT_IF)).toEqual(['13U02']);
    expect(codes(state)).toEqual(['13U02', '19977']);
  });

  it('sums the share of pay a filter hides', () => {
    const [smith] = insideOutside();

    expect(hiddenShare(smith, EMPTY_WHAT_IF, true, funds(['13U00']))).toEqual({
      current: 40,
      funds: 1,
      whatIf: 40,
    });
    expect(hiddenShare(smith, EMPTY_WHAT_IF, true, NO_FILTERS)).toBeNull();
  });

  it('keeps positions with at least one line in view', () => {
    const positions = groupPositions([
      ...insideOutside()[0].lines,
      staffingLine({ accountCode: 'C', employeeId: '2', name: 'Lee,Sam', positionNumber: '40000002' }),
    ]);

    expect(positionsInView(positions, false, funds(['13U02']), EMPTY_WHAT_IF)).toEqual([]);
    expect(positionsInView(positions, true, funds(['13U02']), EMPTY_WHAT_IF).map((p) => p.name)).toEqual([
      'Smith,Pat',
    ]);
  });

  it('exports only matching funds unless the position is edited', () => {
    const positions = insideOutside();
    const [inside] = positions[0].lines;
    const codes = (state: WhatIfState) =>
      staffingExportRows(positions, state, true, funds(['13U02'])).map((r) => r.fundCode);

    expect(codes(EMPTY_WHAT_IF)).toEqual(['13U02']);
    expect(codes(edit({ [lineKey(inside)]: 50 }))).toEqual(['13U00', '13U02']);
  });

  it('offers distinct sorted values from the lines, plus picked values not on them', () => {
    const lines = [
      staffingLine({
        activity: '202037',
        fundCode: '13U02',
        fundDescription: 'Other Core',
        projectDescription: 'Corn',
        projectId: 'K30ABC',
      }),
      staffingLine({ activity: null, fundCode: '13U00', projectId: '' }),
      staffingLine({ activity: '202037', fundCode: '13U00' }),
      staffingLine({ fundCode: null }),
    ];

    const options = lineFilterOptions(lines, funds(['99999']));

    expect(options.funds).toEqual([
      { label: '13U00 - Core', value: '13U00' },
      { label: '13U02 - Other Core', value: '13U02' },
      { label: '99999', value: '99999' },
    ]);
    expect(options.activities).toEqual([{ label: '202037', value: '202037' }]);
    expect(options.projects).toEqual([{ label: 'K30ABC - Corn', value: 'K30ABC' }]);
  });
});

describe('activity names', () => {
  it('labels an activity with its name when the line has one', () => {
    const options = lineFilterOptions(
      [
        staffingLine({ activity: '202037', activityDescription: 'Base Funded Staff' }),
        staffingLine({ activity: '202038' }),
      ],
      NO_FILTERS
    );

    expect(options.activities).toEqual([
      { label: '202037 - Base Funded Staff', value: '202037' },
      { label: '202038', value: '202038' },
    ]);
  });
});

describe('what-if added lines under filters', () => {
  it('keeps a position whose added line matches the filters', () => {
    const [smith] = insideOutside();
    const state = edit({}, [
      {
        activity: null,
        fundCode: '19977',
        fundDescription: null,
        id: 'x',
        percent: 10,
        positionKey: smith.key,
      },
    ]);

    expect(positionsInView([smith], false, funds(['19977']), state)).toEqual([smith]);
    expect(positionsInView([smith], false, funds(['19977']), EMPTY_WHAT_IF)).toEqual([]);
    expect(positionsInView([smith], false, funds(['19900']), state)).toEqual([]);
  });
});
