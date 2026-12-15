import { screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { format } from 'date-fns';
import { expect } from 'vitest';

export async function chooseMonth(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  value: string
) {
  await user.click(screen.getByLabelText(label));
  const picker = within(
    screen.getByRole('dialog', { name: `Choose ${label.toLowerCase()}` })
  );
  await waitFor(() =>
    expect(
      picker.getByRole('grid').querySelector('[tabindex="0"]')
    ).toHaveFocus()
  );
  const year = picker.getByRole('spinbutton', { name: 'Calendar year' });
  await user.clear(year);
  await user.type(year, value.slice(0, 4));
  await user.tab();
  const date = new Date(2000, Number(value.slice(5)) - 1, 1);
  date.setFullYear(Number(value.slice(0, 4)));
  await user.click(
    picker.getByRole('button', { name: format(date, 'MMMM yyyy') })
  );
}
