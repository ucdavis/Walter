import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WalterAssistant } from '@/components/assistant/WalterAssistant.tsx';

const user = vi.hoisted(() => ({ roles: [] as string[] }));
vi.mock('@/shared/auth/UserContext.tsx', () => ({ useUser: () => user }));

afterEach(() => {
  cleanup();
  user.roles = [];
  vi.unstubAllGlobals();
});

describe('WalterAssistant', () => {
  it.each([[['AssistantUser']], [['Admin']]])(
    'shows the launcher for %j without creating a session',
    async (roles) => {
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      user.roles = roles;

      render(<WalterAssistant />);

      expect(
        await screen.findByRole('button', { name: 'Ask Walter' })
      ).toBeInTheDocument();
      expect(fetch).not.toHaveBeenCalled();
    }
  );

  it('renders nothing for users without the assistant role', () => {
    user.roles = ['FinancialViewer', 'Manager'];

    const { container } = render(<WalterAssistant />);

    expect(container).toBeEmptyDOMElement();
  });
});
