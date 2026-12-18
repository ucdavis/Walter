import type { AssistantClient } from '@ucdavis/caes-ai-assistant-react';
import { expect, it, vi } from 'vitest';
import {
  itemSupplierFirstPage,
  purchaseSearchPage,
} from '@/components/supply-chain/purchaseSearchPage.ts';
import { scopedAssistantClient } from '@/components/supply-chain/scopedAssistantClient.ts';
import {
  assortmentSupplier,
  supplierAfterProduct,
} from '@/components/supply-chain/productPhrase.ts';

it('rejects late results after a newer search or a change away from and back to the same category', () => {
  const showFilter = vi.fn();
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    showFilter
  );
  const supplier = {
    pickerId: 'picker',
    supplier: { supplier: 'Amazon', supplierNumber: '007' },
  };
  const uncategorized = {
    ...supplier,
    category: {
      amount: 1,
      categoryCode: null,
      categoryName: null,
      lineCount: 1,
    },
  };
  const messages: unknown[] = [];
  const send = () => {
    messages.push({ id: String(messages.length), parts: [], role: 'user' });
    client.connection.connect(messages);
  };
  const start = (query: string, mode = 'new') => {
    const search = client.startItemSearch({ mode, query });
    if ('status' in search) {
      throw new Error(search.status);
    }
    return search;
  };
  client.select(supplier);
  send();
  const bags = start('Ziploc bags');
  const tape = start('tape');
  expect(tape.complete()).toBe(true);
  expect(bags.complete()).toBe(false);
  expect(showFilter).toHaveBeenLastCalledWith('tape');

  send();
  const latest = start('packing', 'refine');
  expect(latest.query).toBe('tape packing');
  const overview = client.startSupplierOverview();
  if ('status' in overview) {
    throw new Error(overview.status);
  }
  client.select(uncategorized);
  client.select(supplier);
  expect(latest.complete()).toBe(false);
  expect(overview.complete()).toBe(false);
  expect(client.startItemSearch({ mode: 'repeat' })).toHaveProperty('status');
  expect(showFilter).toHaveBeenLastCalledWith(undefined);
  send();
  expect(client.startItemSearch({ mode: 'repeat' })).toMatchObject({
    status: expect.stringContaining('No active item filter'),
  });
  const pending = start('wipes');
  client.resetChat();
  expect(pending.complete()).toBe(false);
});

it('broadens the exact item and category, keeps the last success during failures and rejects superseded completions', () => {
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn()
  );
  const messages: unknown[] = [];
  const send = () => {
    messages.push({ id: String(messages.length), parts: [], role: 'user' });
    client.connection.connect(messages);
  };
  const category = { categoryCode: null, categoryName: null };
  const summary = {
    amount: -17.25,
    category,
    leaderDifference: null,
    leaders: [],
    lineCount: 3,
    query: 'Ziploc bags',
    supplierCount: 1,
  };
  client.select({
    category,
    pickerId: 'pick',
    supplier: { supplier: 'Amazon', supplierNumber: '007' },
  });
  const search = client.startItemSearch({ query: 'Ziploc bags' });
  if ('status' in search) {
    throw new Error(search.status);
  }
  search.complete();
  send();
  expect(
    client.comparisonScope({ mode: 'broaden', query: 'Ziploc bags' })
  ).toEqual({
    category,
    query: 'Ziploc bags',
  });
  expect(client.comparisonScope({ mode: 'new', query: 'gravel' })).toEqual({
    category: undefined,
    query: 'gravel',
  });
  expect(
    client.comparisonScope({ mode: 'broaden', query: 'gravel' })
  ).toHaveProperty('status');
  const changed = client.startItemSearch({ query: 'gravel' });
  if ('status' in changed) {
    throw new Error(changed.status);
  }
  expect(changed.complete()).toBe(true);
  expect(client.comparisonScope({ mode: 'broaden', query: 'gravel' })).toEqual({
    category,
    query: 'gravel',
  });
  const before = client.startItemSearch({ mode: 'new', query: 'tape' });
  const done = client.beginComparison();
  expect(
    client.comparisonScope({ mode: 'new', query: 'stale' })
  ).toHaveProperty('status');
  expect(
    client.startItemSearch({ mode: 'new', query: 'stale' })
  ).toHaveProperty('status');
  expect(done(summary)).toBe(true);
  if ('status' in before) {
    throw new Error(before.status);
  }
  expect(before.complete()).toBe(false);
  send();
  expect(client.comparisonScope({ mode: 'refine', query: 'freezer' })).toEqual({
    baseQuery: 'Ziploc bags',
    category,
    query: 'Ziploc bags freezer',
  });
  const abandoned = client.beginComparison();
  // A failed request has no completion; the next turn still uses the last successful scope.
  send();
  expect(client.comparisonScope({ mode: 'repeat', query: '' })).toEqual({
    category,
    query: 'Ziploc bags',
  });
  expect(abandoned({ ...summary, query: 'stale' })).toBe(false);
  expect(client.toolSelection()).toHaveProperty('status');
  client.resetChat();
  send();
  expect(client.comparisonScope({ mode: 'broaden', query: '' })).toHaveProperty(
    'status'
  );
});

it('keeps refined and fresh searches in separate caches', () => {
  const query = 'optical prism fused';
  for (const key of [
    (base?: string) => itemSupplierFirstPage(query, undefined, base).queryKey,
    (base?: string) =>
      purchaseSearchPage('44', undefined, query, 1, base).queryKey,
  ]) {
    expect(key()).not.toEqual(key('optical prism'));
  }
});

it('restores the reviewed rows and original scope for the next question when leaving a keyword comparison', () => {
  const connect = vi.fn();
  const select = vi.fn();
  const client = scopedAssistantClient(
    { connection: { connect } } as unknown as AssistantClient,
    vi.fn(),
    vi.fn(),
    select
  );
  const supplier = { supplier: 'Farm Supply', supplierNumber: '123' };
  const category = { categoryCode: 'FEED', categoryName: 'Animal feed' };
  const review = {
    candidateLineCount: 61,
    category,
    matchedCount: 5,
    query: 'feed',
    reviewedCount: 40,
    reviewId: 'first-review',
    supplier,
  };
  const pendingComparison = client.beginComparison();
  client.restoreReview(review, 'feed-card');
  expect(select).toHaveBeenLastCalledWith({
    category,
    pickerId: 'feed-card',
    supplier,
  });
  expect(
    pendingComparison({
      amount: 123,
      category: null,
      leaderDifference: null,
      leaders: [],
      lineCount: 12,
      query: 'feed',
      supplierCount: 2,
    })
  ).toBe(false);
  client.connection.connect([
    {
      id: 'next',
      parts: [{ content: 'Only dry feed', type: 'text' }],
      role: 'user',
    },
  ]);
  const note = connect.mock.calls[0][0][0].parts.at(-1).content as string;
  const scope = JSON.parse(note.slice(note.indexOf('{')));
  expect(scope.reviewedProduct).toEqual(review);
  expect(scope.viewedComparison).toBeUndefined();
  expect(client.startProductReview()).toMatchObject({
    category,
    previous: review,
  });
});

it('distinguishes a named source from open supplier discovery', () => {
  expect(
    supplierAfterProduct('Who do we buy gravel from?', 'gravel')
  ).toBeUndefined();
  expect(
    supplierAfterProduct('Show me gravel from all suppliers', 'gravel')
  ).toBeUndefined();
  expect(
    supplierAfterProduct('Show me gravel from 2025', 'gravel')
  ).toBeUndefined();
  expect(
    supplierAfterProduct('Show me gravel from The Quarry?', 'gravel')
  ).toBe('The Quarry');
  expect(
    supplierAfterProduct(
      'Show me gravel from The Quarry?',
      'gravel from The Quarry'
    )
  ).toBe('The Quarry');
});

it.each(['this supplier', 'them', 'here', 'whoever', 'all suppliers'])(
  'does not resolve %s as a named supplier',
  (source) => {
    expect(
      supplierAfterProduct('gloves from ' + source, 'gloves')
    ).toBeUndefined();
  }
);
it('keeps a supplier name and removes trailing politeness', () => {
  expect(
    supplierAfterProduct('gloves from The Home Depot please?', 'gloves')
  ).toBe('The Home Depot');
});

it('keeps the supplier separate from a trailing filter on the purchase search', () => {
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn()
  );
  client.connection.connect([
    {
      id: '1',
      parts: [
        {
          content: 'Show gloves from Fixture Supply last quarter',
          type: 'text',
        },
      ],
      role: 'user',
    },
  ]);
  expect(
    client.startItemSearch({ query: 'gloves', supplier: 'Fixture Supply' })
  ).toMatchObject({ supplierName: 'Fixture Supply' });
});

it('recognizes named assortment questions while leaving product filters and rankings to their own tools', () => {
  expect(
    assortmentSupplier('What else did we purchase from Rock and Sand, Inc.?')
  ).toBe('Rock and Sand, Inc');
  for (const question of [
    'What do we buy from Amazon most often?',
    'What do we buy from Grainger, and how often?',
    'What do we buy from them?',
    'What safety equipment do we buy from Grainger?',
    'What do we buy from Grainger that contains nitrile?',
    'What are the most common categories at Grainger?',
  ]) {
    expect(assortmentSupplier(question)).toBeUndefined();
  }
});

it('refers back to reviewed or clicked sets after a topic switch and clears references on a new chat', () => {
  const connect = vi.fn();
  const client = scopedAssistantClient(
    { connection: { connect } } as unknown as AssistantClient,
    vi.fn()
  );
  const turns: {
    id: string;
    parts: { content: string; type: 'text' }[];
    role: 'user';
  }[] = [];
  function send(content: string) {
    turns.push({
      id: String(turns.length),
      parts: [{ content, type: 'text' }],
      role: 'user',
    });
    client.connection.connect(turns);
    const note = connect.mock.lastCall![0].at(-1).parts.at(-1).content;
    return JSON.parse(note.slice(note.indexOf('{')));
  }
  const supplier = { supplier: 'A company', supplierNumber: '01' };
  send('Search its purchases');
  const search = client.startItemSearch({
    query: 'lenses',
    supplier: 'A company',
  });
  if ('status' in search) {
    throw new Error(search.status);
  }
  search.complete(
    { pickerId: 'first', supplier },
    { amount: 80, lineCount: 12 }
  );
  const first = client.resultScope('current')!;
  const review = {
    candidateLineCount: 12,
    excludedSupplier: supplier,
    matchedCount: 1,
    query: 'pet food',
    reviewedCount: 8,
    reviewId: 'review',
  };
  client.restoreReview(review, 'review', [
    {
      amount: 7,
      categoryCode: null,
      categoryName: null,
      itemEvidence: 'pet food',
      sourceRowId: 8834,
      supplier: 'B',
      supplierNumber: '02',
    },
  ]);
  const note = send('Go back two answers and give me an average');
  const reviewed = client.resultScope('current')!;
  expect(reviewed.filters.sourceRowIds).toEqual([8834]);
  expect(reviewed.label).toContain('All suppliers except A company');
  expect(JSON.stringify(note.purchaseResults)).not.toContain('8834');
  expect(note.purchaseResults.recent).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: first.id, label: 'lenses · A company' }),
      expect.objectContaining({ id: reviewed.id, savedLineCount: 1 }),
    ])
  );
  const calc = client.startCalculation(first.id);
  if ('status' in calc) {
    throw new Error(calc.status);
  }
  client.focusCategory(first.id, {
    amount: 20,
    categoryCode: 'ELEC',
    categoryName: 'Electrical',
    lineCount: 3,
  });
  expect(calc.isCurrent()).toBe(false);
  expect(
    calc.complete(first.filters, 'late response', { amount: 80, lineCount: 12 })
  ).toBeUndefined();
  expect(client.startCalculation(first.id)).toHaveProperty('status');
  const click = send('What share does this represent?');
  expect(
    client.resultScope(click.purchaseResults.currentResultId)
  ).toMatchObject({
    amount: 20,
    filters: { categoryCode: 'ELEC', query: 'lenses', supplierNumber: '01' },
    lineCount: 3,
    parentId: first.id,
  });
  expect(client.resultScope(first.id)?.amount).toBe(80);
  expect(client.resultScope('supplier-01')?.filters).toEqual({
    supplierNumber: '01',
  });
  client.resetChat();
  expect(client.startCalculation(first.id)).toHaveProperty('status');
  expect(client.resultScope(reviewed.id)).toBeUndefined();
  expect(client.resultScope('supplier-01')).toBeUndefined();
});
