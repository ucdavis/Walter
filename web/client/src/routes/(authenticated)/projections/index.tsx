import { createFileRoute, redirect } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ProjectionPlanCard } from '@/components/projections/ProjectionPlanCard.tsx';
import { PrincipalInvestigatorsTable } from '@/components/project/PrincipalInvestigatorsTable.tsx';
import { PageEmpty } from '@/components/states/PageEmpty.tsx';
import { PageError } from '@/components/states/PageError.tsx';
import { PageLoading } from '@/components/states/PageLoading.tsx';
import { getErrorPresentation } from '@/lib/errorPresentation.ts';
import {
  managedPisQueryOptions,
  useManagedPisQuery,
} from '@/queries/project.ts';
import {
  ProjectionUnavailable,
  ProjectionViewer,
  useProjectionDenial,
} from '@/components/projections/ProjectionAvailability.tsx';
import { useFeatureFlagsQuery } from '@/queries/featureFlags.ts';
import {
  loadProjectionAccess,
  type RecentProjectionSummary,
  recentProjectionsQueryOptions,
} from '@/queries/projections.ts';
import { financialViewerKey } from '@/queries/user.ts';
import { canAccessPrincipalInvestigatorsNav } from '@/shared/auth/roleAccess.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

export const Route = createFileRoute('/(authenticated)/projections/')({
  beforeLoad: ({ context }) =>
    loadProjectionAccess(context, async (user) => {
      if (!canAccessPrincipalInvestigatorsNav(user.roles)) {
        const managed = await context.queryClient.ensureQueryData(
          managedPisQueryOptions(user.iamId, user)
        );
        if (managed.pis.length === 0) {
          throw redirect({
            params: { iamId: user.iamId },
            to: '/projections/$iamId',
          });
        }
      }
    }),
  component: ProjectionsEntry,
});

function ProjectionsEntry() {
  const user = useUser();
  const { data: flags } = useFeatureFlagsQuery();
  const { viewerKey } = Route.useRouteContext();
  return (
    <ProjectionViewer viewerKey={viewerKey}>
      {flags?.projectionsEnabled ? (
        <PrincipalInvestigatorChooser />
      ) : (
        <ProjectionUnavailable iamId={user.iamId} />
      )}
    </ProjectionViewer>
  );
}

function PrincipalInvestigatorChooser() {
  const user = useUser();
  const { error, isError, isPending, managedPis } = useManagedPisQuery(
    user.iamId
  );

  return (
    <main className="container">
      <div className="py-12">
        <h1 className="h1">Projections</h1>
        <RecentProjections />
        <section aria-labelledby="projection-investigators" className="mt-10">
          <h2 className="h2" id="projection-investigators">
            My Principal Investigators
          </h2>
          <p className="mt-2">
            Choose a principal investigator to view their projections.
          </p>
          {isPending ? (
            <PageLoading message="Fetching principal investigators..." />
          ) : isError ? (
            <PageError
              {...getErrorPresentation(error)}
              title="Unable to load principal investigators"
            />
          ) : managedPis.length === 0 ? (
            <PageEmpty message="You don't have any managed principal investigators to view yet." />
          ) : (
            <PrincipalInvestigatorsTable
              pis={managedPis}
              showActions={false}
              to="/projections/$iamId"
            />
          )}
        </section>
      </div>
    </main>
  );
}

function RecentProjections() {
  const recent = useQuery(recentProjectionsQueryOptions(useUser()));
  return (
    <section aria-labelledby="recent-projections" className="mt-6">
      <h2 className="h2" id="recent-projections">
        Latest projections
      </h2>
      <p className="mt-2 mb-4">
        The three newest plans you can access across Walter.
      </p>
      {recent.isPending ? (
        <PageLoading message="Fetching latest projections..." />
      ) : recent.isError ? (
        <PageError
          {...getErrorPresentation(recent.error)}
          actions={
            <button
              className="btn btn-primary"
              onClick={() => void recent.refetch()}
              type="button"
            >
              Try again
            </button>
          }
          title="Unable to load latest projections"
        />
      ) : recent.data.length === 0 ? (
        <p className="text-base-content/70">No saved plans yet.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {recent.data.map((projection) => (
            <RecentProjectionCard key={projection.id} summary={projection} />
          ))}
        </div>
      )}
    </section>
  );
}

function RecentProjectionCard({
  summary,
}: {
  summary: RecentProjectionSummary;
}) {
  const denial = useProjectionDenial(
    summary.piIamId,
    financialViewerKey(useUser())
  );
  return denial ? null : (
    <ProjectionPlanCard
      iamId={summary.piIamId}
      piName={summary.piName}
      summary={summary}
    />
  );
}
