import { PlanChanges } from '@/components/projections/PlanChanges.tsx';
import { isAssistantView } from '@/components/projections/staffing/staffing.ts';
import { ViewSwitcher } from '@/components/projections/staffing/StaffingViews.tsx';
import { DuplicateProjectionButton } from '@/components/projections/DuplicateProjectionButton.tsx';
import type { Projection } from '@/queries/projections.ts';
import { useFundingSummaryMotion } from '@/components/projections/useFundingSummaryMotion.ts';
import { FundingOutlookNotice } from '@/components/projections/FundingOutlookSummary.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';
import { buildProjectionOutlook } from '@/lib/projectionOutlook.ts';
import {
  BanknotesIcon,
  ChartBarIcon,
  Cog6ToothIcon,
  DocumentTextIcon,
  ExclamationTriangleIcon,
  ListBulletIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import {
  PlanDetailsEditor,
  type PlanDetailsEditorHandle,
} from '@/components/projections/PlanDetailsEditor.tsx';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import {
  FundingOutlook,
  type FundingOutlookHandle,
} from '@/components/projections/FundingOutlook.tsx';
import { editPlanDetails } from '@/lib/projectionDetails.ts';
import {
  ExpensesEditor,
  type ExpensesEditorHandle,
} from '@/components/projections/ExpensesEditor.tsx';
import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from 'react';
import {
  FundingSourcesEditor,
  type FundingSourcesEditorHandle,
} from '@/components/projections/FundingSourcesEditor.tsx';
import type { SourceOperation } from '@/lib/projectionSources.ts';
import {
  isProjectionDirty,
  readProjectionLocation,
  readProjectionWorkspace,
  type ProjectionNavigation,
  type ProjectionWorkspaceSnapshot,
} from '@/lib/projectionWorkspace.ts';
import { useProjectionSession } from '@/components/projections/ProjectionSession.tsx';
import { ProjectionNavigationGuard } from '@/components/projections/ProjectionNavigationGuard.tsx';
import {
  ProjectionSaveControls,
  ProjectionSaveFeedback,
} from '@/components/projections/ProjectionSaveControls.tsx';
import {
  StaffingEditor,
  type StaffingEditorHandle,
} from '@/components/projections/StaffingEditor.tsx';

export interface ProjectionWorkspaceHandle {
  read: () => ProjectionWorkspaceSnapshot;
}

export function ProjectionWorkspace({
  iamId,
  onDeleted,
  onDuplicated,
  onNavigate: navigate,
  planPath,
  ref,
  search,
}: {
  iamId?: string;
  onDeleted?: () => Promise<void>;
  onDuplicated?: (saved: Projection) => Promise<void>;
  onNavigate: (location: ProjectionNavigation, replace?: boolean) => void;
  planPath?: string;
  ref?: Ref<ProjectionWorkspaceHandle>;
  search: Record<string, unknown>;
}) {
  const {
    applyAppointmentOperation,
    applyDetailsOperation,
    applyExpenseOperation,
    applySourceOperation,
    conflict,
    error,
    persistenceStatus,
    reloading,
    reloadVersion,
    results,
    saving,
    session,
  } = useProjectionSession();
  const [duplicating, setDuplicating] = useState(false);
  const summaryId = useId();
  const deletionConfirmed = useRef(false);
  const duplicateDisabled =
    saving ||
    reloading ||
    Boolean(error || conflict) ||
    isProjectionDirty(session);
  const { draft } = session;
  const outlook = buildProjectionOutlook(draft, results);
  const hasShortfall =
    outlook.shortfallSources.length > 0 ||
    outlook.categoryShortfallSources.length > 0;
  const hasFundingWarnings =
    hasShortfall ||
    outlook.gapAppointmentIds.length > 0 ||
    outlook.overlapAppointmentIds.length > 0;
  const {
    animating: summaryAnimating,
    containerRef,
    contentRef,
    minimized: summaryMinimized,
    minimizeRef: minimizeSummaryRef,
    noticeRef,
    restoreRef: restoreSummaryRef,
    toggle: toggleSummary,
  } = useFundingSummaryMotion(hasFundingWarnings);
  const location = readProjectionLocation(search, draft);
  const compareStaffing = ['localhost', '127.0.0.1', '[::1]'].includes(
    window.location.hostname
  );
  const staffingView =
    compareStaffing &&
    (search.staffingView === 'guided' ||
      search.staffingView === 'calendar' ||
      search.staffingView === 'worksheet' ||
      search.staffingView === 'paint' ||
      search.staffingView === 'choices' ||
      search.staffingView === 'blocks' ||
      search.staffingView === 'board' ||
      search.staffingView === 'scenario' ||
      isAssistantView(search.staffingView))
      ? search.staffingView
      : undefined;
  const compactSummary =
    !!staffingView && location.section === 'staffing' && hasFundingWarnings;
  const warningsPanel = useRef<HTMLDetailsElement>(null);
  const [manualStaffing, setManualStaffing] = useState(false);
  const [editingDetails, setEditingDetails] = useState(false);
  const detailsEditorRef = useRef<PlanDetailsEditorHandle>(null);
  const editorRef = useRef<StaffingEditorHandle>(null);
  const expenseEditorRef = useRef<ExpensesEditorHandle>(null);
  const sourceEditorRef = useRef<FundingSourcesEditorHandle>(null);
  const outlookRef = useRef<FundingOutlookHandle>(null);
  const categoryFocus = useRef(false);
  const pendingSourceFocus = useRef<number | null>(null);
  useEffect(() => {
    // Only an explicit source action moves the view; history restores its own scroll position.
    if (
      pendingSourceFocus.current !== null &&
      location.section === 'overview' &&
      location.fundingSourceId === pendingSourceFocus.current
    ) {
      if (categoryFocus.current) {
        outlookRef.current?.focusCategoryBudgets();
      } else {
        outlookRef.current?.focusSelectedSource();
      }
    }
    pendingSourceFocus.current = null;
  }, [location.section, location.fundingSourceId, location.issues.length]);
  function onNavigate(
    target: ProjectionNavigation,
    replace = false,
    categories = false
  ) {
    categoryFocus.current = categories;
    pendingSourceFocus.current = null;
    if (target.section === 'overview' && target.source !== undefined) {
      if (
        location.section === 'overview' &&
        target.source === location.fundingSourceId &&
        outlookRef.current
      ) {
        if (categoryFocus.current) {
          outlookRef.current?.focusCategoryBudgets();
        } else {
          outlookRef.current?.focusSelectedSource();
        }
      } else {
        pendingSourceFocus.current = target.source;
      }
    }
    navigate(staffingView ? { staffingView, ...target } : target, replace);
  }
  const sourceSearch =
    location.fundingSourceId === null
      ? {}
      : { source: location.fundingSourceId };

  function applySources(operation: SourceOperation) {
    const result = applySourceOperation(operation);
    if (
      result.ok &&
      location.fundingSourceId !== null &&
      !result.session.draft.content.fundingSources.some(
        ({ id }) => id === location.fundingSourceId
      )
    ) {
      onNavigate({ section: 'funding' }, true);
    }
    return result;
  }

  useImperativeHandle(ref, () => ({
    read: () =>
      readProjectionWorkspace(
        session,
        location,
        results,
        detailsEditorRef.current?.read() ??
          editorRef.current?.read() ??
          sourceEditorRef.current?.read() ??
          expenseEditorRef.current?.read() ??
          null,
        persistenceStatus
      ),
  }));

  const warningReview =
    staffingView === 'cards'
      ? {
          onChange: (open: boolean) => {
            if (warningsPanel.current) {
              warningsPanel.current.open = false;
            }
            setManualStaffing(false);
            onNavigate(
              {
                ...sourceSearch,
                section: 'staffing',
                ...(open ? { staffingWarnings: true } : {}),
              },
              true
            );
          },
          open:
            search.staffingWarnings === true ||
            search.staffingWarnings === 'true',
        }
      : undefined;
  const summary = (
    <FundingOutlookNotice
      minimizeRef={minimizeSummaryRef}
      minimizeTooltipEnabled={!summaryMinimized && !summaryAnimating}
      onMinimize={compactSummary ? undefined : toggleSummary}
      onNavigate={(target) => {
        if (warningReview && target.section === 'staffing') {
          warningReview.onChange(true);
        } else {
          onNavigate(target);
        }
      }}
      onViewCategoryBalances={(id) =>
        onNavigate({ section: 'overview', source: id }, false, true)
      }
      outlook={outlook}
      ref={noticeRef}
      summaryId={summaryId}
    />
  );
  return (
    <div className="relative min-w-0" ref={containerRef}>
      {compactSummary ? (
        <details className="mb-4 text-sm" ref={warningsPanel}>
          <summary className="cursor-pointer font-semibold text-error">
            View plan-wide funding warnings
          </summary>
          <div className="mt-3">{summary}</div>
        </details>
      ) : (
        <div hidden={summaryMinimized} id={summaryId}>
          {summary}
        </div>
      )}
      <div ref={contentRef}>
        <header className="mb-6 flex flex-wrap items-start justify-between gap-4 md:items-center">
          <div className="min-w-0 flex-1 basis-80">
            <div className="flex items-start gap-2">
              <h1 className="h1 min-w-0 break-words">{draft.name}</h1>
              {!compactSummary && summaryMinimized && hasFundingWarnings && (
                <TooltipLabel
                  asChild
                  focusEnabled={!summaryAnimating}
                  hoverEnabled={!summaryAnimating}
                  label={
                    <button
                      aria-controls={summaryId}
                      aria-expanded="false"
                      aria-label="Show funding summary"
                      className="btn btn-ghost btn-sm btn-square shrink-0 border-error/30 bg-error/5 text-error"
                      onClick={toggleSummary}
                      ref={restoreSummaryRef}
                      type="button"
                    >
                      <ExclamationTriangleIcon
                        aria-hidden="true"
                        className="size-5"
                      />
                    </button>
                  }
                  open={summaryAnimating ? false : undefined}
                  tooltip={tooltipDefinitions.showFundingSummary}
                />
              )}
            </div>
            <p className="subtitle">
              {fundingMonthLabel(results.forecastWindow.startMonth)} onward ·{' '}
              {draft.content.forecastMonths} months
              <span
                className="mt-1 block text-base-content/85 xl:ms-4 xl:mt-0 xl:inline"
                role="status"
              >
                {saving
                  ? 'Saving…'
                  : isProjectionDirty(session)
                    ? 'Unsaved changes'
                    : 'Saved in Walter'}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              aria-label="Edit plan details"
              className="btn"
              onClick={() => setEditingDetails(true)}
              type="button"
            >
              <Cog6ToothIcon aria-hidden="true" className="size-5 shrink-0" />
              Plan details
            </button>
            <ProjectionSaveControls />
            {iamId && onDuplicated && (
              <DuplicateProjectionButton
                canDuplicate={() =>
                  ![
                    detailsEditorRef.current?.read(),
                    editorRef.current?.read(),
                    sourceEditorRef.current?.read(),
                    expenseEditorRef.current?.read(),
                  ].some((editor) => editor?.hasChanges)
                }
                disabled={duplicateDisabled}
                iamId={iamId}
                onBusyChange={setDuplicating}
                onCreated={onDuplicated}
                projection={session.baseline}
              />
            )}
          </div>
        </header>
        {editingDetails && (
          <PlanDetailsEditor
            deleteDisabled={saving || reloading || duplicating}
            iamId={iamId}
            key={reloadVersion}
            onApply={(inputs) =>
              applyDetailsOperation((current) =>
                editPlanDetails(current, inputs)
              )
            }
            onClose={() => setEditingDetails(false)}
            onDeleted={
              onDeleted
                ? async () => {
                    deletionConfirmed.current = true;
                    await onDeleted();
                  }
                : undefined
            }
            plan={draft}
            ref={detailsEditorRef}
          />
        )}

        <ProjectionSaveFeedback onNavigate={onNavigate} search={search} />

        <nav
          aria-label="Plan sections"
          className={
            staffingView && location.section === 'staffing'
              ? 'mb-2 overflow-x-auto'
              : 'mb-6 overflow-x-auto'
          }
        >
          <div className="join flex w-full min-w-max">
            {(
              [
                {
                  Icon: ChartBarIcon,
                  label: 'Overview',
                  section: 'overview',
                },
                {
                  Icon: BanknotesIcon,
                  label: 'Funding',
                  section: 'funding',
                },
                { Icon: UserGroupIcon, label: 'Staffing', section: 'staffing' },
                {
                  Icon: ListBulletIcon,
                  label: 'Other direct costs',
                  section: 'expenses',
                },
                {
                  Icon: DocumentTextIcon,
                  label: 'Plan changes',
                  section: 'changes',
                },
              ] as const
            ).map(({ Icon, label, section }) => (
              <button
                aria-current={location.section === section ? 'page' : undefined}
                className={`btn join-item flex-1 gap-2 px-3 text-base whitespace-nowrap ${location.section === section ? 'btn-primary' : ''}`}
                key={section}
                onClick={() =>
                  onNavigate(
                    section === 'overview' || section === 'staffing'
                      ? { ...sourceSearch, section }
                      : { section }
                  )
                }
                type="button"
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                {label}
              </button>
            ))}
          </div>
        </nav>

        {location.issues.length > 0 ? (
          <section
            className="mt-6 rounded-box border border-warning p-5"
            role="alert"
          >
            <h2 className="text-xl font-bold">
              This plan location cannot be opened
            </h2>
            {location.issues.map((issue) => (
              <p className="mt-2" key={issue}>
                {issue}
              </p>
            ))}
            <button
              className="btn mt-4"
              onClick={() => onNavigate({ section: 'overview' }, true)}
              type="button"
            >
              Open plan overview
            </button>
          </section>
        ) : location.section === 'overview' ? (
          <FundingOutlook
            draft={draft}
            onNavigate={onNavigate}
            onViewCategoryBalances={(id) =>
              onNavigate({ section: 'overview', source: id }, false, true)
            }
            outlook={outlook}
            ref={outlookRef}
            results={results}
            selectedSourceId={location.fundingSourceId}
          />
        ) : location.section === 'funding' ? (
          <section>
            <FundingSourcesEditor
              iamId={iamId}
              key={`${reloadVersion}:${location.fundingSourceId ?? 'list'}`}
              onOperation={applySources}
              ref={sourceEditorRef}
              session={session}
              sourceTarget={{
                id: location.fundingSourceId,
                onChange: (id) =>
                  onNavigate(
                    id === null
                      ? { section: 'funding' }
                      : { section: 'funding', source: id },
                    id === null
                  ),
              }}
            />
          </section>
        ) : location.section === 'staffing' ? (
          <section>
            {compareStaffing && (
              <ViewSwitcher
                onChange={(view) => {
                  setManualStaffing(false);
                  navigate({
                    ...sourceSearch,
                    section: 'staffing',
                    ...(view ? { staffingView: view } : {}),
                  });
                }}
                view={staffingView}
              />
            )}
            <StaffingEditor
              appointmentFunding={results.appointmentFunding}
              forecastWindow={results.forecastWindow}
              key={`${staffingView}:${reloadVersion}:${location.appointmentId ?? 'list'}:${location.fundingMonth ?? 'details'}:${location.fundingDate ?? ''}`}
              manualMode={
                isAssistantView(staffingView)
                  ? {
                      active: manualStaffing,
                      toggle: () => setManualStaffing((value) => !value),
                    }
                  : undefined
              }
              onOperation={applyAppointmentOperation}
              onViewSource={(id) =>
                onNavigate({ section: 'overview', source: id }, false, true)
              }
              ref={editorRef}
              results={results}
              session={session}
              target={{
                fundingDate: location.fundingDate,
                fundingMonth: location.fundingMonth,
                id: location.appointmentId,
                onChange: (id, month) =>
                  onNavigate(
                    id === null
                      ? { ...sourceSearch, section: 'staffing' }
                      : {
                          ...sourceSearch,
                          appointment: id,
                          ...(month ? { fundingMonth: month } : {}),
                          section: 'staffing',
                        },
                    id === null
                  ),
              }}
              view={staffingView}
              warningReview={warningReview}
            />
          </section>
        ) : location.section === 'changes' ? (
          <PlanChanges draft={draft} />
        ) : (
          <section>
            <ExpensesEditor
              key={`${reloadVersion}:${location.fundingSourceId ?? 'all'}`}
              onOperation={applyExpenseOperation}
              onViewSource={(id) =>
                onNavigate({ section: 'overview', source: id })
              }
              ref={expenseEditorRef}
              session={session}
              sourceTarget={{
                id: location.fundingSourceId,
                onChange: (id) =>
                  onNavigate(
                    id === null
                      ? { section: 'expenses' }
                      : { section: 'expenses', source: id }
                  ),
              }}
            />
          </section>
        )}
        {planPath && (
          <ProjectionNavigationGuard
            allowDeparture={() => deletionConfirmed.current}
            pendingEditor={() =>
              detailsEditorRef.current?.read() ??
              editorRef.current?.read() ??
              sourceEditorRef.current?.read() ??
              expenseEditorRef.current?.read() ??
              null
            }
            planPath={planPath}
          />
        )}
      </div>
    </div>
  );
}
