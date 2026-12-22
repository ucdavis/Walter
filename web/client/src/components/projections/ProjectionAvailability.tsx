import { type ReactNode, type RefObject, useEffect } from 'react';
import { ViewerBoundary } from '@/shared/auth/ViewerBoundary.tsx';
import { projectionPrincipalKey } from '@/queries/projections.ts';
import { financialViewerKey } from '@/queries/user.ts';
import { useVerifiedViewer } from '@/shared/auth/useVerifiedViewer.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { Link, useMatch, useRouter } from '@tanstack/react-router';
import { PageEmpty } from '@/components/states/PageEmpty.tsx';

export function useProjectionAdmission(
  sessionRef: RefObject<string | null>,
  open: boolean
) {
  const principal = projectionPrincipalKey(useUser());
  useEffect(() => {
    if (open) {
      sessionRef.current = principal;
      return () => {
        sessionRef.current = null;
      };
    }
  }, [open, principal, sessionRef]);
}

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
      key={projectionPrincipalKey(user)}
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
