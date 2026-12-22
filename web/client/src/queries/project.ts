import { useMemo } from 'react';
import { type QueryFunctionContext, useQuery } from '@tanstack/react-query';
import {
  fetchViewerJson,
  financialViewerKey,
  isAccessDenied,
  retryViewerRead,
  type User,
  viewerQueryFn,
} from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

export interface ProjectRecord {
  activityCode: string | null;
  activityDesc: string;
  awardCloseDate: string | null;
  awardEndDate: string | null;
  awardName: string | null;
  awardNumber: string | null;
  awardPi: string | null;
  awardStartDate: string | null;
  awardStatus: string | null;
  awardType: string | null;
  balance: number;
  billingCycle: string | null;
  budget: number;
  commitments: number;
  contractAdministrator: string | null;
  copi: string | null;
  costShareRequiredBySponsor: string | null;
  displayName: string;
  expenditureCategoryName: string | null;
  expenses: number;
  flowThroughFundsAmount: string | null;
  flowThroughFundsEndDate: string | null;
  flowThroughFundsPrimarySponsor: string | null;
  flowThroughFundsReferenceAwardName: string | null;
  flowThroughFundsStartDate: string | null;
  fundCode: string | null;
  fundDesc: string;
  grantAdministrator: string | null;
  ownerName: string | null;
  pa: string | null;
  pi: string | null;
  pm: string | null;
  pmEmployeeId: string | null;
  postReportingPeriod: string | null;
  ppmBudBal: number;
  ppmBudget: number;
  ppmCommitments: number;
  ppmExpenses: number;
  primarySponsorName: string | null;
  programCode: string | null;
  programDesc: string;
  projectBurdenCostRate: string | null;
  projectBurdenScheduleBase: string | null;
  projectEndDate: string | null;
  projectFund: string | null;
  projectName: string;
  /** Shared nickname attached by the server; absent when none is set. */
  projectNickname?: string | null;
  projectNumber: string;
  projectOwningOrg: string;
  projectOwningOrgCode: string;
  projectStartDate: string | null;
  projectStatusCode: string;
  projectType: string;
  purposeCode?: string | null;
  purposeDesc: string | null;
  sponsorAwardNumber: string | null;
  taskName: string;
  /** Shared nickname for this row's task; absent when none is set. */
  taskNickname?: string | null;
  taskNum: string;
  taskStatus: string;
}

export interface GLTransactionRecord {
  account: string | null;
  accountDescription: string | null;
  accountingSequenceNumber: string | null;
  activity: string | null;
  activityDescription: string | null;
  actualAmount: number;
  actualFlag: string | null;
  batchStatus: string | null;
  commitmentAmount: number;
  documentType: string | null;
  encumbranceTypeCode: string | null;
  entity: string | null;
  entityDescription: string | null;
  financialDepartment: string | null;
  financialDepartmentDescription: string | null;
  fund: string | null;
  fundDescription: string | null;
  journalAcctDate: string | null;
  journalBatchName: string | null;
  journalCategory: string | null;
  journalLineDescription: string | null;
  journalName: string | null;
  journalReference: string | null;
  journalSource: string | null;
  naturalAccountType: string | null;
  obligationAmount: number;
  periodName: string | null;
  program: string | null;
  programDescription: string | null;
  project: string | null;
  projectDescription: string | null;
  purpose: string | null;
  purposeDescription: string | null;
  reference: string | null;
  trackingNo: string | null;
}

export interface GLPPMReconciliationRecord {
  activityCode: string | null;
  activityDescription: string | null;
  dataSource: string;
  financialDepartment: string | null;
  fundCode: string | null;
  fundDescription: string | null;
  glActualAmount: number;
  /** Oracle's internal project id for Aggie Enterprise links; not the project number. */
  oracleProjectId: number | null;
  ppmBudBal: number;
  ppmBudget: number;
  ppmFundCode: string;
  ppmFundDescription: string | null;
  ppmItdExp: number;
  programCode: string | null;
  programDescription: string | null;
  project: string;
  projectDescription: string | null;
  remainingBalance: number;
}

export interface ManagedPiRecord {
  employeeId: string;
  iamId: string | null;
  name: string;
  projectCount: number;
}

export interface ManagedPisEnvelope {
  pis: ManagedPiRecord[];
  projectManager: {
    employeeId: string;
    iamId: string;
    name: string | null;
  } | null;
}

/**
 * Costs and every burndown window share one project access check. Cancel pending
 * reads before clearing their data so a late response cannot refill the cache.
 */
export const projectReportOptions = <T>(
  projectNumber: string,
  user: User,
  url: string
) => {
  const projectReport = JSON.stringify([
    projectNumber.trim().toUpperCase(),
    financialViewerKey(user),
  ]);
  return {
    meta: { projectReport },
    queryFn: async ({ client, queryKey, signal }: QueryFunctionContext) => {
      try {
        return await fetchViewerJson<T>(client, url, user.viewerScope, {
          rejectOn401: true,
          signal,
        });
      } catch (error) {
        if (!signal.aborted && isAccessDenied(error)) {
          const siblings = client.getQueryCache().findAll({
            predicate: (query) =>
              query.meta?.projectReport === projectReport &&
              query.queryKey !== queryKey,
          });
          for (const sibling of siblings) {
            void sibling.cancel({ silent: true });
            sibling.setState({
              data: undefined,
              dataUpdatedAt: 0,
              error,
              fetchStatus: 'idle',
              status: 'error',
            });
          }
        }
        throw error;
      }
    },
    retry: retryViewerRead,
    staleTime: 60 * 60 * 1000,
  };
};

export const projectsDetailQueryOptions = (iamId: string, viewer: User) => ({
  enabled: Boolean(iamId),
  queryFn: viewerQueryFn<ProjectRecord[]>(
    `/api/project/by-iam/${encodeURIComponent(iamId)}`,
    viewer.viewerScope
  ),
  queryKey: ['projects', 'by-iam', iamId, financialViewerKey(viewer)] as const,
  staleTime: 60 * 60 * 1000, // 1 hour
});

export const useProjectsDetailQuery = (iamId: string) => {
  const user = useUser();
  return useQuery(projectsDetailQueryOptions(iamId, user));
};

export const managedPisQueryOptions = (iamId: string, user: User) => ({
  enabled: Boolean(iamId),
  queryFn: viewerQueryFn<ManagedPisEnvelope>(
    `/api/project/managed/by-iam/${encodeURIComponent(iamId)}`,
    user.viewerScope
  ),
  queryKey: [
    'projects',
    'managed',
    'by-iam',
    iamId,
    financialViewerKey(user),
  ] as const,
  staleTime: 5 * 60 * 1000, // 5 minutes
});

export interface PiWithProjects {
  employeeId: string;
  iamId: string | null;
  name: string;
  projectCount: number;
  projects: ProjectRecord[];
  totalBalance: number;
  totalBudget: number;
}

export const useManagedPisQuery = (iamId: string) => {
  const user = useUser();
  const managedPisResult = useQuery(managedPisQueryOptions(iamId, user));

  return {
    error: managedPisResult.error,
    isError: managedPisResult.isError,
    isPending: managedPisResult.isPending,
    managedPis: managedPisResult.data?.pis ?? [],
    projectManagerName: managedPisResult.data?.projectManager?.name ?? null,
  };
};

export const projectsByNumberQueryOptions = (
  projectCodes: string[],
  user: User
) => ({
  enabled: projectCodes.length > 0,
  queryFn: viewerQueryFn<ProjectRecord[]>(
    `/api/project/byNumber?projectCodes=${encodeURIComponent(projectCodes.join(','))}`,
    user.viewerScope
  ),
  queryKey: [
    'projects-by-number',
    ...projectCodes,
    financialViewerKey(user),
  ] as const,
  staleTime: 60 * 60 * 1000, // 1 hour
});

export const glTransactionsQueryOptions = (
  projectCodes: string[],
  user: User
) => ({
  enabled: projectCodes.length > 0,
  queryFn: viewerQueryFn<GLTransactionRecord[]>(
    `/api/project/transactions?projectCodes=${encodeURIComponent(projectCodes.join(','))}`,
    user.viewerScope
  ),
  queryKey: [
    'gl-transactions',
    ...projectCodes,
    financialViewerKey(user),
  ] as const,
  staleTime: 5 * 60 * 1000, // 5 minutes
});

export const glPpmReconciliationQueryOptions = (
  projectCodes: string[],
  user: User
) => ({
  enabled: projectCodes.length > 0,
  queryFn: viewerQueryFn<GLPPMReconciliationRecord[]>(
    `/api/project/gl-ppm-reconciliation?projectCodes=${encodeURIComponent(projectCodes.join(','))}`,
    user.viewerScope
  ),
  queryKey: [
    'gl-ppm-reconciliation',
    ...projectCodes,
    financialViewerKey(user),
  ] as const,
  staleTime: 5 * 60 * 1000, // 5 minutes
});

/**
 * Non-blocking hook that fetches reconciliation data and returns a Set of
 * project numbers that have GL/PPM discrepancies (actuals only).
 */
export function useProjectDiscrepancyState(projectCodes: string[]) {
  const user = useUser();
  const query = useQuery(glPpmReconciliationQueryOptions(projectCodes, user));

  const discrepancies = useMemo(() => {
    const data = query.data;
    if (!data) {
      return new Set<string>();
    }

    // Flag a project if any chart string row is out of balance,
    // matching the per-row formula on the reconciliation page.
    const result = new Set<string>();
    for (const r of data) {
      if (Math.abs(r.glActualAmount + r.ppmBudBal) > 0.005) {
        result.add(r.project);
      }
    }
    return result;
  }, [query.data]);

  return {
    discrepancies,
    hasData: query.data !== undefined,
    isError: query.isError,
    isLoading: query.isLoading,
    isSuccess: query.isSuccess,
  };
}

export function useProjectDiscrepancies(projectCodes: string[]): Set<string> {
  return useProjectDiscrepancyState(projectCodes).discrepancies;
}
