import { type ReactNode, useEffect } from 'react';
import { PageLoading } from '@/components/states/PageLoading.tsx';
import { financialViewerKey } from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { Link, useMatch, useRouter } from '@tanstack/react-router';
import { PageEmpty } from '@/components/states/PageEmpty.tsx';

export function ProjectionViewer({
  children,
  viewerKey,
}: {
  children: ReactNode;
  viewerKey: string;
}) {
  const router = useRouter();
  const routeId = useMatch({ select: (match) => match.routeId, strict: false });
  const current = financialViewerKey(useUser());
  useEffect(() => {
    if (current !== viewerKey) {
      void router.invalidate({
        filter: (match) => match.routeId === routeId,
        sync: true,
      });
    }
  }, [current, routeId, router, viewerKey]);
  return current === viewerKey ? (
    children
  ) : (
    <PageLoading message="Checking projection access..." />
  );
}

export function ProjectionUnavailable({ iamId }: { iamId: string }) {
  return (
    <main className="container">
      <PageEmpty message="Projections are not available." />
      <div className="mt-6 text-center">
        <Link
          className="btn"
          params={{ iamId }}
          to="/projects/$iamId"
        >
          Back to projects
        </Link>
      </div>
    </main>
  );
}

export function ProjectionSessionNotice() {
  return (
    <p className="alert alert-info my-4" role="status">
      Projections have been turned off. You can finish and save this plan before
      leaving. You won&apos;t be able to reopen it until projections are
      available again.
    </p>
  );
}
