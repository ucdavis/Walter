import { canUseAssistant } from '@/shared/auth/roleAccess.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { lazy, Suspense } from 'react';

// Loaded only for assistant users; the chat runtime is a large bundle.
const WalterAssistantDrawer = lazy(
  () => import('@/components/assistant/WalterAssistantDrawer.tsx')
);

export function WalterAssistant() {
  const user = useUser();

  if (!canUseAssistant(user.roles)) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <WalterAssistantDrawer />
    </Suspense>
  );
}
