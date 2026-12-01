import { useRef, useState } from 'react';
import { PencilIcon } from '@heroicons/react/24/outline';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ProjectionDialog } from '@/components/projections/ProjectionDialog.tsx';
import {
  nicknameEditInfoQueryOptions,
  projectNicknamesQueryKey,
  upsertProjectNickname,
  useProjectNicknames,
} from '@/queries/projectNicknames.ts';

const NICKNAME_MAX_LENGTH = 40;

interface NicknameEditorProps {
  officialName: string;
  projectNumber: string;
  /** Omit to nickname the project itself. */
  taskNumber?: string;
}

/** Renders nothing unless the signed-in user is a PI or PM on the project. */
export function NicknameEditor(props: NicknameEditorProps) {
  const nicknames = useProjectNicknames();
  return nicknames.canEdit(props.projectNumber) ? (
    <EnabledNicknameEditor {...props} />
  ) : null;
}

function EnabledNicknameEditor({
  officialName,
  projectNumber,
  taskNumber,
}: NicknameEditorProps) {
  const nicknames = useProjectNicknames();
  const current = taskNumber
    ? nicknames.task(projectNumber, taskNumber)
    : nicknames.project(projectNumber);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const title = taskNumber ? 'Edit Task Name' : 'Edit Project Name';
  const { data: editInfo } = useQuery({
    ...nicknameEditInfoQueryOptions(projectNumber, taskNumber),
    enabled: open && Boolean(current),
  });

  const save = useMutation({
    mutationFn: (nickname: string) =>
      upsertProjectNickname({
        nickname,
        projectNumber,
        ...(taskNumber ? { taskNumber } : {}),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: projectNicknamesQueryKey,
      });
      setOpen(false);
    },
  });

  return (
    <>
      <button
        aria-label={`${taskNumber ? 'Edit nickname' : 'Edit Project Name'} for ${officialName}`}
        className={
          taskNumber
            ? 'btn btn-ghost btn-xs btn-square text-base-content/70'
            : 'btn ml-auto shrink-0'
        }
        onClick={() => {
          setDraft(current ?? officialName);
          save.reset();
          setOpen(true);
        }}
        title={taskNumber ? 'Edit nickname' : 'Edit Project Name'}
        type="button"
      >
        <PencilIcon aria-hidden="true" className="h-4 w-4" />
        {!taskNumber && 'Edit Project Name'}
      </button>
      {open && (
        <ProjectionDialog
          initialFocusRef={inputRef}
          onClose={() => setOpen(false)}
          title={title}
        >
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const nickname = draft.trim();
              save.mutate(nickname === officialName.trim() ? '' : nickname);
            }}
          >
            <label className="block">
              <span className="mb-2 block text-sm font-semibold">
                {taskNumber ? 'Task name' : 'Project name'}
              </span>
              <input
                className="input w-full"
                maxLength={NICKNAME_MAX_LENGTH}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Short name everyone will see"
                ref={inputRef}
                value={draft}
              />
            </label>
            {current && editInfo?.updatedAt && (
              <p className="text-sm text-base-content/70">
                Last updated{' '}
                <time dateTime={editInfo.updatedAt}>
                  {new Date(editInfo.updatedAt).toLocaleString('en-US', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
                {editInfo.updatedBy && ` by ${editInfo.updatedBy}`}
              </p>
            )}
            {save.isError && (
              <p className="text-error" role="alert">
                Could not save nickname.
              </p>
            )}
            <div className="modal-action flex-wrap">
              {current && (
                <button
                  className="btn btn-ghost"
                  disabled={save.isPending}
                  onClick={() => save.mutate('')}
                  type="button"
                >
                  Use official name
                </button>
              )}
              <button
                className="btn btn-ghost"
                onClick={() => setOpen(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                disabled={save.isPending}
                type="submit"
              >
                Save
              </button>
            </div>
          </form>
        </ProjectionDialog>
      )}
    </>
  );
}
