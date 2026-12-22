import { type ReactNode, useEffect } from 'react';
import { ViewerBoundary } from '@/shared/auth/ViewerBoundary.tsx';
import { financialViewerKey } from '@/queries/user.ts';
import { useVerifiedViewer } from '@/shared/auth/useVerifiedViewer.ts';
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
  const user = useUser();
  const verified = useVerifiedViewer();
  const current = financialViewerKey(user);
  const principal = JSON.stringify([
    user.viewerPrincipal,
    user.id,
    user.iamId,
    user.employeeId,
    user.isEmulating,
  ]);
  useEffect(() => {
    if (verified && current !== viewerKey) {
      void router.invalidate({
        filter: (match) => match.routeId === routeId,
        sync: true,
      });
    }
  }, [current, routeId, router, verified, viewerKey]);
  // Reauthorize role changes without losing the draft. A different sign-in,
  // including a different emulating user, must start a new session.
  return (
    <ViewerBoundary
      authorized={verified && current === viewerKey}
      key={principal}
      message="Checking projection access..."
    >
      {children}
    </ViewerBoundary>
  );
}

export function ProjectionUnavailable({ iamId }: { iamId: string }) {
  return (
    <main className="container">
      <PageEmpty message="Projections are not available." />
      <div className="mt-6 text-center">
        <Link className="btn" params={{ iamId }} to="/projects/$iamId">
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
