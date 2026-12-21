import { useEffect, useRef, useState } from 'react';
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
  iamId: string;
  personnel?: PersonnelRecord[];
  personnelError: boolean;
  projectReady: boolean;
  records: ProjectRecord[];
  retryPersonnel: () => void;
  summary: ProjectSummary;
}

export function ProjectWorkbookButton({
  iamId,
  personnel,
  personnelError,
  projectReady,
  records,
  retryPersonnel,
  summary,
}: ProjectWorkbookButtonProps) {
  const user = useUser();
  const queryClient = useQueryClient();
  const viewer = useQuery({
    ...meQueryOptions(),
    refetchOnMount: personnel ? 'always' : true,
  });
  const { refetch } = viewer;
  const session = useRef(0);
  useEffect(() => {
    function onWindowChange(event: Event) {
      session.current += 1;
      if (event.type !== 'blur' && document.visibilityState !== 'hidden') {
        void refetch({ cancelRefetch: true });
      }
    }
    window.addEventListener('blur', onWindowChange);
    window.addEventListener('focus', onWindowChange);
    window.addEventListener('visibilitychange', onWindowChange);
    return () => {
      session.current += 1;
      window.removeEventListener('blur', onWindowChange);
      window.removeEventListener('focus', onWindowChange);
      window.removeEventListener('visibilitychange', onWindowChange);
    };
  }, [refetch]);

  const viewerKey = financialViewerKey(user);
  const checkingViewer =
    !viewer.isSuccess ||
    viewer.fetchStatus !== 'idle' ||
    financialViewerKey(viewer.data) !== viewerKey;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!projectReady) {
    return null;
  }
  const disabled = busy || checkingViewer || personnelError || !personnel;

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
      [identity, projects, staff].every(
        (query) => query?.status === 'success' && query.fetchStatus === 'idle'
      ) &&
      identity?.data &&
      financialViewerKey(identity.data) === viewerKey &&
      flags?.status === 'success' &&
      flags.data?.projectWorkbookEnabled &&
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
