import { AlertCard } from '@/components/alerts/ProjectAlerts.tsx';
import { Nickname } from '@/components/project/Nickname.tsx';
import { ProjectCostsTable } from '@/components/project/ProjectCostsTable.tsx';
import { ProjectPortfolioLayout } from '@/components/project/ProjectPortfolioLayout.tsx';
import { PageEmpty } from '@/components/states/PageEmpty.tsx';
import { PageError } from '@/components/states/PageError.tsx';
import { useRouteRetry } from '@/components/states/useRouteRetry.ts';
import { PageLoading } from '@/components/states/PageLoading.tsx';
import { isAwardExpired, parseProjectDate } from '@/lib/date.ts';
import { getErrorPresentation } from '@/lib/errorPresentation.ts';
import { summarizeProjectByNumber } from '@/lib/projectSummary.ts';
import { financialViewerKey, loadForViewer } from '@/queries/user.ts';
import { featureFlagsQueryOptions } from '@/queries/featureFlags.ts';
import { projectsDetailQueryOptions } from '@/queries/project.ts';
import { projectCostsQueryOptions } from '@/queries/projectCosts.ts';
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
import { format } from 'date-fns';

interface ProjectCostsSearch {
  category?: string;
  task?: string;
}

function parseSearchValue(value: unknown) {
  const text = typeof value === 'string' ? value.trim() : '';

  return text || undefined;
}

export const Route = createFileRoute(
  '/(authenticated)/projectcosts/$iamId/$projectNumber'
)({
  component: RouteComponent,
  errorComponent: ProjectCostsErrorBoundary,
  validateSearch: (search: Record<string, unknown>): ProjectCostsSearch => ({
    category: parseSearchValue(search.category),
    task: parseSearchValue(search.task),
  }),
  // Keep validation ahead of the loader so TanStack Router infers the search type.
  loader: async ({
    context: { queryClient },
    params: { iamId, projectNumber },
  }) => {
    await loadForViewer(queryClient, async (user) => {
      const [, featureFlags] = await Promise.all([
        queryClient.ensureQueryData(projectsDetailQueryOptions(iamId, user)),
        queryClient.ensureQueryData(featureFlagsQueryOptions(user)),
      ]);
      if (featureFlags.projectCostsEnabled) {
        await queryClient.ensureQueryData(
          projectCostsQueryOptions(projectNumber, user)
        );
      }
    });
  },
  pendingComponent: () => <PageLoading message="Fetching project costs..." />,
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
  const { category, task } = Route.useSearch();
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

  const awardEndDate = parseProjectDate(summary.awardEndDate);
  const formattedAwardEndDate = awardEndDate
    ? format(awardEndDate, 'MM/dd/yyyy')
    : '—';
  const burndownAvailable =
    !summary.isInternal &&
    featureFlags.burndownEnabled &&
    !isAwardExpired(summary.awardEndDate);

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
            {burndownAvailable ? (
              <Link
                className="btn btn-sm"
                params={{ iamId, projectNumber: summary.projectNumber }}
                to="/projectburndown/$iamId/$projectNumber"
              >
                <PresentationChartLineIcon className="h-4 w-4" />
                Project Burndown
              </Link>
            ) : null}
          </div>

          <p className="mb-2 flex items-center gap-2 font-semibold uppercase text-base-content/70">
            <TableCellsIcon aria-hidden="true" className="size-4 shrink-0" />
            Project Costs
          </p>
          <h1 className="h1 max-w-5xl">
            <Nickname
              name={summary.displayName}
              nickname={summary.projectNickname}
              secondary="tooltip"
            />
          </h1>
          {summary.awardNumber ? (
            <div className="mt-6">
              <AlertCard
                alert={{
                  id: `award-end-date-${summary.projectNumber}`,
                  message: `Award End Date: ${formattedAwardEndDate}`,
                  severity: summary.isInternal ? 'info' : 'secondary',
                  type: 'ending-soon',
                }}
                balance={summary.totals.balance}
              />
            </div>
          ) : null}
        </section>

        {featureFlags.projectCostsEnabled ? (
          <section className="section-margin">
            <p className="max-w-3xl">
              Project Costs are updated weekly on Mondays from the Cognos
              Project Expense Report. Costs that have occurred since the latest
              data refresh are not included.
            </p>
            <ProjectCostsTable
              category={category}
              isInternal={summary.isInternal || summary.isCapital}
              key={JSON.stringify([
                financialViewerKey(user),
                projectNumber,
                category,
                task,
              ])}
              projectNumber={projectNumber}
              task={task}
            />
          </section>
        ) : (
          <PageEmpty message="Project costs are not available in this environment." />
        )}
      </main>
    </ProjectPortfolioLayout>
  );
}

function ProjectCostsErrorBoundary({ error, reset }: ErrorComponentProps) {
  const retry = useRouteRetry(error, reset);
  const user = useUser();
  const presentation = getErrorPresentation(error, {
    403: {
      message: 'Walter can only show project costs you are allowed to open.',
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
