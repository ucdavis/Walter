import { loadForViewer, type User, viewerQueryFn } from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { type QueryClient, useQuery } from '@tanstack/react-query';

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
  queryFn: viewerQueryFn<FeatureFlags>(
    '/api/system/features',
    user.viewerScope
  ),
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

export const loadViewerFlags = (client: QueryClient) =>
  loadForViewer(client, async (user) => ({
    flags: await client.fetchQuery(featureFlagsQueryOptions(user)),
    user,
  }));

export const useFeatureFlagsQuery = () => {
  const user = useUser();
  return useQuery(featureFlagsQueryOptions(user));
};
