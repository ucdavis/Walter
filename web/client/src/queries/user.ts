import { fetchJson, HttpError } from '../lib/api.ts';
import {
  type QueryClient,
  type QueryFunction,
  useQuery,
} from '@tanstack/react-query';

export type User = {
  email: string;
  employeeId: string;
  iamId: string;
  id: string;
  isEmulating: boolean;
  kerberos: string;
  name: string;
  roles: string[];
  viewerPrincipal: string;
  viewerScope: string;
};

export const fetchViewerJson = <T>(
  url: string,
  viewerScope: string,
  init?: Pick<RequestInit, 'body' | 'method' | 'signal'>
) =>
  fetchJson<T>(url, {
    ...init,
    cache: 'no-store',
    headers: { 'X-Walter-Viewer': viewerScope },
  });

/** Coalesce conflicts from a portfolio and ignore ones for an already-replaced sign-in. */
export async function refreshViewer(client: QueryClient, viewerScope: string) {
  const { queryKey } = meQueryOptions();
  if (client.getQueryData<User>(queryKey)?.viewerScope === viewerScope) {
    await client.invalidateQueries(
      { exact: true, queryKey, refetchType: 'all' },
      { cancelRefetch: false }
    );
  }
}

/**
 * The sign-in or roles can change after we read /me. On a scope conflict,
 * refresh the profile and reject the request so the new viewer's data
 * cannot enter the previous viewer's cache.
 */
export function viewerQueryFn<T>(
  url: string,
  viewerScope: string,
  cancelOnUnmount = false
): QueryFunction<T> {
  return async (context) => {
    const { client } = context;
    try {
      return await fetchViewerJson<T>(url, viewerScope, {
        signal: cancelOnUnmount ? context.signal : undefined,
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        await refreshViewer(client, viewerScope);
      }
      throw error;
    }
  };
}

/** Route loaders run outside React, so they must restart once under the refreshed cache key. */
export async function loadForViewer<T>(
  client: QueryClient,
  load: (user: User) => Promise<T>
) {
  const options = meQueryOptions();
  const original = await client.ensureQueryData(options);
  try {
    return await load(original);
  } catch (error) {
    const current = client.getQueryState<User>(options.queryKey);
    if (
      error instanceof HttpError &&
      error.status === 409 &&
      current?.status === 'success' &&
      current.data &&
      current.data.viewerScope !== original.viewerScope
    ) {
      return load(current.data);
    }
    throw error;
  }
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
