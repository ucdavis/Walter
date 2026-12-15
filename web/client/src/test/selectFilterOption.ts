import { screen, within } from '@testing-library/react';
import type { userEvent } from '@testing-library/user-event';

export async function selectFilterOption(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  value: string
) {
  if (!screen.queryByRole('dialog', { name: `${label} options` })) {
    await user.click(screen.getByRole('combobox', { name: label }));
  }
  const options = screen.getByRole('dialog', { name: `${label} options` });
  await user.click(within(options).getByRole('option', { name: value }));
}
