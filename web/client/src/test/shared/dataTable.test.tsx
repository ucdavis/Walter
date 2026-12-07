import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/shared/DataTable.tsx';

afterEach(() => {
  cleanup();
  document.body.style.overflow = '';
  document.body.style.paddingRight = '';
});

type Row = { name: string; value: number };

const columns: ColumnDef<Row>[] = [
  { accessorKey: 'name', header: 'Name' },
  { accessorKey: 'value', header: 'Value' },
];

describe('DataTable expandable overlay', () => {
  it('sorts columns with Enter and Space and exposes the direction', async () => {
    const user = userEvent.setup();
    render(
      <DataTable
        columns={columns}
        data={[
          { name: 'B', value: 2 },
          { name: 'A', value: 1 },
        ]}
        expandable={false}
        globalFilter="none"
      />
    );
    const header = screen.getByRole('columnheader', { name: 'Name' });
    await user.tab();
    expect(
      screen.getByRole('region', { name: 'Table scroll area' })
    ).toHaveFocus();
    await user.tab();
    expect(header).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('A');
    await user.keyboard(' ');
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('B');
  });
  it('exposes a named search and clears its filter with the keyboard', async () => {
    const user = userEvent.setup();
    render(
      <DataTable
        columns={columns}
        data={[
          { name: 'Row1', value: 1 },
          { name: 'Row2', value: 2 },
        ]}
      />
    );
    const search = screen.getByRole('textbox', {
      name: 'Search all columns...',
    });
    await user.type(search, 'Row1');
    expect(screen.queryByText('Row2')).not.toBeInTheDocument();
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'Clear table search' })
    ).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(search).toHaveValue('');
    expect(screen.getByText('Row2')).toBeInTheDocument();
  });
  it('expands into an overlay and locks body scroll', async () => {
    const user = userEvent.setup();

    render(<DataTable columns={columns} data={[{ name: 'Row1', value: 1 }]} />);

    await user.click(screen.getByRole('button', { name: /expand table/i }));

    expect(
      screen.getByRole('button', { name: /collapse table/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId('datatable-backdrop')).toBeInTheDocument();

    await waitFor(() => expect(document.body.style.overflow).toBe('hidden'));
  });

  it('preserves filter, sorting, and pagination across expand/collapse', async () => {
    const user = userEvent.setup();

    render(
      <DataTable
        columns={columns}
        data={[
          { name: 'Row1', value: 1 },
          { name: 'Row2', value: 2 },
        ]}
        initialState={{ pagination: { pageSize: 1 } }}
      />
    );

    const searchInput = screen.getByPlaceholderText('Search all columns...');
    await user.type(searchInput, 'Row');

    await user.click(screen.getByRole('columnheader', { name: /^name$/i }));
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );

    await user.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('Row2')).toBeInTheDocument();
    expect(screen.queryByText('Row1')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /expand table/i }));
    await user.click(screen.getByRole('button', { name: /collapse table/i }));

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /expand table/i })
      ).toBeVisible()
    );

    expect(screen.getByPlaceholderText('Search all columns...')).toHaveValue(
      'Row'
    );
    expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );
    expect(screen.getByText('Row2')).toBeInTheDocument();
    expect(screen.queryByText('Row1')).not.toBeInTheDocument();
  });

  it('closes on Escape or backdrop click and restores focus', async () => {
    const user = userEvent.setup();

    render(<DataTable columns={columns} data={[{ name: 'Row1', value: 1 }]} />);

    await user.click(screen.getByRole('button', { name: /expand table/i }));
    await waitFor(() => expect(document.body.style.overflow).toBe('hidden'));

    await user.click(screen.getByTestId('datatable-backdrop'));
    await waitFor(() => expect(document.body.style.overflow).toBe(''));

    const expandButtonAfterBackdropClose = screen.getByRole('button', {
      name: /expand table/i,
    });
    await waitFor(() => expect(expandButtonAfterBackdropClose).toHaveFocus());

    await user.click(expandButtonAfterBackdropClose);
    await waitFor(() => expect(document.body.style.overflow).toBe('hidden'));

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await waitFor(() => expect(document.body.style.overflow).toBe(''));

    const expandButtonAfterEscapeClose = screen.getByRole('button', {
      name: /expand table/i,
    });
    await waitFor(() => expect(expandButtonAfterEscapeClose).toHaveFocus());
  });
});

describe('DataTable tableActions', () => {
  it('renders tableActions in the toolbar', () => {
    render(
      <DataTable
        columns={columns}
        data={[{ name: 'Row1', value: 1 }]}
        expandable={false}
        tableActions={<button type="button">Custom Action</button>}
      />
    );

    expect(
      screen.getByRole('button', { name: 'Custom Action' })
    ).toBeInTheDocument();
  });

  it('renders tableActions from the live table state', async () => {
    const user = userEvent.setup();

    render(
      <DataTable
        columns={columns}
        data={[
          { name: 'Row1', value: 1 },
          { name: 'Row2', value: 2 },
        ]}
        expandable={false}
        tableActions={(table) =>
          table.getState().globalFilter ? (
            <button type="button">Filtered Action</button>
          ) : null
        }
      />
    );

    expect(
      screen.queryByRole('button', { name: 'Filtered Action' })
    ).not.toBeInTheDocument();

    await user.type(
      screen.getByPlaceholderText('Search all columns...'),
      'Row1'
    );

    expect(
      screen.getByRole('button', { name: 'Filtered Action' })
    ).toBeInTheDocument();
  });
});

describe('DataTable row expansion', () => {
  it('shows an expand-all toggle and expands/collapses all rows', async () => {
    const user = userEvent.setup();

    render(
      <DataTable
        columns={columns}
        data={[
          { name: 'Row1', value: 1 },
          { name: 'Row2', value: 2 },
        ]}
        expandable={false}
        globalFilter="none"
        pagination="off"
        renderSubComponent={({ row }) => (
          <div>{`Expanded ${row.original.name}`}</div>
        )}
      />
    );

    const expandAllButton = screen.getByRole('button', {
      name: /expand all rows/i,
    });
    expect(expandAllButton).toHaveTextContent('Expand all');

    await user.click(expandAllButton);
    expect(screen.getByText('Expanded Row1')).toBeInTheDocument();
    expect(screen.getByText('Expanded Row2')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /collapse all rows/i })
    ).toHaveTextContent('Collapse all');

    await user.click(
      screen.getByRole('button', { name: /collapse all rows/i })
    );
    expect(screen.queryByText('Expanded Row1')).not.toBeInTheDocument();
    expect(screen.queryByText('Expanded Row2')).not.toBeInTheDocument();
  });

  it('renders a sub component row when expanded', async () => {
    const user = userEvent.setup();

    render(
      <DataTable
        columns={columns}
        data={[{ name: 'Row1', value: 1 }]}
        expandable={false}
        getRowProps={(row) => ({
          className: 'cursor-pointer',
          onClick: () => row.toggleExpanded(),
        })}
        globalFilter="none"
        pagination="off"
        renderSubComponent={({ row }) => (
          <div>{`Expanded ${row.original.name}`}</div>
        )}
      />
    );

    expect(screen.queryByText('Expanded Row1')).not.toBeInTheDocument();

    await user.click(screen.getByText('Row1'));
    expect(screen.getByText('Expanded Row1')).toBeInTheDocument();

    await user.click(screen.getByText('Row1'));
    expect(screen.queryByText('Expanded Row1')).not.toBeInTheDocument();
  });
});
