import { accessDenial, useViewerSuspenseQuery } from '@/queries/user.ts';
import { PlusIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { managedPisQueryOptions } from '@/queries/project.ts';
import {
  createFileRoute,
  type ErrorComponentProps,
  useNavigate,
} from '@tanstack/react-router';
import { PageError } from '@/components/states/PageError.tsx';
import { useRouteRetry } from '@/components/states/useRouteRetry.ts';
import { PageLoading } from '@/components/states/PageLoading.tsx';
import { ProjectionPlanCard } from '@/components/projections/ProjectionPlanCard.tsx';
import { NewProjectionWizard } from '@/components/projections/NewProjectionWizard.tsx';
import {
  ProjectionSessionNotice,
  ProjectionUnavailable,
  ProjectionViewer,
  useProjectionAdmission,
} from '@/components/projections/ProjectionAvailability.tsx';
import { useFeatureFlagsQuery } from '@/queries/featureFlags.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { getErrorPresentation } from '@/lib/errorPresentation.ts';
import {
  loadProjectionAccess,
  projectionListQueryOptions,
  projectionSessionContext,
  type Projection,
} from '@/queries/projections.ts';

export const Route = createFileRoute('/(authenticated)/projections/$iamId/')({
  component: RouteComponent,
  context: projectionSessionContext,
  errorComponent: ProjectionsErrorBoundary,
  loader: ({ context, params: { iamId } }) =>
    loadProjectionAccess({ ...context, iamId }, async (user) => {
      await context.queryClient.fetchQuery(
        projectionListQueryOptions(iamId, user)
      );
    }),
  pendingComponent: () => <PageLoading message="Fetching projections..." />,
});

function RouteComponent() {
  const { iamId } = Route.useParams();
  const { viewerKey } = Route.useLoaderData();
  return (
    <ProjectionViewer iamId={iamId} viewerKey={viewerKey}>
      <ProjectionDashboard iamId={iamId} key={iamId} />
    </ProjectionViewer>
  );
}

function ProjectionDashboard({ iamId }: { iamId: string }) {
  const { data: flags } = useFeatureFlagsQuery();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  useProjectionAdmission(Route.useRouteContext().projectionSession, creating);
  const [savedName, setSavedName] = useState<string>();

  const projectionsEnabled = useRef(flags?.projectionsEnabled);
  useEffect(() => {
    projectionsEnabled.current = flags?.projectionsEnabled;
  }, [flags?.projectionsEnabled]);

  const openCreated = async (saved: Projection) => {
    if (!projectionsEnabled.current) {
      setSavedName(saved.name);
      setCreating(false);
      return;
    }
    await navigate({
      ignoreBlocker: true,
      params: { iamId, projectionId: String(saved.id) },
      to: '/projections/$iamId/$projectionId',
    });
  };

  if (creating) {
    return (
      <main className="container">
        {!flags?.projectionsEnabled && <ProjectionSessionNotice />}
        <NewProjectionWizard
          iamId={iamId}
          onCancel={() => setCreating(false)}
          onCreated={openCreated}
          openWorkspaceAfterCreate={!!flags?.projectionsEnabled}
        />
      </main>
    );
  }

  if (!flags?.projectionsEnabled) {
    return (
      <>
        {savedName && (
          <p className="alert alert-success" role="status">
            {savedName} was saved.
          </p>
        )}
        <ProjectionUnavailable iamId={iamId} />
      </>
    );
  }

  return <ProjectionList iamId={iamId} onCreate={() => setCreating(true)} />;
}

function ProjectionList({
  iamId,
  onCreate,
}: {
  iamId: string;
  onCreate: () => void;
}) {
  const user = useUser();
  const { data: projections } = useViewerSuspenseQuery(
    projectionListQueryOptions(iamId, user)
  );
  const managed = useQuery({
    ...managedPisQueryOptions(user.iamId, user),
    enabled: user.iamId !== iamId,
  });
  const ownerName =
    user.iamId === iamId
      ? user.name
      : accessDenial(managed)
        ? undefined
        : managed.data?.pis.find((pi) => pi.iamId === iamId)?.name;
  const ownerDisplayName = ownerName?.includes(',')
    ? `${ownerName.slice(ownerName.indexOf(',') + 1).trim()} ${ownerName.slice(0, ownerName.indexOf(',')).trim()}`
    : ownerName;
  return (
    <main className="container scroll-mt-24 bg-base-100 text-base leading-normal text-base-content [&_button:enabled]:cursor-pointer">
      <div className="pt-12 pb-12">
        <div className="@container min-w-0">
          <header className="mb-6 flex flex-wrap items-start justify-between gap-4 md:items-center">
            <div>
              <h1 className="h1">
                {ownerDisplayName
                  ? `${ownerDisplayName}’s portfolio projections`
                  : 'Portfolio projections'}
              </h1>
            </div>
            {projections.length > 0 && (
              <button
                className="btn btn-primary"
                onClick={onCreate}
                type="button"
              >
                <PlusIcon aria-hidden="true" className="size-5" />
                New plan
              </button>
            )}
          </header>

          <section aria-label="Your plans">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="h2">
                Your plans{' '}
                <span
                  aria-hidden="true"
                  aria-label={`${projections.length} plans`}
                  className="ms-2 rounded bg-base-200 px-2 py-0.5 text-sm font-medium"
                >
                  {projections.length}
                </span>
              </h2>
              <span className="hidden text-sm text-base-content/85 sm:block">
                Separate assumptions for each plan
              </span>
            </div>
            {projections.length ? (
              <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2 @4xl:grid-cols-3">
                {projections.map((projection) => (
                  <ProjectionPlanCard
                    iamId={iamId}
                    key={projection.id}
                    piName={ownerDisplayName}
                    summary={projection}
                  />
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-base-300 bg-base-200 px-6 py-12 text-center">
                <h3 className="text-xl font-semibold">No saved plans yet</h3>
                <p className="mx-auto mt-2 max-w-md text-base-content/85">
                  Create your first plan to explore staffing and spending across
                  your funding sources.
                </p>
                <button
                  className="btn btn-primary mt-6"
                  onClick={onCreate}
                  type="button"
                >
                  <PlusIcon aria-hidden="true" className="size-5" />
                  New plan
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

function ProjectionsErrorBoundary({ error, reset }: ErrorComponentProps) {
  const retry = useRouteRetry(error, reset);
  const presentation = getErrorPresentation(error, {
    403: {
      message: 'Walter can only show projections for portfolios you can open.',
      title: 'You do not have access to these projections',
    },
  });

  return (
    <main className="container">
      <PageError
        actions={
          <button className="btn btn-primary" onClick={retry} type="button">
            Try again
          </button>
        }
        detail={presentation.detail}
        message={presentation.message}
        statusCode={presentation.statusCode}
        title={presentation.title}
      />
    </main>
  );
}
