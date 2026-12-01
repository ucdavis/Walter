import { describe, expect, it } from 'vitest';
import {
  EMPTY_WHAT_IF,
  groupPositions,
  lineKey,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import {
  applyPill,
  positionFunds,
  setAddedPercent,
  sortPositions,
  summarizePositions,
  whatIfChangeCount,
} from '@/lib/staffingListView.ts';
import { staffingLine } from '@/test/fixtures/staffingList.ts';

const added = (positionKey: string, id: string, fundCode = '75172', percent = 10) => ({
  activity: null,
  fundCode,
  fundDescription: null,
  id,
  percent,
  positionKey,
});

// Smith: 3 funds, $180k; Lee: 1 fund, $90k, no CBR row.
const positions = () =>
  groupPositions([
    staffingLine({ accountCode: 'A', distributionPercent: 50 }),
    staffingLine({ accountCode: 'B', distributionPercent: 30, fundCode: '13U02' }),
    staffingLine({ accountCode: 'C', distributionPercent: 20, fundCode: '19977' }),
    staffingLine({
      accountCode: 'D',
      compositeBenefitRate: null,
      employeeId: '20000002',
      fte: 0.5,
      monthlyRate: 15_000,
      name: 'Lee,Sam',
      positionNumber: '40000002',
    }),
  ]);

describe('positionFunds', () => {
  it('lists distinct fund codes of the lines, then added lines', () => {
    const [, smith] = positions();
    const state: WhatIfState = { added: [added(smith.key, 'x', '75172')], percents: {} };

    expect(positionFunds(smith, state)).toEqual(['13U00', '13U02', '19977', '75172']);
  });
});

describe('applyPill', () => {
  it('keeps everything for all', () => {
    expect(applyPill(positions(), 'all', EMPTY_WHAT_IF)).toHaveLength(2);
  });

  it('keeps edited positions for changed', () => {
    const list = positions();
    const state: WhatIfState = { added: [], percents: { [lineKey(list[1].lines[0])]: 40 } };

    expect(applyPill(list, 'changed', state).map((p) => p.name)).toEqual(['Smith,Pat']);
  });

  it('keeps positions split across 3 or more funds', () => {
    expect(applyPill(positions(), 'split', EMPTY_WHAT_IF).map((p) => p.name)).toEqual(['Smith,Pat']);
  });

  it('keeps positions whose what-if distribution is not 100%', () => {
    const list = positions();
    const state: WhatIfState = { added: [], percents: { [lineKey(list[0].lines[0])]: 90 } };

    expect(applyPill(list, 'unbalanced', state).map((p) => p.name)).toEqual(['Lee,Sam']);
  });
});

describe('sortPositions', () => {
  it('sorts by name', () => {
    expect(sortPositions(positions(), 'name', EMPTY_WHAT_IF).map((p) => p.name)).toEqual([
      'Lee,Sam',
      'Smith,Pat',
    ]);
  });

  it('sorts by total cost, highest first', () => {
    expect(sortPositions(positions(), 'cost', EMPTY_WHAT_IF).map((p) => p.name)).toEqual([
      'Smith,Pat',
      'Lee,Sam',
    ]);
  });

  it('sorts by most funding lines', () => {
    expect(sortPositions(positions(), 'lines', EMPTY_WHAT_IF).map((p) => p.name)).toEqual([
      'Smith,Pat',
      'Lee,Sam',
    ]);
  });

  it('puts changed positions first, then by name', () => {
    const list = positions();
    const state: WhatIfState = { added: [added(list[1].key, 'x')], percents: {} };

    expect(sortPositions(list, 'changed', state).map((p) => p.name)).toEqual([
      'Smith,Pat',
      'Lee,Sam',
    ]);
  });
});

describe('whatIfChangeCount', () => {
  it('counts edited lines and added lines, and the positions they touch', () => {
    const list = positions();
    const [lee, smith] = list;
    const state: WhatIfState = {
      added: [added(smith.key, 'x')],
      percents: {
        [lineKey(lee.lines[0])]: 90,
        [lineKey(smith.lines[0])]: 40,
        [lineKey(smith.lines[1])]: 40,
      },
    };

    expect(whatIfChangeCount(list, state)).toEqual({ changes: 4, positions: 2 });
  });
});

describe('summarizePositions', () => {
  it('totals positions, people, FTE, salary, benefits and cost', () => {
    expect(summarizePositions(positions())).toEqual({
      annualBenefits: 60_000,
      annualSalary: 210_000,
      fte: 1.5,
      missingRateCount: 1,
      people: 2,
      positions: 2,
      totalCost: 270_000,
    });
  });
});

describe('setAddedPercent', () => {
  it('changes the percent of one added line', () => {
    const state: WhatIfState = { added: [added('1|2', 'x'), added('1|2', 'y')], percents: {} };

    expect(setAddedPercent(state, 'y', 25).added.map((a) => a.percent)).toEqual([10, 25]);
  });
});
