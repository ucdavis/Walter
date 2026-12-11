import { fetchJson } from '@/lib/api.ts';

export type LoginChoice = {
  detail: string;
  option: string;
  title: string;
};

export type LoginChooserOptions = {
  antiforgeryFieldName: string | null;
  antiforgeryToken: string | null;
  demoAccounts: LoginChoice[];
  developmentAccounts: LoginChoice[];
  returnUrl: string;
  signedInAs: string | null;
};

export const loginOptionsQueryOptions = (returnUrl: string) => ({
  gcTime: 0,
  queryFn: () =>
    fetchJson<LoginChooserOptions>(
      `/api/account/login-options?${new URLSearchParams({ returnUrl })}`,
      { cache: 'no-store', skipRedirectOn401: true }
    ),
  queryKey: ['account', 'login-options', returnUrl] as const,
  staleTime: 0,
});
