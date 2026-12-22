import { type ReactNode, type RefObject, useCallback, useEffect } from 'react';
import { ViewerBoundary } from '@/shared/auth/ViewerBoundary.tsx';
import { skipToken, useQuery } from '@tanstack/react-query';
import {
  projectionDenialKey,
  projectionPrincipalKey,
} from '@/queries/projections.ts';
import { financialViewerKey } from '@/queries/user.ts';
import { useVerifiedViewer } from '@/shared/auth/useVerifiedViewer.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { Link, useMatch, useRouter } from '@tanstack/react-router';
import { PageError } from '@/components/states/PageError.tsx';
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

export function useProjectionDenial(
  iamId: string | undefined,
  viewerKey: string
) {
  return useQuery({
    queryFn: skipToken,
    queryKey: projectionDenialKey(iamId, viewerKey),
  }).data;
}

export function ProjectionViewer({
  children,
  iamId,
  viewerKey,
}: {
  children: ReactNode;
  iamId?: string;
  viewerKey: string;
}) {
  const router = useRouter();
  const routeId = useMatch({ select: (match) => match.routeId, strict: false });
  const user = useUser();
  const verified = useVerifiedViewer();
  const denial = useProjectionDenial(iamId, viewerKey);
  const current = financialViewerKey(user);
  const recheck = useCallback(() => {
    void router.invalidate({
      filter: (match) => match.routeId === routeId,
      sync: true,
    });
  }, [routeId, router]);
  useEffect(() => {
    if (verified && current !== viewerKey) {
      recheck();
    }
  }, [current, recheck, verified, viewerKey]);
  if (denial && current === viewerKey) {
    return (
      <main className="container">
        <PageError
          actions={
            <button className="btn btn-primary" onClick={recheck} type="button">
              Try again
            </button>
          }
          message="Walter can only show projections for portfolios you can open."
          title="You do not have access to these projections"
        />
      </main>
    );
  }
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
