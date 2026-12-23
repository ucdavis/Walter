import { matchedCategoriesTool } from '@/components/supply-chain/matchedCategoryTool.ts';
import type { AssistantClient } from '@ucdavis/caes-ai-assistant-react';
import { toolOutputEnvelopeSchema } from '@ucdavis/caes-ai-protocol';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { InlineMatchedCategories } from '@/components/supply-chain/MatchedCategories.tsx';
import { SelectionContext } from '@/components/supply-chain/selection.ts';
import { scopedAssistantClient } from '@/components/supply-chain/scopedAssistantClient.ts';
import {
  findItemSuppliers,
  readMatchedCategories,
  searchPurchaseLines,
} from '@/queries/supplyChain.ts';

vi.mock('@/queries/supplyChain.ts');
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
const supplier = { supplier: 'Amazon', supplierNumber: '007' };
const category = { categoryCode: null, categoryName: null };
function expectWireResult(result: unknown) {
  expect(toolOutputEnvelopeSchema.safeParse(result).success).toBe(true);
  const wire = JSON.stringify(result);
  expect(result).toStrictEqual(JSON.parse(wire));
}

function chat() {
  const connect = vi.fn();
  const client = scopedAssistantClient(
    { connection: { connect } } as unknown as AssistantClient,
    vi.fn()
  );
  const turns: unknown[] = [];
  const send = (content: string) => {
    turns.push({
      id: String(turns.length),
      parts: [{ content, type: 'text' }],
      role: 'user',
    });
    client.connection.connect(turns);
  };
  return { client, connect, send };
}

it('classifies the committed Amazon search before and after refinement, including its source drill', async () => {
  const { client, send } = chat();
  const tool = matchedCategoriesTool(client, new Map());
  const bucket = { ...category, amount: -3, lineCount: 1 };
  vi.mocked(readMatchedCategories).mockResolvedValue({
    amount: -3,
    categories: [bucket],
    lineCount: 1,
  });
  send('show me batteries from amazon');
  const search = client.startItemSearch({
    mode: 'new',
    query: 'batteries',
    supplier: 'amazon',
  });
  if ('status' in search) {
    throw Error(search.status);
  }
  expect(search.complete({ category, pickerId: 'chat', supplier })).toBe(true);
  send('what categories do those fall in to?');
  const first = await tool.execute({});
  expectWireResult(first);
  expect(readMatchedCategories).toHaveBeenCalledWith('batteries', {
    baseQuery: undefined,
    category,
    supplierNumber: '007',
  });
  send('only AAA');
  const refine = client.startItemSearch({ mode: 'refine', query: 'AAA' });
  if ('status' in refine) {
    throw Error(refine.status);
  }
  expect(refine.complete()).toBe(true);
  send('what categories?');
  const output = (await tool.execute({})) as { data: unknown };
  expectWireResult(output);
  expect(readMatchedCategories).toHaveBeenLastCalledWith('batteries AAA', {
    baseQuery: 'batteries',
    category,
    supplierNumber: '007',
  });
  vi.mocked(searchPurchaseLines).mockResolvedValue({
    amount: -3,
    lineCount: 1,
    lines: [
      {
        ...category,
        amount: -3,
        itemDescription: 'AAA battery credit',
        poDescription: null,
        sourceRowId: 8,
      },
    ],
    page: 1,
    pageSize: 10,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <InlineMatchedCategories data={output.data} props={{}} />
    </QueryClientProvider>
  );
  expect(screen.getByText('Categories for “batteries AAA”')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Uncategorized' }));
  expect(await screen.findByText('AAA battery credit')).toBeTruthy();
  expect(searchPurchaseLines).toHaveBeenCalledWith(
    '007',
    { categoryCode: null },
    'batteries AAA',
    1,
    expect.any(AbortSignal),
    'batteries'
  );

  send("What are Grainger's top five categories?");
  expect(client.startSupplierAnalysis()).toHaveProperty('complete');
  send('what categories do they buy from Grainger overall?');
  expect(client.startSupplierAnalysis()).toHaveProperty('complete');
  send('find gloves in the medical category');
  expect(
    client.startItemSearch({ mode: 'new', query: 'gloves' })
  ).toHaveProperty('query', 'gloves');
});

it('groups accepted review rows including credits without querying by keyword, and handles unavailable review history', async () => {
  const { client, send } = chat();
  const summary = {
    candidateLineCount: 9,
    excludedSupplier: supplier,
    matchedCount: 2,
    query: 'batteries',
    reviewedCount: 4,
    reviewId: 'r',
  };
  client.restoreReview(summary, 'test');
  send('which categories do these purchases fall into?');
  const missing = await matchedCategoriesTool(client, new Map()).execute({});
  expect(missing).toHaveProperty(
    'status',
    expect.stringContaining('no longer available')
  );
  const line = {
    ...category,
    amount: 1.75,
    itemEvidence: 'battery',
    sourceRowId: 4,
    supplier: 'Acme',
    supplierNumber: '008',
  };
  const review = {
    ...summary,
    lines: [line, { ...line, amount: -0.5, sourceRowId: 6 }],
  };
  const output = await matchedCategoriesTool(
    client,
    new Map([['r', review]])
  ).execute({});
  expectWireResult(output);
  expect(output).toMatchObject({
    data: {
      amount: 1.25,
      categories: [{ ...category, amount: 1.25, lineCount: 2 }],
      excludedSupplier: supplier,
      lineCount: 2,
      query: 'batteries',
      reviewId: 'r',
    },
  });
  expect(readMatchedCategories).not.toHaveBeenCalled();
});

it('discards delayed category results after a supplier selection changes', async () => {
  const { client, send } = chat();
  client.select({ pickerId: 'test', supplier });
  send('batteries');
  const search = client.startItemSearch({ query: 'batteries' });
  if ('status' in search) {
    throw Error(search.status);
  }
  search.complete();
  send('what categories?');
  vi.mocked(readMatchedCategories).mockImplementation(async () => {
    client.select(undefined);
    return { amount: 0, categories: [], lineCount: 0 };
  });
  expect(
    await matchedCategoriesTool(client, new Map()).execute({})
  ).toHaveProperty('status', expect.stringContaining('replaced'));
});

it('drills a category of an all-supplier refinement through the matching supplier and into its source lines', async () => {
  const { client, send } = chat();
  const group = {
    amount: 3,
    categoryCode: 'EL',
    categoryName: 'Electrical',
    lineCount: 2,
  };
  const page = {
    amount: 3,
    categories: [group],
    leaderDifference: null,
    lineCount: 2,
    page: 1,
    pageSize: 10,
    supplierCount: 1,
    suppliers: [{ ...supplier, amount: 3, lineCount: 2 }],
  };
  client.beginComparison()({
    amount: 3,
    baseQuery: 'batteries',
    category: null,
    leaderDifference: null,
    leaders: page.suppliers,
    lineCount: 2,
    query: 'batteries AAA',
    supplierCount: 1,
  });
  send('what categories are those?');
  vi.mocked(readMatchedCategories).mockResolvedValue(page);
  const output = (await matchedCategoriesTool(client, new Map()).execute(
    {}
  )) as { data: unknown };
  expectWireResult(output);
  expect(readMatchedCategories).toHaveBeenCalledWith('batteries AAA', {
    baseQuery: 'batteries',
    category: undefined,
    supplierNumber: undefined,
  });
  vi.mocked(findItemSuppliers).mockResolvedValue(page);
  vi.mocked(searchPurchaseLines).mockResolvedValue({
    amount: 3,
    lineCount: 2,
    lines: [],
    page: 1,
    pageSize: 10,
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SelectionContext.Provider
        value={{
          beginComparison: client.beginComparison,
          restoreReview: client.restoreReview,
          select: client.select,
          selection: undefined,
        }}
      >
        <InlineMatchedCategories data={output.data} props={{}} />
      </SelectionContext.Provider>
    </QueryClientProvider>
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Electrical (EL)' })
  );
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Show matching lines for Amazon',
    })
  );
  expect(screen.queryByRole('combobox', { name: 'Category' })).toBeNull();
  expect(findItemSuppliers).toHaveBeenCalledWith(
    'batteries AAA',
    { categoryCode: 'EL' },
    1,
    expect.any(AbortSignal),
    'batteries'
  );
  expect(searchPurchaseLines).toHaveBeenCalledWith(
    '007',
    { categoryCode: 'EL' },
    'batteries AAA',
    1,
    expect.any(AbortSignal),
    'batteries'
  );
});

it('answers a new product classification across suppliers and carries its recorded code into the next turn', async () => {
  const { client, connect, send } = chat();
  client.select({
    category: { categoryCode: 'S', categoryName: 'Soil' },
    pickerId: 'supplier-card',
    supplier,
  });
  const tool = matchedCategoriesTool(client, new Map());
  send(
    'From our purchase history, what category should I put nitrile gloves in?'
  );
  const counts = {
    amount: 40,
    categories: [
      {
        amount: 10,
        categoryCode: '123',
        categoryName: 'Lab supplies',
        lineCount: 3,
      },
      { amount: 30, categoryCode: '456', categoryName: 'Other', lineCount: 1 },
    ],
    lineCount: 4,
  };
  vi.mocked(readMatchedCategories).mockResolvedValue(counts);
  const result = await tool.execute({ query: 'nitrile gloves' });
  expectWireResult(result);
  expect(readMatchedCategories).toHaveBeenCalledWith('nitrile gloves', {
    baseQuery: undefined,
    category: undefined,
    supplierNumber: undefined,
  });
  expect(client.resultScope('current')?.filters).toEqual({
    query: 'nitrile gloves',
  });
  const recommendation =
    'The most common recorded category was Lab supplies (123), used on 3 of 4 matching lines.';
  expect(result).toMatchObject({ data: { recommendation } });
  send('what category number is that?');
  const note = connect.mock.lastCall?.[0].at(-1).parts.at(-1).content;
  expect(JSON.parse(note.slice(note.indexOf('{')))).toMatchObject({
    category: null,
    productCategories: { query: 'nitrile gloves', recommendation },
    supplier: null,
  });
  expect(await tool.execute({ recommend: true })).toMatchObject({
    data: { query: 'nitrile gloves', recommendation },
  });
});

it('keeps explicit suppliers and declines to suggest a category without a recorded match', async () => {
  const { client, send } = chat();
  const tool = matchedCategoriesTool(client, new Map());
  send('Which category should I use for pipettes from Amazon?');
  expect(await tool.execute({ query: 'pipettes' })).toHaveProperty(
    'status',
    expect.stringContaining('search_purchase_lines')
  );
  expect(readMatchedCategories).not.toHaveBeenCalled();
  const search = client.startItemSearch({
    query: 'pipettes',
    supplier: 'Amazon',
  });
  if ('status' in search) {
    throw Error(search.status);
  }
  search.complete({ pickerId: 'search', supplier });
  vi.mocked(readMatchedCategories).mockResolvedValue({
    amount: 0,
    categories: [],
    lineCount: 0,
  });
  expect(await tool.execute({ recommend: true })).toMatchObject({
    data: {
      query: 'pipettes',
      recommendation: 'No matching purchases were found to suggest a category.',
      supplier,
    },
  });
  send('what category number is that?');
  expect(await tool.execute({ recommend: true })).toMatchObject({
    data: { categories: [], query: 'pipettes', supplier },
  });
  send(
    'From our purchase history across all suppliers, which category should I use for pipettes?'
  );
  await tool.execute({ query: 'pipettes' });
  expect(client.resultScope('current')?.filters).toEqual({ query: 'pipettes' });
  expect(readMatchedCategories).toHaveBeenLastCalledWith('pipettes', {
    baseQuery: undefined,
    category: undefined,
    supplierNumber: undefined,
  });
});

it('reports tied categories and missing codes without picking an arbitrary code', async () => {
  const { client, send } = chat();
  send('What category for binders?');
  const tool = matchedCategoriesTool(client, new Map());
  vi.mocked(readMatchedCategories).mockResolvedValue({
    amount: 4,
    categories: [
      { ...category, amount: 2, lineCount: 2 },
      { amount: 1, categoryCode: 'A', categoryName: 'Office', lineCount: 1 },
      {
        amount: 1,
        categoryCode: null,
        categoryName: 'Stationery',
        lineCount: 1,
      },
    ],
    lineCount: 4,
  });
  expect(await tool.execute({ query: 'binders' })).toMatchObject({
    data: {
      recommendation: expect.stringContaining(
        'Office (A) and Stationery (no recorded code) tied for most common. Each appeared on 1 matching line.'
      ),
    },
  });
});

it('rejects supplier tools on a fresh classification and recovers the literal product from a misrouted call', async () => {
  const { client, send } = chat();
  client.select({
    category: { categoryCode: '11110000', categoryName: 'Soil' },
    pickerId: 'card',
    supplier,
  });
  const tool = matchedCategoriesTool(client, new Map());
  send('what category should i put alkaline cells in');
  expect(client.startSupplierAnalysis()).toHaveProperty(
    'status',
    expect.stringContaining('show_matched_categories')
  );
  expect(client.startSupplierOverview()).toHaveProperty(
    'status',
    expect.stringContaining('show_matched_categories')
  );
  expect(await tool.execute({})).toHaveProperty(
    'status',
    expect.stringContaining('exact product')
  );
  expect(
    client.startItemSearch({
      mode: 'new',
      query: 'alkaline cells',
      supplier: supplier.supplier,
    })
  ).toHaveProperty(
    'status',
    expect.stringContaining('show_matched_categories')
  );
  vi.mocked(readMatchedCategories).mockResolvedValue({
    amount: 2,
    categories: [
      {
        amount: 2,
        categoryCode: 'E',
        categoryName: 'Electrical',
        lineCount: 1,
      },
    ],
    lineCount: 1,
  });
  expect(await tool.execute({ recommend: true })).toMatchObject({
    data: {
      query: 'alkaline cells',
      recommendation: expect.stringContaining('Electrical (E)'),
    },
  });
  expect(readMatchedCategories).toHaveBeenLastCalledWith('alkaline cells', {
    baseQuery: undefined,
    category: undefined,
    supplierNumber: undefined,
  });
  send('what category number is that');
  expect(client.startSupplierAnalysis()).toHaveProperty(
    'status',
    expect.stringContaining('Electrical (E)')
  );
  expect(await tool.execute({})).toMatchObject({
    data: { recommendation: expect.stringContaining('Electrical (E)') },
  });
});

it('uses a named supplier at checkout and preserves a later reference to those purchases', async () => {
  const { client, send } = chat();
  client.select({
    category: { categoryCode: 'S', categoryName: 'Soil' },
    pickerId: 'old',
    supplier,
  });
  const tool = matchedCategoriesTool(client, new Map());
  send('Which category should I use for envelopes at Amazon?');
  expect(await tool.execute({})).toHaveProperty('status');
  expect(await tool.execute({ query: 'envelopes' })).toHaveProperty(
    'status',
    expect.stringContaining('search_purchase_lines')
  );
  const scoped = client.startItemSearch({ query: 'envelopes' });
  if ('status' in scoped) {
    throw Error(scoped.status);
  }
  expect(scoped.supplierName).toBe('Amazon');
  expect(scoped.selection?.category).toBeUndefined();
  scoped.complete(scoped.selection);
  vi.mocked(readMatchedCategories).mockResolvedValue({
    amount: 0,
    categories: [],
    lineCount: 0,
  });
  expect(await tool.execute({})).toMatchObject({
    data: { query: 'envelopes', supplier },
  });
  send('what category should I put those in?');
  expect(await tool.execute({})).toMatchObject({
    data: { query: 'envelopes', supplier },
  });
  send('How much did we spend in the category for envelopes?');
  expect(client.startCalculation('current')).toHaveProperty('complete');
  expect(client.startSupplierAnalysis()).toHaveProperty('complete');
});

it.each([
  'Which category do we normally use for AAA batteries?',
  'Which category would a buyer usually choose for AAA batteries?',
  'Which category were AAA batteries recorded under?',
])('grounds the supplier and product separately for "%s"', async (question) => {
  const { client, send } = chat();
  client.select({ pickerId: 'card', supplier });
  send(question);
  expect(
    client.startItemSearch({
      query: 'AAA batteries',
      supplier: supplier.supplier,
    })
  ).toHaveProperty(
    'status',
    expect.stringContaining('show_matched_categories')
  );
  const tool = matchedCategoriesTool(client, new Map());
  vi.mocked(readMatchedCategories).mockResolvedValue({
    amount: 3,
    categories: [
      { amount: 3, categoryCode: null, categoryName: 'Parts', lineCount: 1 },
    ],
    lineCount: 1,
  });
  expect(await tool.execute({})).toMatchObject({
    data: {
      query: 'AAA batteries',
      recommendation: expect.stringContaining('Parts (no recorded code)'),
    },
  });
  expect(readMatchedCategories).toHaveBeenLastCalledWith('AAA batteries', {
    baseQuery: undefined,
    category: undefined,
    supplierNumber: undefined,
  });
  send('Can you give me its commodity code, please?');
  expect(client.startSupplierAnalysis()).toHaveProperty(
    'status',
    expect.stringContaining('Parts (no recorded code)')
  );
});

it.each([
  'Which category had the highest spend for envelopes?',
  'Rank the categories by amount.',
  'Which categories do those lines fall into?',
])('preserves existing ranking and breakdown routes for "%s"', (question) => {
  const { client, send } = chat();
  client.select({ pickerId: 'card', supplier });
  send(question);
  expect(client.startSupplierAnalysis()).toHaveProperty('complete');
  expect(client.startCalculation('current')).toHaveProperty('complete');
});
