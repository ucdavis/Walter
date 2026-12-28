import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectionAssistant } from '@/components/projections/ProjectionAssistant.tsx';

const state = vi.hoisted(() => ({
  enabled: true as boolean | undefined,
  roles: ['AssistantUser'],
}));
vi.mock('@/shared/auth/UserContext.tsx', () => ({
  useUser: () => ({ roles: state.roles }),
}));
vi.mock('@/queries/featureFlags.ts', () => ({
  useFeatureFlagsQuery: () => ({
    data:
      state.enabled === undefined
        ? undefined
        : { projectionAssistantEnabled: state.enabled },
  }),
}));
vi.mock('@/components/projections/ProjectionAssistantPanel.tsx', () => ({
  default: function Panel() {
    const [text, setText] = useState('');
    return (
      <input
        aria-label="Message"
        onChange={(event) => setText(event.target.value)}
        value={text}
      />
    );
  },
}));

afterEach(() => {
  cleanup();
  state.enabled = true;
  state.roles = ['AssistantUser'];
});

const toggle = () =>
  screen.queryByRole('button', { name: 'Describe a change' });
const setup = () => render(<ProjectionAssistant hasOpenEdit={() => false} />);

describe('ProjectionAssistant', () => {
  it.each([false, undefined])('is absent when the flag is %s', (enabled) => {
    state.enabled = enabled;
    setup();
    expect(toggle()).toBeNull();
  });

  it('is absent without the role, and offered to an Admin', () => {
    state.roles = ['ProjectManager'];
    setup();
    expect(toggle()).toBeNull();
    cleanup();
    state.roles = ['Admin'];
    setup();
    expect(toggle()).not.toBeNull();
  });

  it('opens, closes, and keeps what was typed', async () => {
    setup();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(toggle()!);
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    await userEvent.type(await screen.findByRole('textbox'), 'Add a postdoc');
    await userEvent.click(toggle()!);
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.click(toggle()!);
    expect(screen.getByRole('textbox')).toHaveValue('Add a postdoc');
  });
});
