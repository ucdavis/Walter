import type { HttpError } from '@/lib/api.ts';
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import {
  isAccessDenied,
  fetchViewerJson,
  financialViewerKey,
  retryViewerRead,
  type User,
  viewerQueryFn,
  withdrawQueries,
} from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { useFeatureFlagsQuery } from '@/queries/featureFlags.ts';

/** A shared short name for a project, or for one of its tasks when taskNumber is set. */
export interface ProjectNicknameDto {
  nickname: string;
  projectNumber: string;
  /** Empty string means the nickname is for the project itself. */
  taskNumber: string;
}

export interface NicknameEditInfo {
  updatedAt: string | null;
  updatedBy: string | null;
}

const normalize = (value: string | null | undefined) =>
  (value ?? '').trim().toUpperCase();

const editableKey = (viewer: User) =>
  ['project-nicknames', 'editable', financialViewerKey(viewer)] as const;

/** Editing rights and last-editor names share a project-level permission across tasks. */
function withdrawNicknameAccess(
  client: QueryClient,
  viewer: User,
  error: HttpError,
  projectNumber?: string,
  failedKey?: QueryKey
) {
  const key = editableKey(viewer);
  const project = normalize(projectNumber);
  if (project) {
    // A late refresh must not restore the denied project. Keep the original
    // expiry for other projects and leave an interrupted refresh stale.
    const editable = client.getQueryCache().find<string[]>({ queryKey: key });
    if (editable) {
      const { data, fetchStatus, isInvalidated } = editable.state;
      void editable.cancel({ revert: true });
      editable.setState({
        data: data?.filter((number) => normalize(number) !== project),
        isInvalidated: isInvalidated || fetchStatus !== 'idle',
      });
    }
  } else {
    withdrawQueries(client, { exact: true, queryKey: key }, error, failedKey);
  }
  withdrawQueries(
    client,
    {
      predicate: ({ queryKey: [, , number, , scope] }) =>
        scope === key[2] &&
        (!project ||
          (typeof number === 'string' && normalize(number) === project)),
      queryKey: ['project-nicknames', 'edit-info'],
    },
    error,
    failedKey
  );
}

export const nicknameEditInfoQueryOptions = (
  viewer: User,
  projectNumber: string,
  taskNumber?: string
) => {
  const task = taskNumber
    ? `?taskNumber=${encodeURIComponent(taskNumber)}`
    : '';
  return {
    queryFn: viewerQueryFn<NicknameEditInfo>(
      `/api/project/nicknames/${encodeURIComponent(projectNumber)}/edit-info${task}`,
      viewer.viewerScope,
      {
        cancelOnUnmount: true,
        onDenied: ({ client, queryKey }, error) =>
          withdrawNicknameAccess(
            client,
            viewer,
            error,
            projectNumber,
            queryKey
          ),
      }
    ),
    queryKey: [
      'project-nicknames',
      'edit-info',
      projectNumber,
      taskNumber ?? '',
      financialViewerKey(viewer),
    ],
    retry: retryViewerRead,
  };
};

/** Project numbers the signed-in user may nickname (their PI and PM projects). */
export const editableNicknameProjectsQueryOptions = (
  enabled: boolean,
  viewer: User
) => ({
  enabled,
  queryFn: viewerQueryFn<string[]>(
    '/api/project/nicknames/editable',
    viewer.viewerScope,
    {
      onDenied: ({ client, queryKey }, error) =>
        withdrawNicknameAccess(client, viewer, error, undefined, queryKey),
    }
  ),
  queryKey: editableKey(viewer),
  retry: retryViewerRead,
  staleTime: 5 * 60_000,
});

/**
 * Keep the editor and its draft during a temporary membership lookup failure.
 * An explicit denial clears cached permission. The server checks every save.
 */
export function useCanEditNickname(projectNumber: string) {
  const enabled = useFeatureFlagsQuery().data?.nicknamesEnabled ?? false;
  const editable = useQuery(
    editableNicknameProjectsQueryOptions(enabled, useUser())
  );
  return (
    enabled &&
    (editable.data ?? []).some((n) => normalize(n) === normalize(projectNumber))
  );
}

// Queries whose rows carry server-attached nicknames.
const nicknamedQueryKeys = [
  ['projects'],
  ['projects-by-number'],
  ['project-costs'],
  ['projections', 'sources'],
  ['project-nicknames', 'edit-info'],
];

/** Refetches every query that shows nicknames, after one changes. */
export const invalidateNicknamedQueries = (queryClient: QueryClient) =>
  Promise.all(
    nicknamedQueryKeys.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey })
    )
  );

/**
 * Names to show for a project/task source. officialText holds the official names a
 * nickname replaced, so search can still match them.
 */
export function nicknamedSource(source: {
  projectName: string | null;
  projectNickname?: string | null;
  taskName: string | null;
  taskNickname?: string | null;
}) {
  const { projectNickname, taskNickname } = source;
  return {
    officialText: [
      projectNickname && source.projectName,
      taskNickname && source.taskName,
    ]
      .filter(Boolean)
      .join(' '),
    projectName: projectNickname || source.projectName,
    taskName: taskNickname || source.taskName,
  };
}

/** A non-empty nickname sets it; an empty one reverts to the official name. */
export const upsertProjectNickname = async (
  client: QueryClient,
  viewer: User,
  input: {
    nickname: string;
    projectNumber: string;
    taskNumber?: string;
  }
) => {
  try {
    return await fetchViewerJson<ProjectNicknameDto | undefined>(
      client,
      '/api/project/nicknames',
      viewer.viewerScope,
      { body: JSON.stringify(input), method: 'PUT', rejectOn401: true }
    );
  } catch (error) {
    if (isAccessDenied(error)) {
      withdrawNicknameAccess(client, viewer, error, input.projectNumber);
    }
    throw error;
  }
};
