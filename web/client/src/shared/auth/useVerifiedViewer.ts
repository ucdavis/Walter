import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { financialViewerKey, meQueryOptions } from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

/** Another tab can replace the sign-in while the current page has fresh financial data. */
export function useVerifiedViewer(onChange?: () => void) {
  const user = useUser();
  const viewer = useQuery({ ...meQueryOptions(), refetchOnMount: false });
  const { refetch } = viewer;
  useEffect(() => {
    function check(event?: Event) {
      onChange?.();
      if (event?.type !== 'blur' && document.visibilityState !== 'hidden') {
        void refetch({ cancelRefetch: true });
      }
    }
    check();
    window.addEventListener('blur', check);
    window.addEventListener('focus', check);
    window.addEventListener('visibilitychange', check);
    return () => {
      onChange?.();
      window.removeEventListener('blur', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('visibilitychange', check);
    };
  }, [onChange, refetch]);
  return (
    viewer.isFetchedAfterMount &&
    viewer.isSuccess &&
    viewer.fetchStatus === 'idle' &&
    financialViewerKey(viewer.data) === financialViewerKey(user)
  );
}
