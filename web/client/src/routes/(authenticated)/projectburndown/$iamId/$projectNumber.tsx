import { Nickname } from '@/components/project/Nickname.tsx';
import { ProjectBurndownSection } from '@/components/project/ProjectBurndownChart.tsx';
import { ProjectPortfolioLayout } from '@/components/project/ProjectPortfolioLayout.tsx';
import { PageEmpty } from '@/components/states/PageEmpty.tsx';
import { PageError } from '@/components/states/PageError.tsx';
import { useRouteRetry } from '@/components/states/useRouteRetry.ts';
import { PageLoading } from '@/components/states/PageLoading.tsx';
import { isAwardExpired } from '@/lib/date.ts';
import { getErrorPresentation } from '@/lib/errorPresentation.ts';
import { summarizeProjectByNumber } from '@/lib/projectSummary.ts';
import { financialViewerKey, loadForViewer } from '@/queries/user.ts';
import { featureFlagsQueryOptions } from '@/queries/featureFlags.ts';
import { projectsDetailQueryOptions } from '@/queries/project.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { ViewerBoundary } from '@/shared/auth/ViewerBoundary.tsx';
import { useVerifiedViewer } from '@/shared/auth/useVerifiedViewer.ts';
import {
  ClipboardDocumentListIcon,
  PresentationChartLineIcon,
  TableCellsIcon,
} from '@heroicons/react/24/outline';
import { useSuspenseQuery } from '@tanstack/react-query';
import {
  createFileRoute,
  type ErrorComponentProps,
  Link,
} from '@tanstack/react-router';

export const Route = createFileRoute(
  '/(authenticated)/projectburndown/$iamId/$projectNumber'
)({
  component: RouteComponent,
  errorComponent: ProjectBurndownErrorBoundary,
  loader: async ({ context: { queryClient }, params: { iamId } }) => {
    await loadForViewer(queryClient, (user) =>
      Promise.all([
        queryClient.ensureQueryData(projectsDetailQueryOptions(iamId, user)),
        queryClient.ensureQueryData(featureFlagsQueryOptions(user)),
      ])
    );
  },
  pendingComponent: () => (
    <PageLoading message="Fetching project burndown chart..." />
  ),
});

const ProjectNotFound = ({ projectNumber }: { projectNumber: string }) => (
  <main className="flex-1">
    <section className="card p-4 mt-8 max-w-prose">
      <h1 className="text-2xl font-semibold mb-3">Project not found</h1>
      <p className="mb-6">
        We couldn&apos;t find any data for project{' '}
        <span className="font-mono">{projectNumber}</span>.<br /> It may have
        been archived or you might not have access.
      </p>
    </section>
  </main>
);

function RouteComponent() {
  const user = useUser();
  const verified = useVerifiedViewer();
  return (
    <ViewerBoundary
      authorized={verified}
      key={financialViewerKey(user)}
      message="Checking project access..."
    >
      <ProjectView />
    </ViewerBoundary>
  );
}

function ProjectView() {
  const user = useUser();
  const { iamId, projectNumber } = Route.useParams();
  const { data: projects } = useSuspenseQuery(
    projectsDetailQueryOptions(iamId, user)
  );
  const { data: featureFlags } = useSuspenseQuery(
    featureFlagsQueryOptions(user)
  );
  const summary = summarizeProjectByNumber(projects, projectNumber);

  if (!summary) {
    return (
      <ProjectPortfolioLayout>
        <ProjectNotFound projectNumber={projectNumber} />
      </ProjectPortfolioLayout>
    );
  }

  const expired = isAwardExpired(summary.awardEndDate);
  const burndownAvailable =
    !summary.isInternal && featureFlags.burndownEnabled && !expired;

  return (
    <ProjectPortfolioLayout>
      <main className="flex-1 min-w-0">
        <section className="mt-8 mb-2">
          <div className="mb-12 flex flex-wrap gap-2">
            <Link
              className="btn btn-sm"
              params={{ iamId, projectNumber: summary.projectNumber }}
              to="/projects/$iamId/$projectNumber"
            >
              <ClipboardDocumentListIcon className="h-4 w-4" />
              Project Details
            </Link>
            {featureFlags.projectCostsEnabled ? (
              <Link
                className="btn btn-sm"
                params={{ iamId, projectNumber: summary.projectNumber }}
                to="/projectcosts/$iamId/$projectNumber"
              >
                <TableCellsIcon className="h-4 w-4" />
                Project Costs
              </Link>
            ) : null}
          </div>

          <p className="mb-2 flex items-center gap-2 font-semibold uppercase text-base-content/70">
            <PresentationChartLineIcon
              aria-hidden="true"
              className="size-4 shrink-0"
            />
            Project Burndown
          </p>
          <h1 className="h1 max-w-5xl">
            <Nickname
              name={summary.displayName}
              nickname={summary.projectNickname}
              secondary="tooltip"
            />
          </h1>
        </section>

        {expired ? (
          <PageEmpty message="Project burndown is not available for expired projects." />
        ) : burndownAvailable ? (
          <ProjectBurndownSection
            awardEndDate={summary.awardEndDate}
            awardStartDate={summary.awardStartDate}
            key={JSON.stringify([financialViewerKey(user), projectNumber])}
            projectNumber={summary.projectNumber}
          />
        ) : (
          <PageEmpty message="Projections are not available for this project." />
        )}
      </main>
    </ProjectPortfolioLayout>
  );
}

function ProjectBurndownErrorBoundary({ error, reset }: ErrorComponentProps) {
  const retry = useRouteRetry(error, reset);
  const user = useUser();
  const presentation = getErrorPresentation(error, {
    403: {
      message:
        'Walter can only show project projections you are allowed to open.',
      title: 'You do not have access to this project',
    },
  });

  return (
    <ProjectPortfolioLayout>
      <main className="flex-1 min-w-0">
        <PageError
          actions={
            <>
              <button className="btn btn-primary" onClick={retry} type="button">
                Try again
              </button>
              <Link
                className="btn btn-outline"
                params={{ iamId: user.iamId }}
                to="/projects/$iamId"
              >
                Open your projects
              </Link>
            </>
          }
          detail={presentation.detail}
          message={presentation.message}
          statusCode={presentation.statusCode}
          title={presentation.title}
        />
      </main>
    </ProjectPortfolioLayout>
  );
}
