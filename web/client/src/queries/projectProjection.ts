import { useQuery } from '@tanstack/react-query';
import { projectReportOptions } from '@/queries/project.ts';
import { financialViewerKey, type User } from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

export type ProjectionPeriodKind = 'actual' | 'blended' | 'projected';

/** Trailing actual months shown and averaged for the non-personnel run-rate. */
export type ProjectionHistoryMonths = 3 | 6 | 12;

export interface ProjectProjectionCategory {
  budget: number;
  committed: number;
  expenditureCategory: string;
  isPersonnel: number;
  remainingNow: number;
  spentToDate: number;
  /** People left out of projected salaries: pay split across earn codes is unknown (no UCP-310). Same on every row; Cognos source only. */
  unsplitPeople?: number | null;
}

export interface ProjectProjectionPeriod {
  actualAmount: number;
  displayPeriod: string;
  expenditureCategory: string;
  isPersonnel: number;
  kind: ProjectionPeriodKind;
  month: string;
  projectedAmount: number;
  remaining: number;
}

export interface ProjectProjectionResult {
  categories: ProjectProjectionCategory[];
  periods: ProjectProjectionPeriod[];
}

export const projectProjectionQueryOptions = (
  projectNumber: string,
  user: User,
  enabled = true,
  historyMonths: ProjectionHistoryMonths = 3
) => ({
  enabled: enabled && Boolean(projectNumber),
  ...projectReportOptions<ProjectProjectionResult>(
    projectNumber,
    user,
    `/api/project/projection/${encodeURIComponent(projectNumber)}?historyMonths=${historyMonths}`
  ),
  queryKey: [
    'project-projection',
    projectNumber,
    historyMonths,
    financialViewerKey(user),
  ] as const,
});

export const useProjectProjectionQuery = (
  projectNumber: string,
  enabled = true,
  historyMonths: ProjectionHistoryMonths = 3
) => {
  const user = useUser();
  return useQuery(
    projectProjectionQueryOptions(projectNumber, user, enabled, historyMonths)
  );
};
