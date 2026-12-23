import { fetchJson } from '@/lib/api.ts';
import {
  AssistantProvider,
  type AssistantSession,
} from '@ucdavis/caes-ai-assistant-react';
import {
  AssistantDrawer,
  AssistantLauncher,
} from '@ucdavis/caes-ai-assistant-react/ui';
import '@ucdavis/caes-ai-assistant-react/theme.css';

function createAssistantSession() {
  return fetchJson<AssistantSession>('/api/assistant/session', {
    method: 'POST',
  });
}

/** Floating "Ask Walter" launcher and drawer; the session is created on first open. */
export default function WalterAssistantDrawer() {
  return (
    <AssistantProvider
      createSession={createAssistantSession}
      title="Ask Walter"
    >
      <div className="walter-assistant">
        <AssistantLauncher
          closedLabel={
            <span className="walter-assistant__launcher-label">
              <img alt="" src="/walter-dark.svg" />
              Ask Walter
            </span>
          }
          openLabel="Close"
        />
        <AssistantDrawer
          panelProps={{
            composerProps: { placeholder: 'Ask about your projects' },
          }}
        />
      </div>
    </AssistantProvider>
  );
}
