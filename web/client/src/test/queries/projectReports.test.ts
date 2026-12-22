import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { projectCostsQueryOptions } from '@/queries/projectCosts.ts';
import { projectProjectionQueryOptions } from '@/queries/projectProjection.ts';
import { projectionViewer } from '@/test/fixtures/projections.ts';
import { server } from '@/test/mswUtils.ts';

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
    const deny = () => new HttpResponse(null, { status: 403 });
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
