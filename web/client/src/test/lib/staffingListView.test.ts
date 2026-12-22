import { describe, expect, it } from 'vitest';
import {
  EMPTY_WHAT_IF,
  groupPositions,
  lineKey,
  NO_FILTERS,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import {
  isOffHundred,
  positionFunds,
  setAddedPercent,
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

  it('leaves out funds only charged outside the picked departments unless asked', () => {
    const [smith] = groupPositions([
      staffingLine({ accountCode: 'A' }),
      staffingLine({ accountCode: 'B', fundCode: '13U02', inSelection: false }),
    ]);

    expect(positionFunds(smith, EMPTY_WHAT_IF, false)).toEqual(['13U00']);
  });

  it('leaves out funds a filter hides', () => {
    const [smith] = groupPositions([
      staffingLine({ accountCode: 'A' }),
      staffingLine({ accountCode: 'B', fundCode: '13U02' }),
    ]);

    expect(positionFunds(smith, EMPTY_WHAT_IF, true, { ...NO_FILTERS, funds: ['13U02'] })).toEqual([
      '13U02',
    ]);
  });
});

describe('isOffHundred', () => {
  it('flags a position whose what-if distribution is not 100%', () => {
    const list = positions();
    const state: WhatIfState = { added: [], percents: { [lineKey(list[0].lines[0])]: 90 } };

    expect(list.filter((p) => isOffHundred(p, state)).map((p) => p.name)).toEqual(['Lee,Sam']);
  });

  it('does not flag positions at 100%', () => {
    expect(positions().filter((p) => isOffHundred(p, EMPTY_WHAT_IF))).toEqual([]);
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

  it('ignores changes saved for positions not shown', () => {
    const state: WhatIfState = { added: [added('99|99', 'x')], percents: { '99|99|Z|': 10 } };

    expect(whatIfChangeCount(positions(), state)).toEqual({ changes: 0, positions: 0 });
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
