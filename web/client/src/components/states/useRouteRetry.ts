import { useQueryClient } from '@tanstack/react-query';
import { isAccessDenied } from '@/queries/user.ts';
import { useRouter } from '@tanstack/react-router';
import { HttpError } from '@/lib/api.ts';

export function useRouteRetry(error: unknown, reset: () => void) {
  const router = useRouter();
  const client = useQueryClient();
  if (isAccessDenied(error)) {
    return () => {
      client.removeQueries({
        predicate: ({ state }) =>
          state.error === error || state.fetchFailureReason === error,
      });
      void router.invalidate();
    };
  }
  // Resetting the boundary alone would rethrow the old loader's viewer conflict.
  return error instanceof HttpError && error.status === 409
    ? () => void router.invalidate()
    : reset;
}
