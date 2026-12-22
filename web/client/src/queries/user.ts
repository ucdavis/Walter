import { fetchJson, HttpError } from '../lib/api.ts';
import { type QueryFunction, useQuery } from '@tanstack/react-query';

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
export function viewerQueryFn<T>(
  url: string,
  viewerScope: string
): QueryFunction<T> {
  return async ({ client }) => {
    try {
      return await fetchJson<T>(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json', 'X-Walter-Viewer': viewerScope },
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        void client.invalidateQueries({
          exact: true,
          queryKey: meQueryOptions().queryKey,
          refetchType: 'all',
        });
      }
      throw error;
    }
  };
}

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
