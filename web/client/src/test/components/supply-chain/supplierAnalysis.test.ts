import type { AssistantClient } from '@ucdavis/caes-ai-assistant-react';
import { expect, it, vi } from 'vitest';
import { supplierAnalysisTool } from '@/components/supply-chain/SupplierAnalysis.tsx';
import { scopedAssistantClient } from '@/components/supply-chain/scopedAssistantClient.ts';
import { fetchJson } from '@/lib/api.ts';

vi.mock('@/lib/api.ts');

it('keeps the resolved supplier for the next question and ignores a stale resolution', () => {
  const select = vi.fn();
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn(),
    vi.fn(),
    select
  );
  const turns: unknown[] = [];
  const send = () => {
    turns.push({ id: String(turns.length), parts: [], role: 'user' });
    client.connection.connect(turns);
  };
  const start = () => {
    const scope = client.startSupplierAnalysis();
    if ('status' in scope) {
      throw Error(scope.status);
    }
    return scope;
  };
  const supplier = { supplier: 'Example', supplierNumber: '42' };
  send();
  const old = start();
  send();
  expect(old.complete(supplier)).toBe(false);
  expect(start().complete(supplier)).toBe(true);
  send();
  expect(client.startItemSearch({ query: 'hose' })).toMatchObject({
    selection: { supplier },
  });
  const pending = start();
  client.select(undefined);
  expect(pending.isCurrent()).toBe(false);
  expect(pending.complete(supplier)).toBe(false);
});

it('returns ambiguous and empty supplier results in the picker envelope', async () => {
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn()
  );
  const tool = supplierAnalysisTool(client);
  const choices = [
    { supplier: 'Example California', supplierNumber: '9' },
    { supplier: 'Example Nevada', supplierNumber: '7' },
  ];
  for (const matches of [choices, []]) {
    vi.mocked(fetchJson).mockResolvedValueOnce({
      choices: matches,
      status: 'Confirm supplier',
    });
    expect(
      await tool.execute({
        includeExamples: false,
        limit: 5,
        orderBy: 'lineCount',
        recordedCommodities: false,
        supplier: 'Example',
      })
    ).toEqual({
      data: matches,
      display: {
        kind: 'supplier-matches',
        props: {},
        suppressAssistantText: true,
        visibility: 'inline',
      },
    });
  }
});

it('forces examples and hides generated prose for a commodity mapping', async () => {
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn()
  );
  vi.mocked(fetchJson).mockResolvedValueOnce({
    categories: [],
    examples: [],
    supplier: 'Example',
    supplierNumber: '42',
  });
  const result = await supplierAnalysisTool(client).execute({
    includeExamples: false,
    limit: 5,
    orderBy: 'lineCount',
    recordedCommodities: true,
    supplier: '42',
  });
  expect(fetchJson).toHaveBeenLastCalledWith(
    expect.stringContaining('includeExamples=true')
  );
  expect(result).toMatchObject({
    display: { kind: 'supplier-commodities', suppressAssistantText: true },
  });
});

it('answers a new named assortment question independently of the previous supplier and product', async () => {
  const select = vi.fn();
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn(),
    vi.fn(),
    select
  );
  const messages: unknown[] = [];
  const ask = (question: string) => {
    messages.push({
      id: String(messages.length),
      parts: [{ content: question, type: 'text' }],
      role: 'user',
    });
    client.connection.connect(messages);
  };
  const analyze = (supplier: string) =>
    supplierAnalysisTool(client).execute({
      includeExamples: false,
      limit: 5,
      orderBy: 'lineCount',
      recordedCommodities: false,
      supplier,
    });
  const quarry = { supplier: 'Example Quarry', supplierNumber: '7' };
  const choices = [
    { supplier: 'Amazon Business', supplierNumber: '11' },
    { supplier: 'Amazon Web Services', supplierNumber: '12' },
  ];
  client.select({ pickerId: 'picker', supplier: quarry });
  ask('Show gravel');
  const item = client.startItemSearch({ query: 'gravel' });
  if ('status' in item) {
    throw Error(item.status);
  }
  item.complete();

  ask('what else do we buy from example quarry');
  vi.mocked(fetchJson).mockResolvedValueOnce({
    ...quarry,
    examples: [{ fragment: 'washed pea gravel' }],
  });
  expect(await analyze('')).toMatchObject({
    data: quarry,
    display: { kind: 'supplier-analysis', suppressAssistantText: false },
  });
  const firstRequest = new URL(
    vi.mocked(fetchJson).mock.lastCall![0],
    'https://walter.test'
  );
  expect(firstRequest.searchParams.get('supplier')).toBe('example quarry');
  expect(firstRequest.searchParams.get('includeExamples')).toBe('true');

  ask('what do we buy from amazon?');
  for (const wrongTool of [
    client.startProductReview(),
    client.startItemSearch({ mode: 'repeat', query: '' }),
    client.comparisonScope({ mode: 'new', query: 'Amazon' }),
    client.startSupplierOverview(),
  ]) {
    expect(wrongTool).toMatchObject({
      status: expect.stringContaining('analyze_supplier'),
    });
  }
  vi.mocked(fetchJson).mockResolvedValueOnce({
    choices,
    status: 'Confirm supplier',
  });
  expect(await analyze('Example Quarry')).toMatchObject({
    data: choices,
    display: { kind: 'supplier-matches', suppressAssistantText: true },
  });
  const secondRequest = new URL(
    vi.mocked(fetchJson).mock.lastCall![0],
    'https://walter.test'
  );
  expect(secondRequest.searchParams.get('supplier')).toBe('amazon');
  expect(select).toHaveBeenLastCalledWith(undefined);
  ask('How much do we spend there?');
  expect(client.toolSelection()).toHaveProperty('status');
  client.select({ pickerId: 'amazon-picker', supplier: choices[0] });
  ask('Show all purchases here');
  expect(client.toolSelection()).toHaveProperty('supplier', choices[0]);
});
