import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { format } from 'date-fns';
import { expect } from 'vitest';

export async function chooseDate(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  value: string
) {
  await user.click(screen.getByLabelText(label));
  const dialog = screen.getByRole('dialog', {
    name: `Choose ${label.toLowerCase()}${/\bdate\b/i.test(label) ? '' : ' date'}`,
  });
  const calendar = within(dialog);
  await waitFor(() =>
    expect(dialog.contains(document.activeElement)).toBe(true)
  );
  if (!value) {
    await user.click(calendar.getByRole('button', { name: 'Clear date' }));
    return;
  }
  const [yearValue, monthValue, dayValue] = value.split('-').map(Number);
  const year = calendar.getByRole('spinbutton', { name: 'Calendar year' });
  await user.clear(year);
  await user.type(year, String(yearValue));
  await user.tab();
  await user.selectOptions(
    calendar.getByRole('combobox', { name: 'Calendar month' }),
    String(monthValue - 1)
  );
  const date = new Date(2000, monthValue - 1, dayValue);
  date.setFullYear(yearValue);
  await user.click(
    calendar.getByRole('button', {
      name: new RegExp(format(date, 'MMMM d, y')),
    })
  );
}
