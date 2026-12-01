import { type ReactNode, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useFeatureFlagsQuery } from '@/queries/featureFlags.ts';
import {
  buildNicknameLookup,
  editableNicknameProjectsQueryOptions,
  NicknamesContext,
  projectNicknamesQueryOptions,
} from '@/queries/projectNicknames.ts';

/** Loads the nicknames and the user's editable projects once, only when the feature is on. */
export function NicknamesProvider({ children }: { children: ReactNode }) {
  const enabled = useFeatureFlagsQuery().data?.nicknamesEnabled ?? false;
  const { data } = useQuery(projectNicknamesQueryOptions(enabled));
  const { data: editable } = useQuery(
    editableNicknameProjectsQueryOptions(enabled)
  );
  const lookup = useMemo(
    () => buildNicknameLookup(data ?? [], enabled, editable ?? []),
    [data, editable, enabled]
  );

  return (
    <NicknamesContext.Provider value={lookup}>
      {children}
    </NicknamesContext.Provider>
  );
}
