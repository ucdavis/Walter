import { createFileRoute, redirect } from '@tanstack/react-router';
import { SupplyChainChat } from '@/components/supply-chain/SupplyChainChat.tsx';
import { meQueryOptions } from '@/queries/user.ts';
import { canAccessSupplyChain } from '@/shared/auth/roleAccess.ts';

export const Route = createFileRoute('/(authenticated)/supply-chain')({
  beforeLoad: async ({ context }) => {
    const user = await context.queryClient.ensureQueryData(meQueryOptions());
    if (!canAccessSupplyChain(user.roles)) {
      throw redirect({ to: '/' });
    }
  },
  component: SupplyChainChat,
});
