import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { downloadBlob } from '@/lib/downloadBlob.ts';
import type { ProjectSummary } from '@/lib/projectSummary.ts';
import {
  featureFlagsQueryOptions,
  type FeatureFlags,
} from '@/queries/featureFlags.ts';
import {
  personnelQueryOptions,
  type PersonnelRecord,
} from '@/queries/personnel.ts';
import {
  projectsDetailQueryOptions,
  type ProjectRecord,
} from '@/queries/project.ts';
import {
  financialViewerKey,
  meQueryOptions,
  type User,
} from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

interface ProjectWorkbookButtonProps {
  accessReady: boolean;
  iamId: string;
  personnel?: PersonnelRecord[];
  personnelError: boolean;
  records: ProjectRecord[];
  retryPersonnel: () => void;
  summary: ProjectSummary;
}

export function ProjectWorkbookButton({
  accessReady,
  iamId,
  personnel,
  personnelError,
  records,
  retryPersonnel,
  summary,
}: ProjectWorkbookButtonProps) {
  const user = useUser();
  const queryClient = useQueryClient();
  const viewer = useQuery({
    ...meQueryOptions(),
    refetchOnMount: false,
  });
  const { refetch } = viewer;
  const session = useRef(0);
  useLayoutEffect(() => {
    // Sign-in can change in another tab. Invalidate pending exports even if the same viewer returns.
    function checkViewer(event?: Event) {
      session.current += 1;
      if (event?.type !== 'blur' && document.visibilityState !== 'hidden') {
        void refetch({ cancelRefetch: true });
      }
    }
    checkViewer();
    window.addEventListener('blur', checkViewer);
    window.addEventListener('focus', checkViewer);
    window.addEventListener('visibilitychange', checkViewer);
    return () => {
      session.current += 1;
      window.removeEventListener('blur', checkViewer);
      window.removeEventListener('focus', checkViewer);
      window.removeEventListener('visibilitychange', checkViewer);
    };
  }, [refetch]);

  const viewerKey = financialViewerKey(user);
  const checkingViewer =
    !viewer.isFetchedAfterMount ||
    !viewer.isSuccess ||
    viewer.fetchStatus !== 'idle' ||
    financialViewerKey(viewer.data) !== viewerKey;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!accessReady) {
    return null;
  }
  const disabled = busy || checkingViewer || personnelError || !personnel;

  /** A refresh can invalidate the selected records while the browser builds the file. */
  function canDownload() {
    const identity = queryClient.getQueryState<User>(meQueryOptions().queryKey);
    const flags = queryClient.getQueryState<FeatureFlags>(
      featureFlagsQueryOptions(user).queryKey
    );
    const projects = queryClient.getQueryState<ProjectRecord[]>(
      projectsDetailQueryOptions(iamId, user).queryKey
    );
    const staff = queryClient.getQueryState<PersonnelRecord[]>(
      personnelQueryOptions(iamId, [summary.projectNumber], user).queryKey
    );
    const selected = projects?.data?.filter(
      (record) => record.projectNumber === summary.projectNumber
    );
    return (
      document.visibilityState !== 'hidden' &&
      [identity, flags, projects, staff].every(
        (query) => query?.status === 'success' && query.fetchStatus === 'idle'
      ) &&
      identity?.data &&
      financialViewerKey(identity.data) === viewerKey &&
      flags?.data?.projectWorkbookEnabled &&
      staff?.data === personnel &&
      selected?.length === records.length &&
      selected.every((record, index) => record === records[index])
    );
  }

  async function download() {
    if (disabled || !personnel || !canDownload()) {
      return;
    }
    const startedIn = session.current;
    setBusy(true);
    setFailed(false);
    try {
      const { createProjectWorkbookFile } = await import(
        '@/lib/excel/projectWorkbook.ts'
      );
      const file = await createProjectWorkbookFile({
        iamId,
        personnel,
        records,
        summary,
      });
      if (startedIn === session.current && canDownload()) {
        downloadBlob(file, file.name);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  const tooltip = personnelError
    ? tooltipDefinitions.projectWorkbookError
    : checkingViewer || !personnel
      ? tooltipDefinitions.projectWorkbookLoading
      : tooltipDefinitions.projectWorkbook;

  return (
    <>
      <TooltipLabel
        asChild={!disabled}
        label={
          <button
            aria-busy={busy}
            className="btn btn-lg disabled:pointer-events-none"
            disabled={disabled}
            onClick={download}
            type="button"
          >
            <ArrowDownTrayIcon aria-hidden="true" className="h-4 w-4" />
            {busy ? 'Preparing workbook…' : 'Export Project Workbook'}
          </button>
        }
        tooltip={busy ? undefined : tooltip}
      />
      {personnelError && (
        <button
          className="btn btn-lg"
          disabled={checkingViewer}
          onClick={retryPersonnel}
          type="button"
        >
          Retry personnel
        </button>
      )}
      <span className={failed ? 'text-error w-full' : 'sr-only'} role="status">
        {failed
          ? 'Could not create the workbook. Please try exporting again.'
          : busy
            ? 'Preparing workbook…'
            : ''}
      </span>
    </>
  );
}
