import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { userEvent } from '@testing-library/user-event';
import type { AssistantClient } from '@ucdavis/caes-ai-assistant-react';
import { scopedAssistantClient } from '@/components/supply-chain/scopedAssistantClient.ts';
import { SelectionContext } from '@/components/supply-chain/selection.ts';
import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { toolOutputEnvelopeSchema } from '@ucdavis/caes-ai-protocol';
import { purchaseCalculationTool } from '@/components/supply-chain/purchaseCalculationTool.ts';
import { InlinePurchaseCalculation } from '@/components/supply-chain/PurchaseCalculation.tsx';
import { PurchaseResults } from '@/components/supply-chain/purchaseResults.ts';
import { calculatePurchases, findSuppliers } from '@/queries/supplyChain.ts';

vi.mock('@/queries/supplyChain.ts');

function setup() {
  const history = new PurchaseResults();
  const base = history.save(
    { query: 'gift card', supplierNumber: '007' },
    'Amazon · gift card',
    { amount: 12_000, lineCount: 100 }
  );
  const scope = history.save(
    {
      ...base.filters,
      excludeTerms: ['fee'],
      minAmount: 250,
      minInclusive: false,
    },
    base.label + ' · line amount > $250.00 · excluding fee',
    { amount: 8000, lineCount: 15 },
    base.id
  );
  const tool = purchaseCalculationTool({
    resultScope: (id) => history.get(id),
    startCalculation: () => ({
      complete: (filters, label, totals) =>
        history.save(filters, label, totals, scope.id).id,
      isCurrent: () => true,
      resolveSupplier: vi.fn(),
      saveDisplayedRows: () => 'displayed-rows',
      scope,
    }),
  });
  return { base, history, scope, tool };
}

it('intersects prior bounds and item filters and computes spend share against the named ancestor', async () => {
  const { base, history, scope, tool } = setup();
  vi.mocked(calculatePurchases).mockResolvedValueOnce({
    amount: 6000,
    averageAmount: 600,
    groups: [],
    lineCount: 10,
    lines: [],
    suppliers: [],
  });
  const result = await tool.execute({
    atMost: 1000,
    calculation: 'percent',
    categoryCode: null,
    denominatorResultId: base.id,
    excludeTerms: ['Fee', 'shipping'],
    includeTerms: null,
    resultId: scope.id,
    uncategorized: null,
  });
  expect(calculatePurchases).toHaveBeenCalledWith({
    ...scope.filters,
    excludeTerms: ['fee', 'shipping'],
    groupBy: 'summary',
    limit: 5,
    maxAmount: 1000,
    maxInclusive: true,
    orderBy: 'amount',
  });
  expect(history.get('current')?.parentId).toBe(scope.id);
  const parsed = toolOutputEnvelopeSchema.parse(result);
  const wire = JSON.stringify(result);
  expect(result).toStrictEqual(JSON.parse(wire));
  render(<InlinePurchaseCalculation data={parsed.data} props={{}} />);
  expect(screen.getByRole('heading')).toHaveTextContent('excluding shipping');
  expect(screen.getByText(/50% of net spend/)).toHaveTextContent('$12,000.00');
  expect(screen.getByText(/across 10 purchase lines/)).toBeVisible();
});

it('declines unrelated denominators and contradictory bounds before querying', async () => {
  const { history, scope, tool } = setup();
  const unrelated = history.save({ supplierNumber: '99' }, 'Other supplier');
  vi.mocked(calculatePurchases).mockClear();
  expect(
    await tool.execute({
      calculation: 'percent',
      denominatorResultId: unrelated.id,
      resultId: scope.id,
    })
  ).toMatchObject({ status: expect.stringContaining('denominator') });
  expect(await tool.execute({ atMost: 250, resultId: scope.id })).toMatchObject(
    { status: expect.stringContaining('do not overlap') }
  );
  expect(calculatePurchases).not.toHaveBeenCalled();
});

it.each([
  ['greaterThan', { minAmount: 5000, minInclusive: false }],
  ['atLeast', { minAmount: 5000, minInclusive: true }],
  ['lessThan', { maxAmount: 5000, maxInclusive: false }],
  ['atMost', { maxAmount: 5000, maxInclusive: true }],
] as const)(
  'translates %s to the requested SQL endpoint',
  async (operator, expected) => {
    const { scope, tool } = setup();
    vi.mocked(calculatePurchases).mockResolvedValueOnce({
      amount: 0,
      averageAmount: null,
      groups: [],
      lineCount: 0,
      lines: [],
      suppliers: [],
    });
    await tool.execute({ [operator]: 5000, resultId: scope.id });
    expect(calculatePurchases).toHaveBeenLastCalledWith({
      ...scope.filters,
      ...expected,
      groupBy: 'summary',
      limit: 5,
      orderBy: 'amount',
    });
  }
);

it.each([
  { atLeast: 5000, greaterThan: 5000 },
  { atMost: 5000, lessThan: 5000 },
])('rejects competing operators on the same endpoint', async (operators) => {
  const { scope, tool } = setup();
  vi.mocked(calculatePurchases).mockClear();
  expect(
    await tool.execute({ resultId: scope.id, ...operators })
  ).toMatchObject({ status: expect.stringMatching(/choose one/i) });
  expect(calculatePurchases).not.toHaveBeenCalled();
});

it.each([{ atLeast: 250 }, { greaterThan: 100 }])(
  'points to the parent scope when the buyer relaxes a saved bound',
  async (operators) => {
    const { base, scope, tool } = setup();
    vi.mocked(calculatePurchases).mockClear();
    expect(
      await tool.execute({ resultId: scope.id, ...operators })
    ).toMatchObject({ status: expect.stringContaining(base.id) });
    expect(calculatePurchases).not.toHaveBeenCalled();
  }
);

it('sends bounded item excerpts for ranked lines and drops PO fields', async () => {
  const { scope, tool } = setup();
  const row = {
    amount: 375,
    categoryCode: 'GIFTCARD',
    categoryName: 'Gift cards',
    itemDescription: 'a'.repeat(140),
    poDescription: 'PO field',
    sourceRowId: 7,
    supplier: 'Amazon',
    supplierNumber: '007',
  };
  vi.mocked(calculatePurchases).mockResolvedValueOnce({
    amount: 375,
    averageAmount: 375,
    groups: [],
    lineCount: 2,
    lines: [row],
    suppliers: [],
  });
  const result = await tool.execute({
    groupBy: 'line',
    limit: 1,
    resultId: scope.id,
  });
  const { data } = toolOutputEnvelopeSchema.parse(result);
  expect(data).toMatchObject({
    displayedResultId: 'displayed-rows',
    lines: [{ itemDescription: 'a'.repeat(120), sourceRowId: 7 }],
  });
  expect(JSON.stringify(result)).not.toContain('PO field');
});

it('selects a ranked category and reads its source lines with the full saved filter', async () => {
  const { history, scope, tool } = setup();
  const group = {
    amount: 275,
    categoryCode: null,
    categoryName: null,
    lineCount: 1,
  };
  vi.mocked(calculatePurchases).mockResolvedValueOnce({
    amount: 275,
    averageAmount: 275,
    groups: [group],
    lineCount: 1,
    lines: [],
    suppliers: [],
  });
  const result = toolOutputEnvelopeSchema.parse(
    await tool.execute({ groupBy: 'category', resultId: scope.id })
  );
  const focusCategory = vi.fn();
  const context = {
    beginComparison: vi.fn(),
    focusCategory,
    restoreReview: vi.fn(),
    resultScope: (id: string) => history.get(id),
    select: vi.fn(),
    selection: undefined,
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SelectionContext.Provider value={context}>
        <InlinePurchaseCalculation data={result.data} props={{}} />
      </SelectionContext.Provider>
    </QueryClientProvider>
  );
  vi.mocked(calculatePurchases).mockResolvedValueOnce({
    amount: 275,
    averageAmount: 275,
    groups: [],
    lineCount: 1,
    lines: [
      {
        ...group,
        itemDescription: 'Fixture source',
        sourceRowId: 32,
        supplier: 'Amazon',
        supplierNumber: '007',
      },
    ],
    suppliers: [],
  });
  const button = screen.getByRole('button', { name: 'Uncategorized' });
  await userEvent.click(button);
  expect(
    await screen.findByText('Fixture source', { exact: false })
  ).toBeVisible();
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(focusCategory).toHaveBeenCalledWith(history.currentId, group);
  expect(calculatePurchases).toHaveBeenLastCalledWith(
    {
      ...scope.filters,
      groupBy: 'line',
      limit: 5,
      orderBy: 'amount',
      uncategorized: true,
    },
    expect.any(AbortSignal)
  );
  await userEvent.click(button);
  expect(focusCategory).toHaveBeenLastCalledWith(history.currentId, undefined);
  expect(
    screen.queryByRole('region', { name: 'Category source lines' })
  ).toBeNull();
});

it('keeps the cutoff and category across suppliers, then ranks the others by count', async () => {
  const client = scopedAssistantClient({} as AssistantClient, vi.fn());
  const leader = { supplier: 'Campus Paper', supplierNumber: '007' };
  const runnerUp = { supplier: 'Valley Office', supplierNumber: '092' };
  const search = client.startItemSearch({
    query: 'toner',
    supplier: leader.supplier,
  });
  if ('status' in search) {
    throw new Error(search.status);
  }
  search.complete({
    category: { categoryCode: 'OFF', categoryName: 'Office' },
    pickerId: 'test',
    supplier: leader,
  });
  const original = client.resultScope('current')!;
  const tool = purchaseCalculationTool(client);
  vi.mocked(calculatePurchases).mockResolvedValue({
    amount: 300,
    averageAmount: 150,
    groups: [],
    lineCount: 2,
    lines: [],
    suppliers: [{ ...runnerUp, amount: 300, lineCount: 2 }],
  });
  await tool.execute({
    excludeTerms: ['installation'],
    greaterThan: 100,
    resultId: 'current',
  });
  const expanded = await tool.execute({
    resultId: 'current',
    supplierMode: 'all',
  });
  expect(expanded).toMatchObject({
    data: {
      appliedFilters: {
        categoryCode: 'OFF',
        excludeTerms: ['installation'],
        minAmount: 100,
        minInclusive: false,
        query: 'toner',
      },
      label:
        'toner · All suppliers · category OFF · excluding installation · line amount > $100.00',
    },
    display: { suppressAssistantText: true },
  });
  expect(client.resultScope('current')?.parentId).toBeUndefined();
  expect(
    await tool.execute({
      calculation: 'percent',
      denominatorResultId: original.id,
      resultId: 'current',
    })
  ).toMatchObject({ status: expect.stringContaining('denominator') });
  const result = await tool.execute({
    answerStyle: 'text',
    groupBy: 'supplier',
    orderBy: 'lineCount',
    resultId: 'current',
    supplierMode: 'exclude',
    supplierNumber: leader.supplierNumber,
  });
  expect(calculatePurchases).toHaveBeenLastCalledWith({
    baseQuery: undefined,
    categoryCode: 'OFF',
    excludedSupplierNumbers: ['007'],
    excludeTerms: ['installation'],
    groupBy: 'supplier',
    limit: 5,
    minAmount: 100,
    minInclusive: false,
    orderBy: 'lineCount',
    query: 'toner',
  });
  expect(result).toMatchObject({
    data: {
      appliedFilters: { excludedSupplierNumbers: ['007'] },
      suppliers: [{ ...runnerUp, amount: 300, lineCount: 2 }],
    },
    display: { suppressAssistantText: false },
  });
  expect(client.resultScope('current')?.parentId).toBeTruthy();
  await tool.execute({
    resultId: 'current',
    supplierMode: 'only',
    supplierNumber: runnerUp.supplierNumber,
  });
  expect(client.resultScope('current')?.filters).toEqual({
    baseQuery: undefined,
    categoryCode: 'OFF',
    excludeTerms: ['installation'],
    minAmount: 100,
    minInclusive: false,
    query: 'toner',
    supplierNumber: '092',
  });
});

it('retains the supplier when clearing it would remove the only supported scope', async () => {
  const client = scopedAssistantClient({} as AssistantClient, vi.fn());
  client.select({
    pickerId: 'test',
    supplier: { supplier: 'First', supplierNumber: '01' },
  });
  const original = client.resultScope('current');
  const tool = purchaseCalculationTool(client);
  vi.mocked(calculatePurchases).mockClear();
  expect(
    await tool.execute({
      groupBy: 'category',
      resultId: 'current',
      supplierMode: 'all',
    })
  ).toMatchObject({
    status: expect.stringMatching(/omit supplierMode.*product or category/),
  });
  expect(calculatePurchases).not.toHaveBeenCalled();
  expect(client.resultScope('current')).toBe(original);

  vi.mocked(calculatePurchases).mockResolvedValue({
    amount: 0,
    averageAmount: null,
    groups: [],
    lineCount: 0,
    lines: [],
    suppliers: [],
  });
  await tool.execute({ groupBy: 'category', resultId: 'current' });
  expect(calculatePurchases).toHaveBeenLastCalledWith({
    groupBy: 'category',
    limit: 5,
    orderBy: 'amount',
    supplierNumber: '01',
  });
  await tool.execute({
    categoryCode: 'OFF',
    groupBy: 'supplier',
    resultId: 'current',
    supplierMode: 'all',
  });
  expect(calculatePurchases).toHaveBeenLastCalledWith({
    categoryCode: 'OFF',
    groupBy: 'supplier',
    limit: 5,
    orderBy: 'amount',
  });
});

it('starts a new percentage ancestry when switching to a different supplier', async () => {
  const client = scopedAssistantClient({} as AssistantClient, vi.fn());
  client.select({
    pickerId: 'test',
    supplier: { supplier: 'First', supplierNumber: '01' },
  });
  const original = client.resultScope('current')!;
  vi.mocked(findSuppliers).mockResolvedValue([
    { supplier: 'Second', supplierNumber: '77' },
  ]);
  vi.mocked(calculatePurchases).mockClear().mockResolvedValue({
    amount: 200,
    averageAmount: 100,
    groups: [],
    lineCount: 2,
    lines: [],
    suppliers: [],
  });
  const tool = purchaseCalculationTool(client);
  const change = {
    resultId: original.id,
    supplierMode: 'only',
    supplierNumber: '77',
  };
  expect(
    await tool.execute({
      ...change,
      calculation: 'percent',
      denominatorResultId: original.id,
    })
  ).toMatchObject({ status: expect.stringContaining('denominator') });
  expect(calculatePurchases).not.toHaveBeenCalled();
  await tool.execute(change);
  expect(client.resultScope('current')).toMatchObject({
    filters: { supplierNumber: '77' },
    label: 'Second',
  });
  expect(client.resultScope('current')?.parentId).toBeUndefined();
  expect(
    await tool.execute({
      calculation: 'percent',
      denominatorResultId: original.id,
      resultId: 'current',
    })
  ).toMatchObject({ status: expect.stringContaining('denominator') });
});

it('keeps fixed lines private and checks supplier identity before changing the filter', async () => {
  const client = scopedAssistantClient({} as AssistantClient, vi.fn());
  const selected = { supplier: 'Paper Ltd', supplierNumber: '01' };
  client.restoreReview(
    {
      candidateLineCount: 3,
      matchedCount: 1,
      query: 'toner',
      reviewedCount: 3,
      reviewId: 'review',
      supplier: selected,
    },
    'picker',
    [
      {
        ...selected,
        amount: 20,
        categoryCode: null,
        categoryName: null,
        itemEvidence: 'toner',
        sourceRowId: 900_001,
      },
    ]
  );
  const tool = purchaseCalculationTool(client);
  const other = { supplier: 'Better Office', supplierNumber: '02' };
  vi.mocked(findSuppliers).mockResolvedValue([other]);
  vi.mocked(calculatePurchases).mockClear();
  expect(
    await tool.execute({
      resultId: 'current',
      supplierMode: 'only',
      supplierNumber: 'missing',
    })
  ).toMatchObject({ status: expect.stringContaining('not found') });
  for (const change of [
    { supplierMode: 'all' },
    { supplierMode: 'only', supplierNumber: '02' },
  ]) {
    expect(
      await tool.execute({ resultId: 'current', ...change })
    ).toMatchObject({
      status: expect.stringContaining('fixed purchase lines'),
    });
  }
  expect(calculatePurchases).not.toHaveBeenCalled();
  vi.mocked(calculatePurchases).mockResolvedValue({
    amount: 20,
    averageAmount: 20,
    groups: [],
    lineCount: 1,
    lines: [],
    suppliers: [],
  });
  const narrowed = await tool.execute({
    resultId: 'current',
    supplierMode: 'exclude',
    supplierNumber: '02',
  });
  expect(calculatePurchases).toHaveBeenLastCalledWith(
    expect.objectContaining({
      excludedSupplierNumbers: ['02'],
      sourceRowIds: [900_001],
      supplierNumber: '01',
    })
  );
  expect(narrowed).toMatchObject({
    data: {
      appliedFilters: {
        excludedSupplierNumbers: ['02'],
        savedLineCount: 1,
        supplierNumber: '01',
      },
    },
  });
  expect(JSON.stringify(narrowed)).not.toContain('900001');
});

it('keeps a just-requested supplier search scoped through tool continuations', async () => {
  const client = scopedAssistantClient(
    { connection: { connect: vi.fn() } } as unknown as AssistantClient,
    vi.fn()
  );
  const tool = purchaseCalculationTool(client);
  const firstTurn = {
    id: 'one',
    parts: [
      {
        content: 'What did we spend at Valley Office on keyboards?',
        type: 'text',
      },
    ],
    role: 'user',
  };
  const earlier = client.startItemSearch({
    query: 'paper',
    supplier: 'Old supplier',
  });
  if ('status' in earlier) {
    throw new Error(earlier.status);
  }
  earlier.complete({
    pickerId: 'test',
    supplier: { supplier: 'Old supplier', supplierNumber: '01' },
  });
  const earlierId = client.resultScope('current')!.id;
  client.connection.connect([firstTurn]);
  const search = client.startItemSearch({
    query: 'keyboards',
    supplier: 'Valley Office',
  });
  if ('status' in search) {
    throw new Error(search.status);
  }
  search.complete({
    pickerId: 'test',
    supplier: { supplier: 'Valley Office', supplierNumber: '02' },
  });
  const saved = client.resultScope('current')!;
  client.connection.connect([firstTurn]);
  vi.mocked(calculatePurchases)
    .mockClear()
    .mockResolvedValue({
      amount: 0,
      averageAmount: null,
      groups: [],
      lineCount: 0,
      lines: [],
      suppliers: [],
    });
  for (const change of [
    { supplierMode: 'all' },
    { supplierMode: 'only', supplierNumber: '01' },
    { supplierMode: 'exclude', supplierNumber: '02' },
  ]) {
    expect(
      await tool.execute({ resultId: 'current', ...change })
    ).toMatchObject({ status: expect.stringContaining('supplierMode keep') });
  }
  expect(calculatePurchases).not.toHaveBeenCalled();
  expect(client.resultScope('current')).toBe(saved);
  await tool.execute({ resultId: 'current', supplierMode: 'keep' });
  expect(calculatePurchases).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: 'keyboards', supplierNumber: '02' })
  );
  await tool.execute({ resultId: earlierId, supplierMode: 'all' });
  expect(calculatePurchases).toHaveBeenLastCalledWith({
    baseQuery: undefined,
    groupBy: 'summary',
    limit: 5,
    orderBy: 'amount',
    query: 'paper',
  });
  client.connection.connect([
    firstTurn,
    {
      id: 'two',
      parts: [
        { content: 'Compare keyboards across all suppliers.', type: 'text' },
      ],
      role: 'user',
    },
  ]);
  await tool.execute({ resultId: saved.id, supplierMode: 'all' });
  expect(calculatePurchases).toHaveBeenLastCalledWith({
    baseQuery: undefined,
    groupBy: 'summary',
    limit: 5,
    orderBy: 'amount',
    query: 'keyboards',
  });
});
