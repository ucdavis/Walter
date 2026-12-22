import { type ReactNode, Suspense, use, useMemo } from 'react';
import { PageLoading } from '@/components/states/PageLoading.tsx';

/** Hide open dialogs and tables during a check, retaining local state for the same viewer. */
export function ViewerBoundary({
  authorized,
  children,
  message,
}: {
  authorized: boolean;
  children: ReactNode;
  message: string;
}) {
  // The profile query and route loader drive resumption. Keep the promise
  // stable for this check only, then release it and its Suspense listeners.
  const pending = useMemo(
    () => (authorized ? null : new Promise<never>(() => {})),
    [authorized]
  );
  return (
    <Suspense fallback={<PageLoading message={message} />}>
      <AccessGate pending={pending}>{children}</AccessGate>
    </Suspense>
  );
}

function AccessGate({
  children,
  pending,
}: {
  children: ReactNode;
  pending: Promise<never> | null;
}) {
  if (pending) {
    use(pending);
  }
  return children;
}
