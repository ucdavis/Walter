import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChangeTable } from '@/components/projections/ChangeTable.tsx';

afterEach(cleanup);

describe('ChangeTable', () => {
  it('shows before and after under the given headings', () => {
    render(
      <ChangeTable
        afterHeading="Your plan"
        beforeHeading="Source"
        label="Assumption"
        rows={[{ after: '75%', before: '50%', label: 'Appointment FTE' }]}
      />
    );
    const table = screen.getByRole('table', { name: 'Assumption' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((heading) => heading.textContent)
    ).toEqual(['Assumption', 'Source', 'Your plan']);
    expect(
      within(table).getByRole('row', { name: /Appointment FTE/ })
    ).toHaveTextContent('Appointment FTE50%75%');
    expect(
      screen.getByRole('region', { name: 'Assumption comparison' })
    ).toBeVisible();
  });

  it('hides the before column, and shows a dash, note and action', () => {
    render(
      <ChangeTable
        afterHeading="Your plan"
        label="Assumption"
        rows={[
          {
            action: <button type="button">Use source</button>,
            after: null,
            before: '1',
            label: 'End',
            note: 'Walter default',
          },
        ]}
      />
    );
    expect(screen.queryByText('1')).toBeNull();
    expect(screen.getByText('—')).toBeVisible();
    expect(screen.getByText('Walter default')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Use source' })).toBeVisible();
    expect(
      screen.getByRole('columnheader', { name: 'Action' })
    ).toBeInTheDocument();
  });

  it('renders nothing without rows', () => {
    const { container } = render(
      <ChangeTable afterHeading="Your plan" label="Assumption" rows={[]} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
