import { cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProposedChanges } from '@/components/projections/ProposedChanges.tsx';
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
  monthlySalary: null,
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
function setup(edits: PlanEdit[], blockedReason: string | null = null) {
  const onApply = vi.fn();
  const onDiscard = vi.fn();
  const session = createProjectionSession(createSalaryExample());
  const view = (current = session) => (
    <ProposedChanges
      blockedReason={blockedReason}
      edits={edits}
      lookups={lookups}
      onApply={onApply}
      onDiscard={onDiscard}
      session={current}
    />
  );
  return { onApply, onDiscard, session, view, ...render(view()) };
}
const apply = () => screen.getByRole('button', { name: 'Apply to draft' });

describe('ProposedChanges', () => {
  it('shows the edit, the effect and both actions', async () => {
    const { onApply, onDiscard } = setup([endInApril]);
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
    await userEvent.click(apply());
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onApply.mock.calls[0][0].draft.content.appointments[0].endDate).toBe(
      '2026-04-30'
    );
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });

  it('shows something new without a Now column', () => {
    setup([sequencer]);
    const edit = within(
      screen.getByRole('article', { name: 'New expense: Sequencer' })
    );
    edit.getByRole('rowheader', { name: 'Amount' });
    edit.getByRole('columnheader', { name: 'Proposed' });
    expect(edit.queryByRole('columnheader', { name: 'Now' })).toBeNull();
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
  });
});
