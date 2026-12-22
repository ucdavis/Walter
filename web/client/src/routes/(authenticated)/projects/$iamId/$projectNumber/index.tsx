import { ProjectAlerts } from '@/components/alerts/ProjectAlerts.tsx';
import { ExpenditureCategoryBreakdown } from '@/components/project/ExpenditureCategoryBreakdown.tsx';
import {
  ChartStringCopyButton,
  FinjectorLink,
} from '@/components/project/FinjectorLink.tsx';
import { TaskBreakdown } from '@/components/project/TaskBreakdown.tsx';
import { NicknameEditor } from '@/components/project/NicknameEditor.tsx';
import { Nickname } from '@/components/project/Nickname.tsx';
import { ProjectDetails } from '@/components/project/ProjectDetails.tsx';
import { ProjectWorkbookButton } from '@/components/project/ProjectWorkbookButton.tsx';
import { PersonnelTable } from '@/components/project/PersonnelTable.tsx';
import {
  personnelQueryOptions,
  usePersonnelQuery,
} from '@/queries/personnel.ts';
import {
  featureFlagsQueryOptions,
  useFeatureFlagsQuery,
} from '@/queries/featureFlags.ts';
import {
  summarizeProjectByNumber,
  type ProjectSummary,
} from '@/lib/projectSummary.ts';
import {
  type ProjectRecord,
  projectsDetailQueryOptions,
  useProjectDiscrepancyState,
} from '@/queries/project.ts';

import { canViewProjectDiscrepancy } from '@/shared/auth/roleAccess.ts';
import { meQueryOptions } from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';
import { isAwardExpired } from '@/lib/date.ts';
import { buildFinjectorUrl } from '@/lib/finjector.ts';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  ClipboardDocumentListIcon,
  PresentationChartLineIcon,
  TableCellsIcon,
} from '@heroicons/react/24/outline';
import ProjectAdditionalInfo from '@/components/project/ProjectAdditionalInfo.tsx';

export const Route = createFileRoute(
  '/(authenticated)/projects/$iamId/$projectNumber/'
)({
  component: RouteComponent,
});

const ProjectNotFound = ({ projectNumber }: { projectNumber: string }) => (
  <main className="flex-1">
    <section className="card p-4 mt-8 max-w-prose">
      <h1 className="text-2xl font-semibold mb-3">Project not found</h1>
      <p className=" mb-6">
        We couldn&apos;t find any data for project{' '}
        <span className="font-mono">{projectNumber}</span>.<br /> It may have
        been archived or you might not have access.
      </p>
    </section>
  </main>
);

const formatStatusLabel = (status: string | null) =>
  status
    ? status
        .replaceAll(/[_-]+/g, ' ')
        .toLowerCase()
        .replaceAll(/\b\w/g, (letter) => letter.toUpperCase())
    : 'Not provided';

const normalizeStatusCode = (status: string | null) =>
  status?.trim().toUpperCase() ?? '';

const projectStatusDotClassByCode: Record<string, string> = {
  ACTIVE: 'bg-success',
  CLOSED: 'bg-base-content/30',
  EXPIRED: 'bg-warning',
  INACTIVE: 'bg-base-content/30',
};

const getProjectStatusDotClassName = (status: string | null) =>
  projectStatusDotClassByCode[normalizeStatusCode(status)] ??
  'bg-base-content/30';

function ProjectContent({
  iamId,
  projects,
  projectsReady,
  summary,
}: {
  iamId: string;
  projects: ProjectRecord[];
  projectsReady: boolean;
  summary: ProjectSummary;
}) {
  const queryClient = useQueryClient();
  const projectRecords = projects.filter(
    (p) => p.projectNumber === summary.projectNumber
  );
  const personnelQuery = usePersonnelQuery(iamId, [summary.projectNumber]);
  const flags = useFeatureFlagsQuery();
  const featureFlags = flags.data;
  const user = useUser();
  const canSeeDiscrepancy = canViewProjectDiscrepancy(
    user.roles,
    summary.pmEmployeeId,
    user.employeeId
  );
  const showReconciliation =
    (summary.isInternal || summary.isCapital) && canSeeDiscrepancy;
  const reconciliationState = useProjectDiscrepancyState(
    showReconciliation ? [summary.projectNumber] : []
  );
  const reconciliationStatus =
    showReconciliation && reconciliationState.isSuccess
      ? reconciliationState.discrepancies.has(summary.projectNumber)
        ? 'discrepancy'
        : 'balanced'
      : undefined;
  const finjectorUrl = buildFinjectorUrl(
    summary.projectNumber,
    summary.taskNum,
    summary.projectOwningOrgCode
  );
  const showProjectBurndown =
    !summary.isInternal &&
    featureFlags?.burndownEnabled &&
    !isAwardExpired(summary.awardEndDate);
  const showWorkbook = flags.isSuccess && flags.data.projectWorkbookEnabled;
  const showProjectCosts = featureFlags?.projectCostsEnabled;

  // A refresh can start before React redraws the button, or while ExcelJS builds the file.
  function current(
    { queryKey }: { queryKey: readonly unknown[] },
    data: unknown
  ) {
    const state = queryClient.getQueryState(queryKey);
    return (
      state?.status === 'success' &&
      state.fetchStatus === 'idle' &&
      state.data === data
    );
  }
  function workbookDataIsCurrent() {
    return (
      current(meQueryOptions(), user) &&
      current(featureFlagsQueryOptions(user.id), featureFlags) &&
      current(projectsDetailQueryOptions(iamId, user.id), projects) &&
      current(
        personnelQueryOptions(iamId, [summary.projectNumber], user.id),
        personnelQuery.data
      )
    );
  }

  return (
    <main className="flex-1 min-w-0">
      <section className="mt-8 mb-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="h1 max-w-4xl">
            <Nickname
              name={summary.displayName}
              nickname={summary.projectNickname}
            />
          </h1>
          <NicknameEditor
            current={summary.projectNickname}
            officialName={summary.displayName}
            projectNumber={summary.projectNumber}
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-base text-base-content/85">
          <span className="font-sans font-bold text-base-content">
            {summary.projectNumber}
          </span>
          {!summary.isInternal && !summary.isCapital && finjectorUrl && (
            <span className="inline-flex items-center gap-1">
              <FinjectorLink
                org={summary.projectOwningOrgCode}
                project={summary.projectNumber}
                task={summary.taskNum}
              >
                Open in Finjector
              </FinjectorLink>
              <ChartStringCopyButton
                org={summary.projectOwningOrgCode}
                project={summary.projectNumber}
                task={summary.taskNum}
              />
            </span>
          )}
          <span aria-hidden="true" className="text-base-content/70">
            |
          </span>
          <span className="inline-flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`h-2.5 w-2.5 rounded-full ${getProjectStatusDotClassName(summary.projectStatusCode)}`}
            />
            {formatStatusLabel(summary.projectStatusCode)}
          </span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            className={`badge font-sans font-bold badge-sm ${summary.isInternal ? 'badge-info' : 'badge-secondary'}`}
          >
            {`${projectRecords[0].projectType} Project`}
          </span>
          <span className="text-sm text-base-content/70">
            Source: Faculty & Department Portfolio Report (PPM)
          </span>
        </div>
        {summary.isInternal && (
          <div
            className="alert alert-soft alert-info mt-4 max-w-3xl"
            role="alert"
          >
            Totals for internal projects do not reflect transactions that have
            occurred since the latest data refresh or manual updates that are
            needed. Contact your fiscal officer with any questions.
          </div>
        )}
        <ProjectAlerts
          iamId={iamId}
          reconciliationStatus={reconciliationStatus}
          summary={summary}
        />
      </section>

      <ProjectDetails
        actions={
          summary.isInternal ||
          showProjectBurndown ||
          showProjectCosts ||
          showWorkbook ? (
            <>
              {summary.isInternal ? (
                <Link
                  className="btn btn-lg"
                  params={{ iamId, projectNumber: summary.projectNumber }}
                  search={{}}
                  to="/projects/$iamId/$projectNumber/expenditure-categories"
                >
                  <ClipboardDocumentListIcon className="h-4 w-4" />
                  Task Details
                </Link>
              ) : null}
              {showProjectBurndown ? (
                <Link
                  className="btn btn-lg"
                  params={{ iamId, projectNumber: summary.projectNumber }}
                  to="/projectburndown/$iamId/$projectNumber"
                >
                  <PresentationChartLineIcon className="h-4 w-4" />
                  Project Burndown
                </Link>
              ) : null}
              {showProjectCosts ? (
                <Link
                  className="btn btn-lg"
                  params={{ iamId, projectNumber: summary.projectNumber }}
                  to="/projectcosts/$iamId/$projectNumber"
                >
                  <TableCellsIcon className="h-4 w-4" />
                  Project Costs
                </Link>
              ) : null}
              {showWorkbook && (
                <ProjectWorkbookButton
                  iamId={iamId}
                  isCurrent={workbookDataIsCurrent}
                  key={`${user.id}/${iamId}/${summary.projectNumber}`}
                  loading={
                    !projectsReady ||
                    flags.fetchStatus !== 'idle' ||
                    personnelQuery.fetchStatus !== 'idle'
                  }
                  personnel={
                    personnelQuery.isSuccess ? personnelQuery.data : undefined
                  }
                  personnelError={
                    personnelQuery.isError && !personnelQuery.isFetching
                  }
                  records={projectRecords}
                  retryPersonnel={() => void personnelQuery.refetch()}
                  summary={summary}
                />
              )}
            </>
          ) : null
        }
        summary={summary}
      />

      <section className="section-margin">
        {summary.isInternal ? (
          <>
            <h2 className="h2">
              <TooltipLabel
                label="Task Breakdown"
                tooltip={tooltipDefinitions.taskBreakdown}
              />
            </h2>
            <div className="mt-4">
              <TaskBreakdown
                iamId={iamId}
                isInternal={summary.isInternal}
                projectCostsEnabled={showProjectCosts}
                projectNumber={summary.projectNumber}
                records={projectRecords}
              />
            </div>
          </>
        ) : (
          <>
            <h2 className="h2">Expenditure Category Breakdown</h2>
            <p className="mt-2 max-w-3xl">
              Expenses, commitments, and available balance by expenditure
              category.
            </p>
            <div className="mt-2">
              <ExpenditureCategoryBreakdown
                awardEndDate={summary.awardEndDate}
                awardStartDate={summary.awardStartDate}
                iamId={iamId}
                progressEnabled={featureFlags?.expenditureProgressEnabled}
                projectCostsEnabled={showProjectCosts}
                projectNumber={summary.projectNumber}
                records={projectRecords}
              />
            </div>
            {summary.isCapital && (
              <>
                <h2 className="h2 mt-8">
                  <TooltipLabel
                    label="Task Breakdown"
                    tooltip={tooltipDefinitions.taskBreakdown}
                  />
                </h2>
                <div className="mt-4">
                  <TaskBreakdown
                    iamId={iamId}
                    isInternal
                    projectCostsEnabled={showProjectCosts}
                    projectNumber={summary.projectNumber}
                    records={projectRecords}
                  />
                </div>
              </>
            )}
          </>
        )}
      </section>

      <section className="section-margin">
        <h2 className="h2 mb-2">Personnel</h2>
        {personnelQuery.isPending && (
          <p className="text-base-content/70 mt-4">Loading personnel...</p>
        )}
        {personnelQuery.isError && (
          <p className="text-error mt-4">Error loading personnel.</p>
        )}
        {personnelQuery.isSuccess && (
          <PersonnelTable data={personnelQuery.data ?? []} />
        )}
      </section>

      <ProjectAdditionalInfo summary={summary} />
    </main>
  );
}

function RouteComponent() {
  const { iamId, projectNumber } = Route.useParams();
  const user = useUser();
  const {
    data: projects,
    fetchStatus,
    isSuccess,
  } = useSuspenseQuery(projectsDetailQueryOptions(iamId, user.id));
  const summary = summarizeProjectByNumber(projects, projectNumber);

  if (!summary) {
    return <ProjectNotFound projectNumber={projectNumber} />;
  }

  return (
    <ProjectContent
      iamId={iamId}
      projects={projects}
      projectsReady={isSuccess && fetchStatus === 'idle'}
      summary={summary}
    />
  );
}
