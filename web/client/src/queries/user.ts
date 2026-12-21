import { fetchJson } from '../lib/api.ts';
import { useQuery } from '@tanstack/react-query';

export type User = {
  email: string;
  employeeId: string;
  iamId: string;
  id: string;
  isEmulating: boolean;
  kerberos: string;
  name: string;
  roles: string[];
  viewerScope: string;
};

// The cookie can change between reading /me and filling a viewer's cache.
export const viewerRequest = (viewerScope: string): RequestInit => ({
  cache: 'no-store',
  headers: { Accept: 'application/json', 'X-Walter-Viewer': viewerScope },
});

export const financialViewerKey = (user: User) =>
  JSON.stringify([
    user.viewerScope,
    user.id,
    user.iamId,
    user.employeeId,
    user.isEmulating,
    [...user.roles].sort(),
  ]);

export const meQueryOptions = () => ({
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    fetchJson<User>('/api/user/me', { cache: 'no-store' }, signal),
  queryKey: ['users', 'me'] as const,
  staleTime: 5 * 60_000, // 5 minutes
});

export const useMeQuery = () => {
  return useQuery(meQueryOptions());
};
