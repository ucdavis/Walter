import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AppliedChanges } from '@/components/projections/AppliedChanges.tsx';

afterEach(cleanup);

describe('AppliedChanges', () => {
  it('lists each change with its values, leaving out Walter defaults', () => {
    render(
      <AppliedChanges
        changes={[
          {
            kind: 'added',
            rows: [
              { after: '$8,000', before: null, label: 'Monthly pay' },
              {
                after: '100%',
                before: null,
                label: 'Appointment FTE',
                note: 'Walter default',
              },
            ],
            title: 'New appointment: Postdoc',
          },
          {
            kind: 'changed',
            rows: [
              {
                after: '$40,000',
                before: '$30,000',
                label: 'Salaries available',
              },
              { after: null, before: 'Jun 2027', label: 'Ends' },
            ],
            title: 'Move budget on Grant',
          },
          { kind: 'removed', rows: [], title: 'Remove Alex Example' },
        ]}
      />
    );
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent)
    ).toEqual([
      'New appointment: Postdoc Monthly pay: $8,000',
      'Move budget on Grant Salaries available: $30,000 to $40,000; Ends: Jun 2027 to none',
      'Remove Alex Example',
    ]);
  });
});
