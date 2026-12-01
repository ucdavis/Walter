import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_WHAT_IF, groupPositions, lineKey, type WhatIfState } from '@/lib/staffingList.ts';
import {
  loadWhatIf,
  pruneStale,
  saveWhatIf,
  whatIfStorageKey,
} from '@/lib/staffingWhatIfStorage.ts';
import { staffingLine } from '@/test/fixtures/staffingList.ts';

const added = (positionKey: string, id: string) => ({
  activity: null,
  fundCode: '75172',
  fundDescription: null,
  id,
  percent: 10,
  positionKey,
});

beforeEach(() => {
  localStorage.clear();
});

describe('whatIfStorageKey', () => {
  it('builds the same key regardless of selection order', () => {
    expect(whatIfStorageKey('u1', { codes: ['B', 'A'], kind: 'departments' })).toBe(
      whatIfStorageKey('u1', { codes: ['A', 'B'], kind: 'departments' })
    );
    expect(whatIfStorageKey('u1', { ids: ['2', '1'], kind: 'employees' })).toBe(
      'walter:staffing-list:u1:employees:1,2'
    );
  });
});

describe('loadWhatIf and saveWhatIf', () => {
  it('round-trips state through localStorage', () => {
    const state: WhatIfState = { added: [added('1|2', 'x')], percents: { a: 40 } };

    saveWhatIf('k', state);

    expect(loadWhatIf('k')).toEqual(state);
  });

  it('returns an empty state for corrupt JSON', () => {
    localStorage.setItem('k', '{not json');

    expect(loadWhatIf('k')).toEqual(EMPTY_WHAT_IF);
  });

  it('returns an empty state for JSON of the wrong shape', () => {
    localStorage.setItem('k', '[1,2]');

    expect(loadWhatIf('k')).toEqual(EMPTY_WHAT_IF);
  });

  it('removes the key when the state is empty', () => {
    localStorage.setItem('k', 'old');

    saveWhatIf('k', EMPTY_WHAT_IF);

    expect(localStorage.getItem('k')).toBeNull();
  });
});

describe('pruneStale', () => {
  it('drops edits and added lines whose line or position is gone and counts them', () => {
    const positions = groupPositions([staffingLine({ accountCode: 'A' })]);
    const live = lineKey(positions[0].lines[0]);
    const state: WhatIfState = {
      added: [added(positions[0].key, 'keep'), added('99|99', 'gone')],
      percents: { '99|99|Z|': 10, [live]: 40 },
    };

    const result = pruneStale(state, positions);

    expect(result.dropped).toBe(2);
    expect(result.state).toEqual({ added: [added(positions[0].key, 'keep')], percents: { [live]: 40 } });
  });

  it('drops edits on lines that can no longer be costed', () => {
    const positions = groupPositions([
      staffingLine({ accountCode: 'A', earnCodeShare: null, earnCodeStatus: 'Unsplit' }),
    ]);
    const state: WhatIfState = { added: [], percents: { [lineKey(positions[0].lines[0])]: 40 } };

    expect(pruneStale(state, positions).dropped).toBe(1);
  });
});
