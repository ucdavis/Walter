import { personnelQueryOptions } from '@/queries/personnel.ts';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { projectCostsQueryOptions } from '@/queries/projectCosts.ts';
import { projectProjectionQueryOptions } from '@/queries/projectProjection.ts';
import { projectionViewer } from '@/test/fixtures/projections.ts';
import { server } from '@/test/mswUtils.ts';

const deny = () => new HttpResponse(null, { status: 403 });

it.each(['costs', 'burndown'])(
  'withdraws a pending sibling without refetching after a %s denial',
  async (report) => {
    const client = new QueryClient();
    const costs = projectCostsQueryOptions('P1', projectionViewer);
    const chart = projectProjectionQueryOptions('P1', projectionViewer);
    const pending = report === 'costs' ? chart : costs;
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let reads = 0;
    const delayed = async () => {
      reads++;
      started.resolve();
      await release.promise;
      return HttpResponse.json(
        report === 'costs' ? { categories: [], periods: [] } : []
      );
    };
    server.use(
      http.get('/api/project/costs/P1', report === 'costs' ? deny : delayed),
      http.get(
        '/api/project/projection/P1',
        report === 'costs' ? delayed : deny
      )
    );
    const observer = new QueryObserver<unknown>(client, pending);
    const unsubscribe = observer.subscribe(vi.fn());
    try {
      await started.promise;
      const result = observer.refetch({ cancelRefetch: false });
      await expect(
        report === 'costs' ? client.fetchQuery(costs) : client.fetchQuery(chart)
      ).rejects.toMatchObject({ status: 403 });
      release.resolve();
      await result;
      expect(observer.getCurrentResult()).toMatchObject({
        data: undefined,
        error: { status: 403 },
        fetchStatus: 'idle',
      });
      expect(client.getQueryData(pending.queryKey)).toBeUndefined();
      expect(reads).toBe(1);
      await observer.refetch();
      expect(observer.getCurrentResult().isSuccess).toBe(true);
      expect(reads).toBe(2);
    } finally {
      release.resolve();
      unsubscribe();
      client.clear();
    }
  }
);

it.each(['costs', 'burndown'])(
  'clears only the denied project and viewer across reports after a %s denial',
  async (report) => {
    const client = new QueryClient();
    const viewer = projectionViewer;
    const other = { ...viewer, viewerScope: 'different' };
    const costs = projectCostsQueryOptions('P1', viewer);
    const three = projectProjectionQueryOptions('P1', viewer);
    const six = projectProjectionQueryOptions('P1', viewer, true, 6);
    const twelve = projectProjectionQueryOptions('P1', viewer, true, 12);
    const otherViewer = projectCostsQueryOptions('P1', other);
    const otherProject = projectProjectionQueryOptions('P2', viewer);
    let blocked = false;
    const records = { categories: [], periods: [] };
    server.use(
      http.get('/api/project/costs/:projectNumber', () =>
        blocked
          ? new HttpResponse(null, { status: 403 })
          : HttpResponse.json([])
      ),
      http.get('/api/project/projection/:projectNumber', () =>
        blocked
          ? new HttpResponse(null, { status: 403 })
          : HttpResponse.json(records)
      )
    );
    try {
      await Promise.all([
        client.fetchQuery(three),
        client.fetchQuery(twelve),
        client.fetchQuery(otherViewer),
        client.fetchQuery(otherProject),
      ]);
      if (report === 'burndown') {
        await client.fetchQuery(costs);
      }
      blocked = true;
      await expect(
        report === 'costs' ? client.fetchQuery(costs) : client.fetchQuery(six)
      ).rejects.toMatchObject({ status: 403 });
      expect(client.getQueryData(three.queryKey)).toBeUndefined();
      expect(client.getQueryData(twelve.queryKey)).toBeUndefined();
      expect(client.getQueryData(costs.queryKey)).toBeUndefined();
      expect(client.getQueryData(otherViewer.queryKey)).toEqual([]);
      expect(client.getQueryData(otherProject.queryKey)).toEqual(records);
      await expect(client.fetchQuery(three)).rejects.toMatchObject({
        status: 403,
      });
    } finally {
      client.clear();
    }
  }
);

it('reuses a pending burndown after navigating away and back without a denial', async () => {
  const client = new QueryClient();
  const options = projectProjectionQueryOptions('P1', projectionViewer);
  const observer = new QueryObserver(client, options);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const read = vi.fn(async () => {
    started.resolve();
    await release.promise;
    return HttpResponse.json({ categories: [], periods: [] });
  });
  server.use(http.get('/api/project/projection/P1', read));
  const unsubscribe = observer.subscribe(vi.fn());
  try {
    await started.promise;
    unsubscribe();
    const second = client.fetchQuery(options);
    release.resolve();
    await second;
    expect(read).toHaveBeenCalledOnce();
  } finally {
    release.resolve();
    client.clear();
  }
});

it.each(['cached', 'pending'])(
  'withdraws %s payroll reports overlapping a denied project for the same viewer and PI',
  async (state) => {
    const client = new QueryClient();
    const options = (
      codes: string[],
      iamId = 'PI',
      viewer = projectionViewer
    ) => personnelQueryOptions(iamId, codes, viewer);
    const portfolio = options(['p1', 'P2']);
    const unrelated = [
      options(['P2']),
      options(['P1'], 'Other'),
      options(['P1'], 'PI', { ...projectionViewer, viewerScope: 'other' }),
    ];
    const release = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const staff = [{ name: 'Restricted employee' }];
    server.use(
      http.get('/api/project/personnel', async ({ request }) => {
        const params = new URL(request.url).searchParams;
        if (params.get('projectCodes') === 'p1,P2') {
          started.resolve();
          await release.promise;
          return HttpResponse.json(staff);
        }
        return deny();
      })
    );
    const observer = new QueryObserver(client, portfolio);
    const unsubscribe = observer.subscribe(vi.fn());
    try {
      unrelated.forEach(({ queryKey }) => client.setQueryData(queryKey, staff));
      await started.promise;
      const result = observer.refetch({ cancelRefetch: false });
      if (state === 'cached') {
        release.resolve();
        await result;
        expect(observer.getCurrentResult().data).toEqual(staff);
      }
      await expect(client.fetchQuery(options(['P1']))).rejects.toMatchObject({
        status: 403,
      });
      release.resolve();
      await result;
      expect(observer.getCurrentResult()).toMatchObject({
        data: undefined,
        error: { status: 403 },
      });
      for (const item of unrelated) {
        expect(client.getQueryData(item.queryKey)).toEqual(staff);
      }
    } finally {
      release.resolve();
      unsubscribe();
      client.clear();
    }
  }
);
