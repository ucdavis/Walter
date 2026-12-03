import { describe, expect, it } from 'vitest';
import { groupPositions, lineKey, type WhatIfState } from '@/lib/staffingList.ts';
import { pruneStale } from '@/lib/staffingWhatIfStorage.ts';
import { staffingLine } from '@/test/fixtures/staffingList.ts';

const added = (positionKey: string, id: string) => ({
  activity: null,
  fundCode: '75172',
  fundDescription: null,
  id,
  percent: 10,
  positionKey,
});

describe('pruneStale', () => {
  it('drops edits on shown positions whose line is gone and counts them', () => {
    const positions = groupPositions([staffingLine({ accountCode: 'A' })]);
    const live = lineKey(positions[0].lines[0]);
    const state: WhatIfState = {
      added: [added(positions[0].key, 'keep')],
      percents: { [`${positions[0].key}|Z|`]: 10, [live]: 40 },
    };

    const result = pruneStale(state, positions);

    expect(result.dropped).toBe(1);
    expect(result.state).toEqual({ added: [added(positions[0].key, 'keep')], percents: { [live]: 40 } });
  });

  it('keeps edits and added lines for positions not shown', () => {
    const positions = groupPositions([staffingLine({ accountCode: 'A' })]);
    const state: WhatIfState = { added: [added('99|99', 'other')], percents: { '99|99|Z|': 10 } };

    expect(pruneStale(state, positions)).toEqual({ dropped: 0, state });
  });

  it('drops edits on lines that can no longer be costed', () => {
    const positions = groupPositions([
      staffingLine({ accountCode: 'A', earnCodeShare: null, earnCodeStatus: 'Unsplit' }),
    ]);
    const state: WhatIfState = { added: [], percents: { [lineKey(positions[0].lines[0])]: 40 } };

    expect(pruneStale(state, positions).dropped).toBe(1);
  });
});
