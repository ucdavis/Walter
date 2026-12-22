import { PageLoading } from '@/components/states/PageLoading.tsx';
import { managedPisQueryOptions } from '@/queries/project.ts';
import { loadForViewer } from '@/queries/user.ts';
import { createFileRoute, Outlet } from '@tanstack/react-router';

export const Route = createFileRoute('/(authenticated)/projects')({
  component: RouteComponent,
  loader: ({ context: { queryClient } }) =>
    loadForViewer(queryClient, (user) =>
      queryClient.ensureQueryData(managedPisQueryOptions(user.iamId, user))
    ),
  pendingComponent: () => (
    <PageLoading message="Fetching Managed Investigators..." />
  ),
});

function RouteComponent() {
  return <Outlet />;
}
