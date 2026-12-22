import type { QueryClient } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import {
  accessDenial,
  fetchViewerJson,
  financialViewerKey,
  retryViewerRead,
  type User,
  viewerQueryFn,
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
      { cancelOnUnmount: true, rejectOn401: true }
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
    { rejectOn401: true }
  ),
  queryKey: [
    'project-nicknames',
    'editable',
    financialViewerKey(viewer),
  ] as const,
  retry: retryViewerRead,
  staleTime: 5 * 60_000,
});

const normalize = (value: string | null | undefined) =>
  (value ?? '').trim().toUpperCase();

/** True only when the feature is on and the signed-in user is a PI or PM on the project. */
export function useCanEditNickname(projectNumber: string) {
  const enabled = useFeatureFlagsQuery().data?.nicknamesEnabled ?? false;
  const editable = useQuery(
    editableNicknameProjectsQueryOptions(enabled, useUser())
  );
  return (
    enabled &&
    editable.isSuccess &&
    !accessDenial(editable) &&
    editable.data.some((n) => normalize(n) === normalize(projectNumber))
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
export const upsertProjectNickname = (
  client: QueryClient,
  viewerScope: string,
  input: {
    nickname: string;
    projectNumber: string;
    taskNumber?: string;
  }
) =>
  fetchViewerJson<ProjectNicknameDto | undefined>(
    client,
    '/api/project/nicknames',
    viewerScope,
    {
      body: JSON.stringify(input),
      method: 'PUT',
    }
  );
