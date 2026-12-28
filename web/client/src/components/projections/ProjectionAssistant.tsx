import { lazy, Suspense, useId, useState } from 'react';
import { useFeatureFlagsQuery } from '@/queries/featureFlags.ts';
import { canUseAssistant } from '@/shared/auth/roleAccess.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

const ProjectionAssistantPanel = lazy(
  () => import('@/components/projections/ProjectionAssistantPanel.tsx')
);

/** The button is hidden for convenience; the server's policy and flag are the actual gate. */
export function ProjectionAssistant({
  hasOpenEdit,
}: {
  hasOpenEdit: () => boolean;
}) {
  const panelId = useId();
  const { roles } = useUser();
  const enabled = useFeatureFlagsQuery().data?.projectionAssistantEnabled;
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  if (!enabled || !canUseAssistant(roles)) {
    return null;
  }
  return (
    <div className="mb-6">
      <button
        aria-controls={panelId}
        aria-expanded={open}
        className="btn"
        onClick={() => {
          setOpen(!open);
          setOpened(true);
        }}
        type="button"
      >
        Describe a change
      </button>
      {/* Hidden rather than unmounted, so closing keeps the conversation. */}
      <div className="mt-3" hidden={!open} id={panelId}>
        {opened && (
          <Suspense fallback={<p role="status">Loading</p>}>
            <ProjectionAssistantPanel hasOpenEdit={hasOpenEdit} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
