import { useQuery } from '@tanstack/react-query';
import {
  financialViewerKey,
  retryViewerRead,
  type User,
  viewerQueryFn,
  withdrawQueries,
} from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

export interface PersonnelRecord {
  accountCode?: string | null;
  compositeBenefitRate: number | null;
  distributionPercent: number | null;
  /** 391 earn code of this funding line ('' = default distribution). Cognos source only. */
  earnCode?: string | null;
  /** This earn code's share of the person's pay (1 when not split). Cognos source only. */
  earnCodeShare?: number | null;
  /** BaseOnly | Split | Unsplit. Cognos source only. */
  earnCodeStatus?: string | null;
  employeeId: string;
  fte: number | null;
  fundingEffectiveDate: string | null;
  fundingEndDate: string | null;
  /** Funding entry effective after the last load (Cognos source only). */
  isFuture: boolean;
  jobCode: string | null;
  jobEffectiveDate: string | null;
  jobEndDate: string | null;
  monthlyRate: number | null;
  name: string;
  positionDescription: string;
  positionNumber: string;
  projectDescription: string;
  projectId: string;
  projectType: string | null;
  task: string | null;
}

export const personnelQueryOptions = (
  iamId: string,
  projectCodes: string[],
  viewer: User
) => {
  const trimmedIamId = iamId.trim();
  const viewerKey = financialViewerKey(viewer);
  const params = new URLSearchParams({
    iamId: trimmedIamId,
    projectCodes: projectCodes.join(','),
  });

  return {
    enabled: Boolean(trimmedIamId) && projectCodes.length > 0,
    queryFn: viewerQueryFn<PersonnelRecord[]>(
      `/api/project/personnel?${params.toString()}`,
      viewer.viewerScope,
      {
        onDenied: ({ client, queryKey }, error) => {
          // The portfolio and individual projects can contain the same payroll rows.
          const denied = new Set(
            projectCodes.map((code) => code.trim().toUpperCase())
          );
          withdrawQueries(
            client,
            {
              predicate: ({ queryKey: [, , , codes, key] }) =>
                key === viewerKey &&
                Array.isArray(codes) &&
                codes.some((code) => denied.has(code.trim().toUpperCase())),
              queryKey: ['personnel', 'by-iam', trimmedIamId],
            },
            error,
            queryKey
          );
        },
      }
    ),
    queryKey: [
      'personnel',
      'by-iam',
      trimmedIamId,
      projectCodes,
      viewerKey,
    ] as const,
    retry: retryViewerRead,
    staleTime: 60 * 60 * 1000, // 1 hour
  };
};

export const usePersonnelQuery = (iamId: string, projectCodes: string[]) => {
  const user = useUser();
  return useQuery(personnelQueryOptions(iamId, projectCodes, user));
};
