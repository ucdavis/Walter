import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { PercentInput } from '@/components/staffingList/WhatIfControls.tsx';

function Harness() {
  const [value, setValue] = useState(60);
  const [commits, setCommits] = useState(0);
  return (
    <>
      <PercentInput
        label="What-if %"
        onCommit={(next) => {
          setValue(next);
          setCommits((n) => n + 1);
        }}
        value={value}
      />
      <output>
        {value} after {commits}
      </output>
    </>
  );
}

const input = () => screen.getByRole('spinbutton', { name: 'What-if %' });

describe('PercentInput', () => {
  afterEach(cleanup);

  it('commits once, when you leave the box', async () => {
    render(<Harness />);

    await userEvent.clear(input());
    await userEvent.type(input(), '40');
    expect(screen.getByRole('status')).toHaveTextContent('60 after 0');

    await userEvent.tab();
    expect(screen.getByRole('status')).toHaveTextContent('40 after 1');
  });

  it('commits on Enter', async () => {
    render(<Harness />);

    await userEvent.clear(input());
    await userEvent.type(input(), '25{Enter}');

    expect(screen.getByRole('status')).toHaveTextContent('25 after 1');
  });

  it('puts the last valid percent back when an invalid one is left behind', async () => {
    render(<Harness />);

    await userEvent.clear(input());
    await userEvent.type(input(), '150');
    await userEvent.tab();

    expect(screen.getByRole('status')).toHaveTextContent('60 after 0');
    expect(input()).toHaveValue(60);
  });
});
