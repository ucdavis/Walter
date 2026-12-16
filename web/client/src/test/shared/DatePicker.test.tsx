import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { DatePicker } from '@/shared/DatePicker.tsx';
import { chooseDate } from '@/test/helpers/datePicker.ts';

afterEach(cleanup);

describe('DatePicker navigation', () => {
  it('jumps to a future year and month without limiting selection to the current year', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const futureYear = new Date().getFullYear() + 5;
    render(<DatePicker id="date" label="From" onChange={onChange} value="" />);

    await user.click(screen.getByLabelText('From'));
    const calendar = within(screen.getByRole('dialog'));
    for (const button of calendar.getAllByRole('button')) {
      const text = button.textContent?.trim() ?? '';
      if (/^\d+$/.test(text)) {
        expect(button).toHaveAccessibleName(new RegExp(`\\b${text}\\b`));
      }
    }
    const year = calendar.getByRole('spinbutton', { name: 'Calendar year' });
    await user.clear(year);
    await user.type(year, String(futureYear));
    await user.tab();
    await user.selectOptions(
      calendar.getByRole('combobox', { name: 'Calendar month' }),
      '5'
    );
    await user.click(
      calendar.getByRole('button', {
        name: new RegExp(`June 15, ${futureYear}`),
      })
    );

    expect(onChange).toHaveBeenCalledWith(`${futureYear}-06-15`);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('preserves date limits after jumping years', async () => {
    const user = userEvent.setup();
    render(
      <DatePicker
        id="date"
        label="From"
        max="2032-06-15"
        onChange={vi.fn()}
        value=""
      />
    );

    await user.click(screen.getByLabelText('From'));
    const calendar = within(screen.getByRole('dialog'));
    const year = calendar.getByRole('spinbutton', { name: 'Calendar year' });
    await user.clear(year);
    await user.type(year, '2033');
    await user.tab();

    expect(
      calendar.getByRole('button', { name: /June 15, 2033/ })
    ).toBeDisabled();
  });

  it('keeps its calendar inside a modal and consumes Escape and Enter before the editor', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <dialog aria-label="Editor" open>
        <DatePicker label="Start date" onChange={onChange} value="2026-01-01" />
      </dialog>
    );
    const editor = screen.getByRole('dialog', { name: 'Editor' });
    await user.click(screen.getByLabelText('Start date'));
    const calendar = within(editor).getByRole('dialog', {
      name: 'Choose start date',
    });
    await waitFor(() =>
      expect(calendar.contains(document.activeElement)).toBe(true)
    );
    const year = within(calendar).getByRole('spinbutton', {
      name: 'Calendar year',
    });
    await user.click(year);
    expect(fireEvent.keyDown(year, { cancelable: true, key: 'Enter' })).toBe(
      false
    );
    expect(
      fireEvent.keyDown(calendar, { cancelable: true, key: 'Escape' })
    ).toBe(false);
    expect(
      screen.queryByRole('dialog', { name: 'Choose start date' })
    ).toBeNull();
    expect(editor).toBeInTheDocument();
    await chooseDate(user, 'Start date', '2027-05-10');
    expect(onChange).toHaveBeenLastCalledWith('2027-05-10');
    await chooseDate(user, 'Start date', '');
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('does not open a disabled date field', async () => {
    const user = userEvent.setup();
    render(
      <DatePicker disabled label="End date" onChange={vi.fn()} value="" />
    );
    await user.click(screen.getByLabelText('End date'));
    expect(screen.getByLabelText('End date')).toBeDisabled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
