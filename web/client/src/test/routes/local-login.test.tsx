import { act, screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { type LoginChooserOptions } from '@/queries/login.ts';
import { server } from '@/test/mswUtils.ts';
import { renderRoute } from '@/test/routerUtils.tsx';

const choices: LoginChooserOptions = {
  antiforgeryFieldName: '__RequestVerificationToken',
  antiforgeryToken: 'demo-token',
  demoAccounts: [
    {
      detail: 'Principal investigator',
      option: 'demo-pi',
      title: 'Professor Ada Example',
    },
    { detail: 'Project manager', option: 'demo-pm', title: 'Pat Demo' },
    { detail: 'Report viewer', option: 'demo-viewer', title: 'Taylor Sample' },
  ],
  developmentAccounts: [
    {
      detail: 'esspang@ucdavis.edu',
      option: 'pi',
      title: 'Principal investigator',
    },
    { detail: 'kkolson@ucdavis.edu', option: 'pm', title: 'Project manager' },
    {
      detail: 'Local development account',
      option: 'accrual',
      title: 'Accrual viewer',
    },
  ],
  returnUrl: '/projects?name=soil&sort=asc',
  signedInAs: null,
};

function setup(options: LoginChooserOptions = choices) {
  const me = vi.fn(() => new HttpResponse(null, { status: 401 }));
  const loginOptions = vi.fn((_request: Request) => HttpResponse.json(options));
  server.use(
    http.get('/api/account/login-options', ({ request }) =>
      loginOptions(request)
    ),
    http.get('/api/user/me', me)
  );
  return { loginOptions, me };
}

describe('local login chooser', () => {
  it('loads anonymously and uses server-approved destinations and an antiforgery-protected form', async () => {
    const { loginOptions, me } = setup();
    const route = renderRoute({
      initialPath: '/local-login?returnUrl=%2Fprojects',
    });
    try {
      await screen.findByRole('heading', { name: 'Local login' });
      expect(me).not.toHaveBeenCalled();
      expect(loginOptions).toHaveBeenCalledOnce();
      const request = loginOptions.mock.calls[0][0];
      expect(new URL(request.url).searchParams.get('returnUrl')).toBe(
        '/projects'
      );
      for (const choice of choices.developmentAccounts) {
        const link = screen.getByRole('link', {
          name: `${choice.title} ${choice.detail}`,
        });
        const href = new URL(link.getAttribute('href')!, 'http://localhost');
        expect(href.pathname).toBe('/login');
        expect(href.searchParams.get('as')).toBe(choice.option);
        expect(href.searchParams.get('returnUrl')).toBe(choices.returnUrl);
      }
      expect(
        screen.getByRole('link', { name: 'Sign in as yourself' })
      ).toHaveAttribute(
        'href',
        `/login?${new URLSearchParams({ as: 'self', returnUrl: choices.returnUrl })}`
      );
      const demos = screen.getByRole('region', { name: 'Demo accounts' });
      const submitter = within(demos).getByRole<HTMLButtonElement>('button', {
        name: 'Pat Demo Project manager',
      });
      const form = submitter.form!;
      expect(form).toHaveAttribute('action', '/login');
      expect(form).toHaveAttribute('method', 'post');
      const body = new FormData(form, submitter);
      expect(body.get('__RequestVerificationToken')).toBe('demo-token');
      expect(body.get('returnUrl')).toBe(choices.returnUrl);
      expect(body.get('as')).toBe('demo-pm');
    } finally {
      route.cleanup();
    }
  });

  it('offers only demo accounts in sandbox and lets a signed-in user continue', async () => {
    setup({ ...choices, developmentAccounts: [], signedInAs: 'Pat Demo' });
    const route = renderRoute({ initialPath: '/local-login' });
    try {
      await screen.findByRole('heading', { name: 'Demo accounts' });
      expect(
        screen.queryByRole('heading', { name: 'Development accounts' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Sign in as yourself' })
      ).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Continue' })).toHaveAttribute(
        'href',
        choices.returnUrl
      );
      expect(screen.getByText('Currently signed in as')).toBeInTheDocument();
      expect(
        screen.getAllByRole('button', {
          name: /Professor Ada Example|Pat Demo|Taylor Sample/,
        })
      ).toHaveLength(3);
    } finally {
      route.cleanup();
    }
  });

  it('hides demo sign-in when disabled by the backend', async () => {
    setup({
      ...choices,
      antiforgeryFieldName: null,
      antiforgeryToken: null,
      demoAccounts: [],
    });
    const route = renderRoute({ initialPath: '/local-login' });
    try {
      await screen.findByRole('heading', { name: 'Development accounts' });
      expect(
        screen.queryByRole('heading', { name: 'Demo accounts' })
      ).not.toBeInTheDocument();
      expect(
        document.querySelector('form[action="/login"]')
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });

  it('uses the normalized return URL and safely displays backend errors', async () => {
    setup({ ...choices, returnUrl: '/' });
    const error = "User '<img src=x>' not found in the local database.";
    const route = renderRoute({
      initialPath: `/local-login?${new URLSearchParams({ error, returnUrl: 'https://example.com' })}`,
    });
    try {
      expect(await screen.findByRole('alert')).toHaveTextContent(error);
      expect(document.querySelector('img[src="x"]')).not.toBeInTheDocument();
      expect(
        screen.getByRole('link', {
          name: 'Principal investigator esspang@ucdavis.edu',
        })
      ).toHaveAttribute('href', '/login?as=pi&returnUrl=%2F');
    } finally {
      route.cleanup();
    }
  });

  it('fetches a fresh token and identity when the loader runs again', async () => {
    const { loginOptions } = setup();
    const route = renderRoute({ initialPath: '/local-login' });
    try {
      await screen.findByRole('heading', { name: 'Local login' });
      loginOptions.mockImplementation(() =>
        HttpResponse.json({
          ...choices,
          antiforgeryToken: 'fresh-token',
          signedInAs: 'New identity',
        })
      );
      await act(() => route.router.invalidate());
      await screen.findByText('New identity');
      await waitFor(() =>
        expect(
          document.querySelector('input[name="__RequestVerificationToken"]')
        ).toHaveValue('fresh-token')
      );
      expect(loginOptions).toHaveBeenCalledTimes(2);
    } finally {
      route.cleanup();
    }
  });

  it('shows an error without offering accounts when the endpoint is unavailable', async () => {
    const { me } = setup();
    server.use(
      http.get(
        '/api/account/login-options',
        () => new HttpResponse(null, { status: 404 })
      )
    );
    const route = renderRoute({ initialPath: '/local-login' });
    try {
      await screen.findByRole('heading', { name: 'We could not find that' });
      expect(me).not.toHaveBeenCalled();
      expect(
        screen.queryByRole('heading', { name: 'Development accounts' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Demo accounts' })
      ).not.toBeInTheDocument();
    } finally {
      route.cleanup();
    }
  });
});
