import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProposedChanges } from '@/components/projections/ProposedChanges.tsx';
import { formatCurrency } from '@/lib/currency.ts';
import { EQUIPMENT_CATEGORY } from '@/lib/piProjection.ts';
import type { PlanEdit } from '@/lib/planEdits.ts';
import { createProjectionSession } from '@/lib/projectionWorkspace.ts';
import {
  createAppointmentLookupsExample,
  createSalaryExample,
} from '@/test/fixtures/projections.ts';

afterEach(cleanup);

const lookups = createAppointmentLookupsExample();
const endInApril: PlanEdit = {
  appointmentId: 101,
  cbrRate: null,
  clearEndDate: false,
  colaMonth: null,
  colaRate: null,
  endDate: '2026-04-30',
  feeRemissionMonthly: null,
  fte: null,
  salary: null,
  startDate: null,
  type: 'changeAppointment',
};
const sequencer: PlanEdit = {
  amount: 40_000,
  description: 'Sequencer',
  endMonth: null,
  expenditureCategory: EQUIPMENT_CATEGORY,
  fundingSourceId: 1,
  kind: 'OneTime',
  startMonth: '2026-04-01',
  type: 'addExpense',
};
const postdoc: PlanEdit = {
  cbrRate: null,
  colaMonth: null,
  colaRate: null,
  endDate: null,
  feeRemissionMonthly: 1900,
  fte: null,
  funding: [{ fundingSourceId: 1, percent: 1 }],
  name: 'Postdoc',
  salary: { amount: 8000, period: 'Monthly' },
  startDate: '2026-03-01',
  title: null,
  type: 'addAppointment',
};
const cells = (table: HTMLElement, label: string) =>
  within(within(table).getByRole('row', { name: new RegExp(`^${label}`) }))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);
function setup(edits: PlanEdit[], blockedReason: string | null = null) {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  const session = createProjectionSession(createSalaryExample());
  const view = (current = session) => (
    <ProposedChanges
      blockedReason={blockedReason}
      edits={edits}
      lookups={lookups}
      onApply={onApply}
      onCancel={onCancel}
      session={current}
    />
  );
  return { onApply, onCancel, session, view, ...render(view()) };
}
const apply = () => screen.getByRole('button', { name: 'Apply' });

describe('ProposedChanges', () => {
  it('shows the edit, the effect and both actions', async () => {
    const { onApply, onCancel } = setup([endInApril]);
    screen.getByRole('heading', { name: 'Proposed changes (not applied)' });
    const edit = within(
      screen.getByRole('article', { name: 'Change Alex Example' })
    );
    edit.getByRole('heading', { name: 'Change Alex Example' });
    edit.getByRole('rowheader', { name: 'Appointment end date' });
    edit.getByRole('columnheader', { name: 'Now' });
    edit.getByRole('columnheader', { name: 'Proposed' });
    screen.getByRole('heading', { name: 'Effect, calculated by Walter' });
    // Ending Alex early changes both sources he is paid from.
    expect(
      screen.getAllByRole('rowheader', { name: 'Balance at end of plan' })
    ).toHaveLength(2);
    const effect = screen.getByRole('table', { name: 'Effect on Project A' });
    expect(cells(effect, 'Balance at end of plan')).toEqual([
      formatCurrency(5000),
      formatCurrency(10_000),
    ]);
    expect(cells(effect, 'Runs short')).toEqual(['Never', 'Never']);
    expect(
      cells(
        screen.getByRole('table', { name: 'Change Alex Example' }),
        'Appointment end date'
      )
    ).toEqual(['Jun 30, 2026', 'Apr 30, 2026']);
    await userEvent.click(apply());
    expect(onApply).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows something new without a Now column', () => {
    setup([sequencer]);
    const edit = within(
      screen.getByRole('article', {
        name: 'New expense on Project A: Sequencer',
      })
    );
    edit.getByRole('rowheader', { name: 'Amount' });
    edit.getByRole('columnheader', { name: 'Proposed' });
    expect(edit.queryByRole('columnheader', { name: 'Now' })).toBeNull();
  });

  it('puts funding problems first and highlights them with negative amounts', () => {
    setup([sequencer]);
    const problems = screen.getByRole('list', {
      name: 'Funding problems to check',
    });
    expect(problems).toHaveTextContent('Project A: Runs short from Apr 2026');
    expect(
      problems.compareDocumentPosition(
        screen.getByRole('article', {
          name: 'New expense on Project A: Sequencer',
        })
      )
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    const effect = within(
      screen.getByRole('table', { name: 'Effect on Project A' })
    );
    const [, first, second] = effect.getAllByRole('row');
    expect(first).toHaveTextContent('Runs short');
    expect(second).toHaveTextContent('Balance at end of plan');
    for (const row of [first, second]) {
      const [before, after] = within(row).getAllByRole('cell');
      expect(before).not.toHaveClass('text-error');
      expect(after).toHaveClass('text-error');
    }
  });

  it('shows no problems when the changes cause none', () => {
    setup([endInApril]);
    expect(screen.queryByText('Funding problems to check')).toBeNull();
    const effect = screen.getByRole('table', { name: 'Effect on Project A' });
    expect(effect.querySelector('.text-error')).toBeNull();
  });

  it('disables Apply and shows the reason when blocked', () => {
    setup([endInApril], 'Apply or cancel your open editor first.');
    expect(apply()).toBeDisabled();
    screen.getByText('Apply or cancel your open editor first.');
  });

  it('recalculates when the draft changes and blocks an edit that no longer applies', () => {
    const { rerender, session, view } = setup([endInApril]);
    expect(apply()).toBeEnabled();
    rerender(
      view({
        ...session,
        draft: {
          ...session.draft,
          content: { ...session.draft.content, appointments: [] },
        },
        revision: session.revision + 1,
      })
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This appointment is no longer in the plan.'
    );
    expect(apply()).toBeDisabled();
  });

  it('says there is nothing to review for a proposal that changes nothing', () => {
    setup([{ ...endInApril, endDate: null }]);
    screen.getByText('No changes to review.');
    expect(apply()).toBeDisabled();
    expect(
      screen.queryByRole('heading', { name: 'Effect, calculated by Walter' })
    ).toBeNull();
  });

  it('marks Walter defaults and lists a warning the proposal adds', () => {
    setup([postdoc]);
    const edit = within(
      screen.getByRole('article', { name: 'New appointment: Postdoc' })
    );
    expect(
      edit.getByRole('row', { name: /^Appointment FTE/ })
    ).toHaveTextContent('Walter default');
    expect(
      edit.getByRole('row', { name: /^Appointment start date/ })
    ).not.toHaveTextContent('Walter default');
    expect(
      screen.getByRole('list', { name: 'Funding problems to check' })
    ).toHaveTextContent('Postdoc: Unallocated');
    expect(screen.queryByText('Cleared:')).toBeNull();
  });

  it('says so when the changes move no balance', () => {
    // The plan ends in December 2026, so a 2027 hire costs it nothing.
    setup([{ ...postdoc, startDate: '2027-03-01' }]);
    screen.getByRole('heading', { name: 'Effect, calculated by Walter' });
    screen.getByText('No change to end-of-plan balances or warnings.');
    expect(apply()).toBeEnabled();
  });
});
