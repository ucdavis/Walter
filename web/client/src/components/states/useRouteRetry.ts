import { useRouter } from '@tanstack/react-router';
import { HttpError } from '@/lib/api.ts';

export function useRouteRetry(error: unknown, reset: () => void) {
  const router = useRouter();
  // Resetting the boundary alone would rethrow the old loader's viewer conflict.
  return error instanceof HttpError && error.status === 409
    ? () => void router.invalidate()
    : reset;
}
