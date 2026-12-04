import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { PercentInput } from '@/components/staffingList/WhatIfControls.tsx';

function Harness() {
  const [value, setValue] = useState(60);
  return (
    <>
      <PercentInput label="What-if %" onCommit={setValue} value={value} />
      <output>{value}</output>
    </>
  );
}

describe('PercentInput', () => {
  it('shows the last valid percent again when an invalid one is left behind', async () => {
    render(<Harness />);
    const input = screen.getByRole('spinbutton', { name: 'What-if %' });

    await userEvent.clear(input);
    await userEvent.type(input, '150');
    await userEvent.tab();

    expect(screen.getByRole('status')).toHaveTextContent('15');
    expect(input).toHaveValue(15);
  });
});
