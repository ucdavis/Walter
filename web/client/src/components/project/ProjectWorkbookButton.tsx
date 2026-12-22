import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import { downloadBlob } from '@/lib/downloadBlob.ts';
import type { ProjectSummary } from '@/lib/projectSummary.ts';
import type { PersonnelRecord } from '@/queries/personnel.ts';
import type { ProjectRecord } from '@/queries/project.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

interface ProjectWorkbookButtonProps {
  iamId: string;
  isCurrent: () => boolean;
  loading: boolean;
  personnel?: PersonnelRecord[];
  personnelError: boolean;
  records: ProjectRecord[];
  retryPersonnel: () => void;
  summary: ProjectSummary;
}

export function ProjectWorkbookButton({
  iamId,
  isCurrent,
  loading,
  personnel,
  personnelError,
  records,
  retryPersonnel,
  summary,
}: ProjectWorkbookButtonProps) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const disabled = busy || loading || !personnel || personnelError;

  // Leaving this project unmounts the button and cancels its pending download.
  const pending = useRef(false);
  useLayoutEffect(() => {
    return () => {
      pending.current = false;
    };
  }, []);

  async function download() {
    if (disabled || !personnel || !isCurrent()) {
      return;
    }
    pending.current = true;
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
      if (
        pending.current &&
        isCurrent() &&
        document.visibilityState !== 'hidden'
      ) {
        downloadBlob(file, file.name);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const tooltip = personnelError
    ? tooltipDefinitions.projectWorkbookError
    : loading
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
        <button className="btn btn-lg" onClick={retryPersonnel} type="button">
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
