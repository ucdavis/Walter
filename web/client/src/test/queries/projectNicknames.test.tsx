import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  invalidateNicknamedQueries,
  nicknamedSource,
  useCanEditNickname,
} from '@/queries/projectNicknames.ts';
import { server } from '@/test/mswUtils.ts';

vi.mock('@/shared/auth/UserContext.tsx', () => ({
  useUser: () => ({ id: 'user-1', roles: [], viewerScope: 'first' }),
}));

afterEach(cleanup);

const features = (nicknamesEnabled: boolean) => ({
  burndownEnabled: true,
  expenditureProgressEnabled: true,
  nicknamesEnabled,
  projectCostsEnabled: true,
  projectionsEnabled: true,
});

function Probe({ projectNumber }: { projectNumber: string }) {
  return (
    <span data-testid="can-edit">
      {String(useCanEditNickname(projectNumber))}
    </span>
  );
}

const renderProbe = (projectNumber: string) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Probe projectNumber={projectNumber} />
    </QueryClientProvider>
  );

describe('nicknamedSource', () => {
  const source = {
    projectName: 'Official Project',
    taskName: 'Official Task',
  };

  it('swaps in nicknames and keeps official names searchable', () => {
    expect(
      nicknamedSource({
        ...source,
        projectNickname: 'Smith startup',
        taskNickname: 'Boots',
      })
    ).toEqual({
      officialText: 'Official Project Official Task',
      projectName: 'Smith startup',
      taskName: 'Boots',
    });
  });

  it('returns official names when there are no nicknames', () => {
    expect(nicknamedSource(source)).toEqual({
      officialText: '',
      projectName: 'Official Project',
      taskName: 'Official Task',
    });
  });
});

describe('useCanEditNickname', () => {
  it('is true only for editable projects, ignoring case and padding', async () => {
    server.use(
      http.get('/api/system/features', () => HttpResponse.json(features(true))),
      http.get('/api/project/nicknames/editable', () =>
        HttpResponse.json([' sp001 '])
      )
    );
    renderProbe('SP001');
    await waitFor(() =>
      expect(screen.getByTestId('can-edit')).toHaveTextContent('true')
    );
    cleanup();
    renderProbe('SP002');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId('can-edit')).toHaveTextContent('false');
  });

  it('does not call the API when the flag is off', async () => {
    let calls = 0;
    let featuresLoaded = false;
    server.use(
      http.get('/api/system/features', () => {
        featuresLoaded = true;
        return HttpResponse.json(features(false));
      }),
      http.get('/api/project/nicknames/editable', () => {
        calls += 1;
        return HttpResponse.json(['SP001']);
      })
    );
    renderProbe('SP001');
    await waitFor(() => expect(featuresLoaded).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toBe(0);
    expect(screen.getByTestId('can-edit')).toHaveTextContent('false');
  });
});

describe('invalidateNicknamedQueries', () => {
  it('invalidates queries that carry names and leaves others alone', async () => {
    const client = new QueryClient();
    const keys = [
      ['projects', 'by-iam', 'IAM1'],
      ['projects-by-number', 'SP001'],
      ['project-costs', 'SP001'],
      ['projections', 'sources', 'IAM1'],
      ['projections', 'by-iam', 'IAM1'],
      ['users', 'me'],
    ];
    for (const key of keys) {
      client.setQueryData(key, []);
    }

    await invalidateNicknamedQueries(client);

    const invalidated = keys.map(
      (queryKey) => client.getQueryState(queryKey)?.isInvalidated
    );
    expect(invalidated).toEqual([true, true, true, true, false, false]);
  });
});
