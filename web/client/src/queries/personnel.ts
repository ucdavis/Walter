import { useQuery } from '@tanstack/react-query';
import { fetchJson } from '@/lib/api.ts';
import {
  financialViewerKey,
  type User,
  viewerRequest,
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

  return {
    enabled: Boolean(trimmedIamId) && projectCodes.length > 0,
    queryFn: async (): Promise<PersonnelRecord[]> => {
      const params = new URLSearchParams();
      params.set('iamId', trimmedIamId);
      params.set('projectCodes', projectCodes.join(','));
      return await fetchJson<PersonnelRecord[]>(
        `/api/project/personnel?${params.toString()}`,
        viewerRequest(viewer.viewerScope)
      );
    },
    queryKey: [
      'personnel',
      'by-iam',
      trimmedIamId,
      projectCodes,
      financialViewerKey(viewer),
    ] as const,
    staleTime: 60 * 60 * 1000, // 1 hour
  };
};

export const usePersonnelQuery = (iamId: string, projectCodes: string[]) => {
  const user = useUser();
  return useQuery(personnelQueryOptions(iamId, projectCodes, user));
};
