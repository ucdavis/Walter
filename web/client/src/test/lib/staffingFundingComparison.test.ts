import { describe, expect, it } from 'vitest';
import {
  EMPTY_WHAT_IF,
  fundTotals,
  groupPositions,
  lineKey,
  positionKey,
  type WhatIfState,
} from '@/lib/staffingList.ts';
import { fundingComparison } from '@/lib/staffingFundingComparison.ts';
import type { DepartmentBalanceRow } from '@/queries/departmentBalances.ts';
import type { StaffingLine } from '@/queries/staffingList.ts';
import { staffingLine } from '@/test/fixtures/staffingList.ts';

const balance = (
  fund: string,
  fundDesc: string,
  endingBalance: number
): DepartmentBalanceRow => ({
  assets: 0,
  endingBalance,
  expenses: 0,
  fund,
  fundDesc,
  liabilities: 0,
  netPosition: 0,
  revenue: 0,
});

const totalsFor = (lines: StaffingLine[], state: WhatIfState = EMPTY_WHAT_IF) =>
  fundTotals(groupPositions(lines), { includeOutside: false, state });

// $10k/month at FTE 1 with a 50% CBR: $180k total cost, all on 13U00.
const onePosition = () => totalsFor([staffingLine()]);

describe('fundingComparison', () => {
  it('matches appropriations to fund totals and subtracts what-if cost', () => {
    const result = fundingComparison(onePosition(), [
      balance('13U00', 'Core', 200_000),
    ]);

    expect(result.rows).toEqual([
      {
        appropriations: 200_000,
        change: 0,
        current: 180_000,
        fundCode: '13U00',
        fundDescription: 'Core',
        staffingBalance: 20_000,
        whatIf: 180_000,
      },
    ]);
  });

  it('lists a fund with appropriations and no one paid from it', () => {
    const result = fundingComparison(onePosition(), [
      balance('13U00', 'Core', 200_000),
      balance('13U20', 'ICR', 40_000),
    ]);

    expect(result.rows[1]).toEqual({
      appropriations: 40_000,
      change: 0,
      current: 0,
      fundCode: '13U20',
      fundDescription: 'ICR',
      staffingBalance: 40_000,
      whatIf: 0,
    });
  });

  it('shows a fund with cost and no appropriations as fully over', () => {
    const result = fundingComparison(onePosition(), []);

    expect(result.rows[0]).toMatchObject({
      appropriations: 0,
      staffingBalance: -180_000,
    });
    expect(result.fundsOver).toBe(1);
  });

  it('sorts by fund code with no-fund lines last', () => {
    const totals = totalsFor([
      staffingLine({
        accountCode: 'A',
        distributionPercent: 50,
        fundCode: '13U20',
      }),
      staffingLine({
        accountCode: 'B',
        distributionPercent: 30,
        fundCode: null,
      }),
      staffingLine({
        accountCode: 'C',
        distributionPercent: 20,
        fundCode: '13U00',
      }),
    ]);

    const result = fundingComparison(totals, []);

    expect(result.rows.map((r) => r.fundCode)).toEqual(['13U00', '13U20', '']);
  });

  it('totals every column and counts only funds more than 50 cents over', () => {
    const result = fundingComparison(onePosition(), [
      balance('13U00', 'Core', 179_999.6),
      balance('13U02', 'Other Core', 10_000),
    ]);

    expect(result.appropriations).toBeCloseTo(189_999.6);
    expect(result.staffingBalance).toBeCloseTo(9999.6);
    expect(result).toMatchObject({
      change: 0,
      current: 180_000,
      fundsOver: 0,
      whatIf: 180_000,
    });
  });

  it('uses what-if cost, not current cost, for the staffing balance', () => {
    const line = staffingLine();
    const state: WhatIfState = {
      added: [
        {
          activity: null,
          fundCode: '13U02',
          fundDescription: 'Other Core',
          id: 'added-1',
          percent: 50,
          positionKey: positionKey(line),
        },
      ],
      percents: { [lineKey(line)]: 50 },
    };

    const result = fundingComparison(totalsFor([line], state), [
      balance('13U00', 'Core', 200_000),
    ]);

    expect(result.rows.find((r) => r.fundCode === '13U00')).toMatchObject({
      current: 180_000,
      staffingBalance: 110_000,
      whatIf: 90_000,
    });
  });
});
