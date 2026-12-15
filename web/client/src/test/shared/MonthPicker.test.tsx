import { useState } from 'react';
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
import { MonthPicker } from '@/shared/MonthPicker.tsx';
import { chooseMonth } from '@/test/helpers/monthPicker.ts';

afterEach(cleanup);

describe('MonthPicker', () => {
  it('shows the selected month and emits a local YYYY-MM value', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <MonthPicker label="End month" onChange={onChange} value="2026-12" />
    );
    expect(screen.getByLabelText('End month')).toHaveTextContent('Dec 2026');
    await chooseMonth(user, 'End month', '2032-06');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2032-06');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('End month')).toHaveFocus();
  });

  it('disables months outside inclusive limits and bounds year navigation', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <MonthPicker
        label="Forecast through"
        max="2028-04"
        min="2026-06"
        onChange={onChange}
        value="2026-06"
      />
    );
    await user.click(screen.getByLabelText('Forecast through'));
    const picker = within(screen.getByRole('dialog'));
    expect(
      picker.getByRole('button', { name: 'Previous year' })
    ).toBeDisabled();
    expect(picker.getByRole('button', { name: 'May 2026' })).toBeDisabled();
    expect(picker.getByRole('button', { name: 'June 2026' })).toBeEnabled();
    await user.click(picker.getByRole('button', { name: 'May 2026' }));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(picker.getByRole('button', { name: 'Next year' }));
    await user.click(picker.getByRole('button', { name: 'Next year' }));
    expect(picker.getByRole('button', { name: 'Next year' })).toBeDisabled();
    expect(picker.getByRole('button', { name: 'May 2028' })).toBeDisabled();
    await user.click(picker.getByRole('button', { name: 'April 2028' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2028-04');
  });

  it('supports keyboard selection across years and returns focus after Escape', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<MonthPicker label="Month" onChange={onChange} value="2026-12" />);
    await user.click(screen.getByLabelText('Month'));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'December 2026' })
      ).toHaveFocus()
    );
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'January 2027' })).toHaveFocus();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2027-04');
    expect(screen.getByLabelText('Month')).toHaveFocus();
    await user.keyboard('{Enter}{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Month')).toHaveFocus();
  });

  it('keeps keyboard focus within the allowed months at both boundaries', async () => {
    const user = userEvent.setup();
    render(
      <MonthPicker
        label="Month"
        max="2026-07"
        min="2026-06"
        onChange={vi.fn()}
        value="2026-06"
      />
    );
    await user.click(screen.getByLabelText('Month'));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'June 2026' })).toHaveFocus()
    );
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('button', { name: 'June 2026' })).toHaveFocus();
    await user.keyboard('{PageDown}');
    expect(screen.getByRole('button', { name: 'July 2026' })).toHaveFocus();
  });

  it('keeps the popup inside a parent dialog and closes it without closing the editor', async () => {
    const user = userEvent.setup();
    function Editor() {
      const [value, setValue] = useState('2026-01');
      return (
        <dialog aria-label="Editor" open>
          <MonthPicker label="Start month" onChange={setValue} value={value} />
        </dialog>
      );
    }
    render(<Editor />);
    const editor = screen.getByRole('dialog', { name: 'Editor' });
    await user.click(screen.getByLabelText('Start month'));
    expect(
      within(editor).getByRole('dialog', { name: 'Choose start month' })
    ).toBeInTheDocument();
    const january = within(editor).getByRole('button', {
      name: 'January 2026',
    });
    await waitFor(() => expect(january).toHaveFocus());
    expect(
      fireEvent.keyDown(january, { cancelable: true, key: 'Escape' })
    ).toBe(false);
    expect(editor).toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Choose start month' })
    ).toBeNull();
    await chooseMonth(user, 'Start month', '2027-02');
    expect(screen.getByLabelText('Start month')).toHaveTextContent('Feb 2027');
  });

  it.each([{ disabled: true }, { readOnly: true }])(
    'does not open a disabled or read-only field: %j',
    async (props) => {
      const user = userEvent.setup();
      render(
        <MonthPicker {...props} label="Month" onChange={vi.fn()} value="" />
      );
      await user.click(screen.getByLabelText('Month'));
      expect(screen.getByLabelText('Month')).toBeDisabled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  );
});
