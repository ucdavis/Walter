import { fetchJson } from '@/lib/api.ts';
import { type User, viewerRequest } from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { useQuery } from '@tanstack/react-query';

export type FeatureFlags = {
  burndownEnabled: boolean;
  expenditureProgressEnabled: boolean;
  nicknamesEnabled: boolean;
  projectCostsEnabled: boolean;
  projectionsEnabled: boolean;
  projectWorkbookEnabled: boolean;
  staffingListEnabled: boolean;
};

export const featureFlagsQueryOptions = (user: User) => ({
  queryFn: async (): Promise<FeatureFlags> => {
    return await fetchJson<FeatureFlags>(
      '/api/system/features',
      viewerRequest(user.viewerScope)
    );
  },
  // Identity separates browser results only; the server uses the authentication cookie.
  queryKey: [
    'system',
    'features',
    user.id,
    user.iamId,
    user.viewerScope,
  ] as const,
  refetchInterval: 2 * 60_000,
  staleTime: 60_000,
});

export const useFeatureFlagsQuery = () => {
  const user = useUser();
  return useQuery(featureFlagsQueryOptions(user));
};
