import {
  validatePlanDetails,
  type PlanDetailsOperation,
} from '@/lib/projectionDetails.ts';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { HttpError } from '@/lib/api.ts';
import { computePiProjection } from '@/lib/piProjection.ts';
import {
  acknowledgeProjectionSave,
  createProjectionSession,
  type ProjectionSession,
} from '@/lib/projectionWorkspace.ts';
import type {
  Projection,
  ProjectionDraft,
  ProjectionSeedResponse,
  RefreshProjectionRequest,
  SaveProjectionRequest,
} from '@/queries/projections.ts';
import {
  validateProjectionAppointments,
  type AppointmentOperation,
} from '@/lib/projectionAppointments.ts';
import {
  validateProjectionExpenses,
  type ExpenseOperation,
} from '@/lib/projectionExpenses.ts';
import type { SourceOperation } from '@/lib/projectionSources.ts';

export interface ProjectionPersistence {
  loadSource?: (historyMonths: number) => Promise<ProjectionSeedResponse>;
  refresh?: (request: RefreshProjectionRequest) => Promise<Projection>;
  reload: () => Promise<Projection>;
  save: (request: SaveProjectionRequest) => Promise<Projection>;
}

/** A whole assistant proposal, or its undo, as one change to the draft. */
export type ProposalOperation = (
  session: ProjectionSession
) => { ok: false } | { ok: true; session: ProjectionSession };

export type RefreshOutcome = 'conflict' | 'failed' | 'saved';
type Conflict = 'conflict' | 'snapshotChanged' | 'deleted';

function conflictCode(error: unknown): Conflict | null {
  if (!(error instanceof HttpError)) {
    return null;
  }
  if (error.status === 404) {
    return 'deleted';
  }
  if (error.status !== 409) {
    return null;
  }
  return error.body &&
    typeof error.body === 'object' &&
    'code' in error.body &&
    error.body.code === 'snapshotChanged'
    ? 'snapshotChanged'
    : 'conflict';
}

function logFailure(operation: 'save' | 'refresh' | 'reload', error: unknown) {
  // Do not log the exception body or draft: both can contain personnel and salary information.
  // eslint-disable-next-line no-console
  console.error('Projection request failed', {
    operation,
    status: error instanceof HttpError ? error.status : null,
  });
}

function useSession(
  initialPlan: Projection,
  persistence?: ProjectionPersistence
) {
  const [session, setSession] = useState(() =>
    createProjectionSession(initialPlan)
  );
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>(
    'idle'
  );
  const [reloading, setReloading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadVersion, setReloadVersion] = useState(0);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestPending = useRef(false);
  const mounted = useRef(true);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const currentSession = useRef(session);
  // A save and a financial import can resolve in the same React batch. Every transition
  // advances this reference immediately so the next operation sees its acknowledgement.
  const updateSession = (next: ProjectionSession) => {
    currentSession.current = next;
    setSession(next);
  };
  const results = useMemo(
    () => computePiProjection(session.draft),
    [session.draft]
  );
  function applyOperation<
    Result extends { ok: false } | { ok: true; session: ProjectionSession },
  >(operation: (session: ProjectionSession) => Result): Result {
    const result = operation(currentSession.current);
    if (result.ok) {
      updateSession(result.session);
      setSaveStatus((status) => (status === 'saving' ? status : 'idle'));
    }
    return result;
  }

  const save = async () => {
    if (!persistence || requestPending.current) {
      return;
    }
    if (conflict) {
      setConflictOpen(true);
      return;
    }
    const submitted = currentSession.current;
    if (
      validatePlanDetails(
        {
          forecastMonths: submitted.draft.content.forecastMonths,
          name: submitted.draft.name,
          notes: submitted.draft.content.notes,
        },
        submitted.draft.seededAt
      ) ||
      validateProjectionAppointments(submitted.draft) ||
      validateProjectionExpenses(submitted.draft)
    ) {
      return;
    }
    const { content, name } = submitted.draft;
    // Capture the current applied draft on this click, independently of any open field buffer.
    const request = structuredClone({
      content,
      expectedSeededAt: submitted.baseline.seededAt,
      expectedUpdatedAt: submitted.baseline.updatedAt,
      name,
    });
    requestPending.current = true;
    setError(null);
    setConflictOpen(false);
    setSaveStatus('saving');
    try {
      const saved = await persistence.save(request);
      updateSession(
        acknowledgeProjectionSave(currentSession.current, submitted, saved)
      );
      setConflict(null);
      setSaveStatus('saved');
    } catch (error_) {
      const nextConflict = conflictCode(error_);
      if (nextConflict) {
        setConflict(nextConflict);
        setConflictOpen(true);
      } else {
        logFailure('save', error_);
        setError(
          'Save was not confirmed. Your changes are still here. Try Save plan again.'
        );
      }
      setSaveStatus('idle');
    } finally {
      requestPending.current = false;
    }
  };

  /** Replaces the session with a saved plan, so open editors must remount. */
  const replaceSession = (saved: Projection) => {
    updateSession({
      ...createProjectionSession(saved),
      revision: currentSession.current.revision + 1,
    });
    setReloadVersion((version) => version + 1);
    setConflict(null);
    setConflictOpen(false);
    setSaveStatus('idle');
  };

  const loadSource = () => {
    if (!persistence?.loadSource) {
      throw new Error('This plan cannot load source data.');
    }
    return persistence.loadSource(
      currentSession.current.draft.content.historyMonths
    );
  };

  /** Saves a merge of the saved plan, never of unsaved edits. */
  const refresh = async ({
    content,
    seededAt,
  }: ProjectionDraft): Promise<RefreshOutcome> => {
    if (!persistence?.refresh || requestPending.current) {
      return 'failed';
    }
    requestPending.current = true;
    setRefreshing(true);
    setError(null);
    try {
      const saved = await persistence.refresh({
        content,
        expectedUpdatedAt: currentSession.current.baseline.updatedAt,
        seededAt,
      });
      if (mounted.current) {
        replaceSession(saved);
      }
      return 'saved';
    } catch (error_) {
      const nextConflict = conflictCode(error_);
      if (nextConflict) {
        setConflict(nextConflict);
        setConflictOpen(true);
        return 'conflict';
      }
      logFailure('refresh', error_);
      return 'failed';
    } finally {
      requestPending.current = false;
      setRefreshing(false);
    }
  };

  const discardSaved = async () => {
    if (!persistence || requestPending.current) {
      return null;
    }
    requestPending.current = true;
    setReloading(true);
    setError(null);
    try {
      const saved = await persistence.reload();
      // A discarded plan may finish loading after departure; it must not navigate the next session.
      if (!mounted.current) {
        return null;
      }
      replaceSession(saved);
      return saved;
    } catch (error_) {
      logFailure('reload', error_);
      if (conflictCode(error_) === 'deleted') {
        setConflict('deleted');
      } else {
        setError(
          'The saved plan could not be loaded. Your changes are still here. Try Discard and reload again.'
        );
      }
      return null;
    } finally {
      requestPending.current = false;
      setReloading(false);
    }
  };

  return {
    applyAppointmentOperation: (operation: AppointmentOperation) =>
      applyOperation(operation),
    applyDetailsOperation: (operation: PlanDetailsOperation) =>
      applyOperation(operation),
    applyExpenseOperation: (operation: ExpenseOperation) =>
      applyOperation(operation),
    applyProposalOperation: (operation: ProposalOperation) =>
      applyOperation(operation),
    applySourceOperation: (operation: SourceOperation) =>
      applyOperation(operation),
    canRefresh: Boolean(persistence?.loadSource && persistence.refresh),
    canSave: Boolean(persistence),
    conflict,
    conflictOpen,
    discardSaved,
    dismissConflict: () => setConflictOpen(false),
    error,
    loadSource,
    persistenceStatus: persistence
      ? {
          conflict,
          conflictOpen,
          error,
          reloading,
          saveStatus,
          saving: saveStatus === 'saving',
        }
      : null,
    refresh,
    refreshing,
    reloading,
    reloadVersion,
    results,
    save,
    saveStatus,
    saving: saveStatus === 'saving',
    session,
    validationMessage:
      validatePlanDetails(
        {
          forecastMonths: session.draft.content.forecastMonths,
          name: session.draft.name,
          notes: session.draft.content.notes,
        },
        session.draft.seededAt
      ) ??
      validateProjectionAppointments(session.draft) ??
      validateProjectionExpenses(session.draft),
  };
}

const SessionContext = createContext<ReturnType<typeof useSession> | null>(
  null
);

/** Mount once for the open plan, above its changing sections and editor targets. */
export function ProjectionSessionProvider({
  children,
  initialPlan,
  persistence,
}: {
  children: ReactNode;
  initialPlan: Projection;
  persistence?: ProjectionPersistence;
}) {
  const value = useSession(initialPlan, persistence);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useProjectionSession() {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error('A projection workspace needs an open plan session.');
  }
  return value;
}
