import { fetchJson, HttpError } from '../lib/api.ts';
import {
  type QueryClient,
  type QueryFilters,
  type QueryFunctionContext,
  type QueryKey,
  type QueryFunction,
  useQuery,
  useSuspenseQuery,
  type UseSuspenseQueryOptions,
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

/** Coalesce conflicts from a portfolio and ignore ones for an already-replaced sign-in. */
async function refreshViewer(client: QueryClient, viewerScope: string) {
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
export async function fetchViewerJson<T>(
  client: QueryClient,
  url: string,
  viewerScope: string,
  init?: Pick<RequestInit, 'body' | 'method' | 'signal'> & {
    rejectOn401?: boolean;
  }
) {
  try {
    return await fetchJson<T>(url, {
      ...init,
      cache: 'no-store',
      headers: { 'X-Walter-Viewer': viewerScope },
    });
  } catch (error) {
    const mismatch = (init?.method ?? 'GET') === 'GET' ? 409 : 412;
    if (error instanceof HttpError && error.status === mismatch) {
      await refreshViewer(client, viewerScope);
    }
    throw error;
  }
}

export function viewerQueryFn<T>(
  url: string,
  viewerScope: string,
  {
    cancelOnUnmount,
    onDenied,
  }: {
    cancelOnUnmount?: boolean;
    onDenied?: (context: QueryFunctionContext, error: HttpError) => void;
  } = {}
): QueryFunction<T> {
  return async (context) => {
    try {
      return await fetchViewerJson<T>(context.client, url, viewerScope, {
        rejectOn401: Boolean(onDenied),
        signal: cancelOnUnmount ? context.signal : undefined,
      });
    } catch (error) {
      // Read the signal only on denial. Ordinary navigation must leave shared reads in flight.
      if (onDenied && isAccessDenied(error) && !context.signal.aborted) {
        onDenied(context, error);
      }
      throw error;
    }
  };
}

/** A denied read must also withdraw earlier and still-pending results covered by the same permission. */
export function withdrawQueries(
  client: QueryClient,
  filters: QueryFilters,
  error: HttpError,
  failedKey?: QueryKey
) {
  for (const query of client.getQueryCache().findAll(filters)) {
    // Let the original request reject normally. Cancel siblings before clearing
    // their data so a response that started before the denial cannot refill it.
    if (query.queryKey !== failedKey) {
      void query.cancel({ silent: true });
    }
    query.setState({
      data: undefined,
      dataUpdatedAt: 0,
      error,
      fetchStatus: 'idle',
      status: 'error',
    });
  }
}

export function isAccessDenied(error: unknown): error is HttpError {
  return error instanceof HttpError && [401, 403].includes(error.status);
}

/** Stop on denial so a later transient failure cannot mask it and expose cached data. */
export function retryViewerRead(failures: number, error: Error) {
  return !isAccessDenied(error) && failures < 3;
}

export function accessDenial(result: {
  error: unknown;
  failureReason: unknown;
}) {
  return [result.error, result.failureReason].find(isAccessDenied);
}

export function useViewerSuspenseQuery<T>(options: UseSuspenseQueryOptions<T>) {
  const result = useSuspenseQuery(options);
  const denied = accessDenial(result);
  if (denied) {
    throw denied;
  }
  return result;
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
