import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { AssistantClient } from '@ucdavis/caes-ai-assistant-react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  InlineReviewedProducts,
  ProductReviewContext,
} from '@/components/supply-chain/ReviewedProducts.tsx';
import {
  productReviewTools,
  type ReviewedProduct,
} from '@/components/supply-chain/productReview.ts';
import { scopedAssistantClient } from '@/components/supply-chain/scopedAssistantClient.ts';
import { fetchJson } from '@/lib/api.ts';
import { SelectionContext } from '@/components/supply-chain/selection.ts';
import {
  findItemSuppliers,
  readProductEvidence,
  searchPurchaseLines,
} from '@/queries/supplyChain.ts';

vi.mock('@/queries/supplyChain.ts');
vi.mock('@/lib/api.ts');
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const sample = {
  candidateLineCount: 32,
  lines: [
    {
      amount: 31.25,
      categoryCode: 'BED',
      categoryName: 'Bedding',
      itemEvidence: 'Pine pellets',
      sourceRowId: 42,
      supplier: 'Campus Supplies',
      supplierNumber: '012',
    },
    {
      amount: 55,
      categoryCode: 'FEED',
      categoryName: 'Animal feed',
      itemEvidence: 'Pelleted diet',
      sourceRowId: 43,
      supplier: 'Farm Supply',
      supplierNumber: '123',
    },
  ],
};

function setup() {
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn()
  );
  const history = new Map<string, ReviewedProduct>();
  const [inspect, show] = productReviewTools(client, history);
  vi.mocked(readProductEvidence).mockResolvedValue(sample);
  const messages: unknown[] = [];
  function nextTurn(question = 'Who supplies animal bedding?') {
    messages.push({
      id: String(messages.length),
      parts: [{ content: question, type: 'text' }],
      role: 'user',
    });
    client.connection.connect(messages);
  }
  nextTurn();
  async function start() {
    const result = (await inspect.execute({
      alternatives: ['pine pellets'],
      query: 'animal bedding',
    })) as {
      data: { candidates: { id: string }[]; reviewId: string };
      display: { visibility: string };
    };
    return result;
  }
  return { client, history, inspect, nextTurn, show, start };
}

it('keeps supplier and transaction fields local and rejects stale, invented or duplicate evidence IDs', async () => {
  const { client, history, nextTurn, show, start } = setup();
  const first = await start();
  expect(first.display.visibility).toBe('hidden');
  expect(first.data.candidates[0]).toEqual({
    commodity: 'Bedding',
    id: expect.any(String),
    itemDescription: 'Pine pellets',
  });
  const { data: second } = await start();
  const args = { ids: [second.candidates[0].id], reviewId: second.reviewId };
  for (const invalid of [
    { ...args, reviewId: first.data.reviewId },
    { ...args, ids: [first.data.candidates[0].id] },
    { ...args, ids: ['999'] },
    { ...args, ids: [...args.ids, ...args.ids] },
  ]) {
    expect(await show.execute(invalid)).toHaveProperty('data.status');
  }
  nextTurn();
  expect(await show.execute(args)).toHaveProperty('data.status');
  const { data: third } = await start();
  client.beginComparison();
  expect(
    await show.execute({ ids: [], reviewId: third.reviewId })
  ).toHaveProperty('data.status');
  expect(history.size).toBe(0);
});

it('lets a zero-match review complete without attributing candidate spend to the product', async () => {
  const { history, show, start } = setup();
  const { data } = await start();
  expect(
    await show.execute({ ids: [], reviewId: data.reviewId })
  ).toMatchObject({
    data: {
      candidateLineCount: 32,
      matchedCount: 0,
      reviewedCount: 2,
      suppliers: [],
    },
    display: { visibility: 'inline' },
  });
  expect(history.get(data.reviewId)?.lines).toEqual([]);
  expect(
    await show.execute({ ids: [], reviewId: data.reviewId })
  ).toHaveProperty('data.status');
});

it('shows only accepted source rows, preserves historical evidence, and opens literal supplier line drills', async () => {
  const user = userEvent.setup();
  const { client, history, nextTurn, show, start } = setup();
  const { data } = await start();
  const card = (await show.execute({
    ids: [data.candidates[0].id],
    reviewId: data.reviewId,
  })) as { data: unknown };
  expect(card.data).toEqual({
    candidateLineCount: 32,
    matchedCount: 1,
    query: 'animal bedding',
    reviewedCount: 2,
    reviewId: data.reviewId,
    suppliers: [{ supplier: 'Campus Supplies', supplierNumber: '012' }],
  });
  nextTurn();
  expect(
    client.comparisonScope({ mode: 'refine', query: 'pine' })
  ).toMatchObject({
    baseQuery: 'animal bedding',
    query: 'animal bedding pine',
  });
  await start();
  const row = sample.lines[0];
  vi.mocked(findItemSuppliers).mockResolvedValue({
    amount: 64,
    categories: [],
    leaderDifference: null,
    lineCount: 2,
    page: 1,
    pageSize: 10,
    supplierCount: 1,
    suppliers: [
      {
        amount: 64,
        lineCount: 2,
        supplier: row.supplier,
        supplierNumber: row.supplierNumber,
      },
    ],
  });
  vi.mocked(searchPurchaseLines).mockResolvedValue({
    amount: 64,
    lineCount: 2,
    lines: [
      {
        ...row,
        itemDescription: 'Full keyword purchase line',
        poDescription: null,
      },
    ],
    page: 1,
    pageSize: 25,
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
        <ProductReviewContext.Provider value={history}>
          <InlineReviewedProducts data={card.data} props={{}} />
        </ProductReviewContext.Provider>
      </SelectionContext.Provider>
    </QueryClientProvider>
  );
  expect(screen.getByText(/Reviewed 2 of 32/)).toBeVisible();
  expect(
    await screen.findByText(/All “animal bedding” keyword matches/)
  ).toHaveTextContent('$64.00 net · 2 lines · 1 supplier');
  expect(
    client.comparisonScope({ mode: 'refine', query: 'pine' })
  ).toMatchObject({ baseQuery: 'animal bedding' });
  expect(screen.getByText(/net in 1 reviewed match/)).toHaveTextContent(
    '$31.25'
  );
  expect(screen.getByText('Pine pellets')).not.toBeVisible();
  await user.click(
    screen.getByText('Campus Supplies', { selector: 'summary span' })
  );
  expect(screen.getByText('Pine pellets')).toBeVisible();
  expect(screen.getByText(/Source row 42/).parentElement).toHaveTextContent(
    '$31.25'
  );
  expect(screen.queryByText('Pelleted diet')).toBeNull();
  vi.mocked(fetchJson).mockResolvedValue({
    itemDescription: 'Pine pellets, 40 lb',
    poDescription: 'Pine bedding for campus barn',
  });
  await user.click(screen.getByRole('button', { name: 'Source row 42' }));
  expect(
    await screen.findByText('PO · Pine bedding for campus barn')
  ).toBeVisible();
  expect(fetchJson).toHaveBeenCalledWith(
    '/api/supply-chain/supplier-evidence?rowId=42&supplierNumber=012',
    {},
    expect.any(AbortSignal)
  );
  await user.click(
    screen.getByRole('button', {
      name: 'Compare all keyword matches for “animal bedding”',
    })
  );
  expect(await screen.findByText('$64.00 net')).toBeVisible();
  await user.click(
    screen.getByRole('button', {
      name: 'Show matching lines for Campus Supplies',
    })
  );
  expect(await screen.findByText('Full keyword purchase line')).toBeVisible();
  expect(searchPurchaseLines).toHaveBeenCalledWith(
    '012',
    undefined,
    'animal bedding',
    1,
    expect.any(AbortSignal),
    undefined
  );
  expect(screen.queryByText(/net in 1 reviewed match/)).toBeNull();
  await user.click(
    screen.getByRole('button', { name: 'Back to reviewed matches' })
  );
  expect(screen.getByText(/net in 1 reviewed match/)).toHaveTextContent(
    '$31.25'
  );
  expect(screen.queryByText('Full keyword purchase line')).toBeNull();
});

it('binds an explicit other-supplier request to the active selection', async () => {
  const { client, history, nextTurn } = setup();
  const [inspect, submit] = productReviewTools(client, history);
  const args = {
    alternatives: [],
    excludeCurrentSupplier: true,
    query: 'pellets',
  };
  expect(await inspect.execute(args)).toHaveProperty('data.status');
  expect(readProductEvidence).not.toHaveBeenCalled();
  const supplier = { supplier: 'Selected supplier', supplierNumber: '007' };
  client.select({ pickerId: 'picker', supplier });
  nextTurn('Who else supplies pellets?');
  const result = (await inspect.execute(args)) as {
    data: { reviewId: string };
  };
  expect(readProductEvidence).toHaveBeenCalledWith(
    ['pellets'],
    expect.objectContaining({ excludeSupplierNumber: '007' })
  );
  expect(
    await submit.execute({ ids: [], reviewId: result.data.reviewId })
  ).toHaveProperty('data.excludedSupplier', supplier);
  expect(history.get(result.data.reviewId)?.excludedSupplier).toEqual(supplier);
});

it('retains supplier and category on a current review and narrows only previously accepted rows', async () => {
  const { client, history, nextTurn } = setup();
  const [inspect, show] = productReviewTools(client, history);
  const supplier = { supplier: 'Campus Supplies', supplierNumber: '012' };
  const category = { categoryCode: 'BED', categoryName: 'Bedding' };
  client.select({ category, pickerId: 'picker', supplier });
  nextTurn();
  type Inspection = {
    data: {
      candidateLineCount: number;
      candidates: { id: string; itemDescription: string }[];
      reviewId: string;
    };
  };
  const original = (await inspect.execute({
    alternatives: ['pine pellets'],
    query: 'bedding',
    scope: 'current',
  })) as Inspection;
  expect(readProductEvidence).toHaveBeenCalledWith(
    ['bedding', 'pine pellets'],
    expect.objectContaining({ category, supplierNumber: '012' })
  );
  await show.execute({
    ids: [original.data.candidates[0].id],
    reviewId: original.data.reviewId,
  });
  expect(client.toolSelection()).toMatchObject({ category, supplier });
  nextTurn();
  const narrowed = (await inspect.execute({
    alternatives: [],
    mode: 'refine',
    query: 'pine',
  })) as Inspection;
  expect(narrowed.data.candidateLineCount).toBe(1);
  expect(narrowed.data.candidates.map((c) => c.itemDescription)).toEqual([
    'Pine pellets',
  ]);
  expect(readProductEvidence).toHaveBeenCalledTimes(1);
  expect(
    await show.execute({
      ids: [original.data.candidates[0].id],
      reviewId: narrowed.data.reviewId,
    })
  ).toHaveProperty('data.status');
  const card = await show.execute({
    ids: [],
    reviewId: narrowed.data.reviewId,
  });
  expect(card).toMatchObject({
    data: {
      category,
      matchedCount: 0,
      query: 'bedding pine',
      refinedFrom: 'bedding',
      supplier,
    },
  });
  expect(history.get(original.data.reviewId)?.lines).toHaveLength(1);
});

it('uses verbatim product words for the keyword comparison and reserves inferred terms for discovery', async () => {
  const { inspect, nextTurn, show } = setup();
  nextTurn('Who do we buy gravel from?');
  const result = (await inspect.execute({
    alternatives: ['crushed rock'],
    query: 'gravel aggregate stone',
  })) as { data: { query: string; reviewId: string } };
  expect(result.data.query).toBe('gravel');
  expect(readProductEvidence).toHaveBeenCalledWith(
    ['gravel', 'crushed rock', 'aggregate stone'],
    expect.anything()
  );
  expect(
    await show.execute({ ids: [], reviewId: result.data.reviewId })
  ).toHaveProperty('data.query', 'gravel');
  nextTurn('Who else sells it?');
  expect(
    await inspect.execute({ alternatives: [], query: 'gravel' })
  ).toHaveProperty('data.query', 'gravel');
  nextTurn('Does it sell microscopes?');
  expect(
    await inspect.execute({ alternatives: [], query: 'gravel' })
  ).toHaveProperty('data.status');
  expect(readProductEvidence).toHaveBeenCalledTimes(2);
  nextTurn('Which suppliers carry Medical-grade stainless steel?');
  expect(
    await inspect.execute({
      alternatives: [],
      query: 'medical grade stainless steel alloy',
    })
  ).toHaveProperty('data.query', 'Medical-grade stainless steel');
  nextTurn('Who do we buy from?');
  expect(
    await inspect.execute({ alternatives: [], query: 'suppliers' })
  ).toHaveProperty('data.status');
  expect(readProductEvidence).toHaveBeenCalledTimes(3);
});

it('ranks reviewed suppliers by net spend, including credits, and keeps a scoped review local until comparison', async () => {
  const user = userEvent.setup();
  const select = vi.fn();
  const review: ReviewedProduct = {
    candidateLineCount: 85,
    category: { categoryCode: 'BED', categoryName: 'Bedding' },
    excludedSupplier: { supplier: 'Other Vendor', supplierNumber: 'H' },
    lines: [
      { ...sample.lines[0], amount: 30.06 },
      { ...sample.lines[1], amount: 30.04 },
      { ...sample.lines[0], amount: -0.03, sourceRowId: 12_345 },
    ],
    matchedCount: 3,
    query: 'bedding',
    reviewedCount: 40,
    reviewId: '1',
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SelectionContext.Provider
        value={{
          beginComparison: vi.fn(),
          restoreReview: vi.fn(),
          select,
          selection: undefined,
        }}
      >
        <ProductReviewContext.Provider value={new Map([['1', review]])}>
          <InlineReviewedProducts
            data={{ query: 'bedding', reviewId: '1' }}
            props={{}}
          />
        </ProductReviewContext.Provider>
      </SelectionContext.Provider>
    </QueryClientProvider>
  );
  expect(screen.getByText(/net in 3 reviewed matches/)).toHaveTextContent(
    '$60.07 net in 3 reviewed matches from 2 suppliers'
  );
  const [first, second] = screen.getAllByText(/Suppl/, {
    selector: 'summary span',
  });
  expect(first.closest('summary')).toHaveTextContent('Farm Supply1 line$30.04');
  expect(second.closest('summary')).toHaveTextContent(
    'Campus Supplies2 lines$30.03'
  );
  expect(screen.getByText(/Reviewed 40 of 85/)).toHaveTextContent(
    'excluding Other Vendor in Bedding (BED)'
  );
  expect(
    screen.getByRole('button', {
      name: /across all suppliers, including Other Vendor in Bedding/,
    })
  ).toBeVisible();
  expect(findItemSuppliers).not.toHaveBeenCalled();
  await user.click(second);
  await user.click(
    screen.getByRole('button', { name: /Explore supplier Campus Supplies/ })
  );
  expect(select).toHaveBeenCalledWith({
    pickerId: expect.any(String),
    supplier: { supplier: 'Campus Supplies', supplierNumber: '012' },
  });
});

it('shows the five highest-spend suppliers and reveals the remaining reviewed suppliers on request', async () => {
  const user = userEvent.setup();
  const lines = Array.from({ length: 6 }, (_, i) => ({
    ...sample.lines[0],
    amount: 10 * (i + 1),
    sourceRowId: i + 1,
    supplier: 'Supplier ' + (i + 1),
    supplierNumber: String(i + 1),
  }));
  const review = {
    candidateLineCount: 6,
    category: { categoryCode: 'BED', categoryName: 'Bedding' },
    lines,
    matchedCount: 6,
    query: 'bedding',
    reviewedCount: 6,
    reviewId: '1',
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SelectionContext.Provider
        value={{
          beginComparison: vi.fn(),
          restoreReview: vi.fn(),
          select: vi.fn(),
          selection: undefined,
        }}
      >
        <ProductReviewContext.Provider value={new Map([['1', review]])}>
          <InlineReviewedProducts data={review} props={{}} />
        </ProductReviewContext.Provider>
      </SelectionContext.Provider>
    </QueryClientProvider>
  );
  expect(screen.getByText(/net in 6 reviewed matches/)).toHaveTextContent(
    '$210.00'
  );
  expect(screen.queryByText('Supplier 1')).toBeNull();
  await user.click(
    screen.getByRole('button', { name: 'Show 1 more supplier' })
  );
  expect(screen.getByText('Supplier 1')).toBeVisible();
  await user.click(
    screen.getByRole('button', { name: 'Show fewer suppliers' })
  );
  expect(screen.queryByText('Supplier 1')).toBeNull();
});
