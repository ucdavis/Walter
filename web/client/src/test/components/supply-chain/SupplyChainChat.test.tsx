import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { AssistantProviderProps } from '@ucdavis/caes-ai-assistant-react';
import {
  createRef,
  type FormEventHandler,
  type ReactNode,
  useState,
} from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { SupplyChainChat } from '@/components/supply-chain/SupplyChainChat.tsx';
import {
  findItemSuppliers,
  findSuppliers,
  readSummary,
  readLines,
  resolveProductSupplier,
  searchPurchaseLines,
} from '@/queries/supplyChain.ts';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  chatMessages = [];
  chatError = undefined;
});
vi.mock('@/queries/supplyChain.ts');
vi.mock('@/shared/auth/UserContext.tsx', () => ({
  useUser: () => ({ id: 'viewer', roles: ['FinancialViewer'] }),
}));

const connect = vi.hoisted(() => vi.fn());
const comparisonToolResult = vi.fn();
let chatMessages: unknown[] = [];
let chatError: Error | undefined;
const composerRef = createRef<HTMLTextAreaElement>();
const send = vi.fn();
const stop = vi.fn();
let assistant: AssistantProviderProps;
vi.mock('@ucdavis/caes-ai-assistant-react', () => ({
  AssistantProvider: (props: AssistantProviderProps) => {
    assistant = props;
    return props.children;
  },
  createAssistantClient: () => ({ connection: { connect } }),
  useAssistant: () => ({
    composerRef,
    error: chatError,
    isLoading: false,
    messages: chatMessages,
    reset: () => {
      chatMessages = [];
    },
    send,
    session: {},
    stop,
  }),
}));
vi.mock('@ucdavis/caes-ai-assistant-react/ui', () => ({
  AssistantApproval: () => null,
  AssistantComposer: ({
    onSubmitCapture,
    placeholder,
  }: {
    onSubmitCapture: FormEventHandler<HTMLFormElement>;
    placeholder: string;
  }) => (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        send(composerRef.current?.value);
      }}
      onSubmitCapture={onSubmitCapture}
    >
      <textarea
        aria-label="Ask Walter"
        placeholder={placeholder}
        ref={composerRef}
      />
      <button type="submit">Send</button>
    </form>
  ),
}));
vi.mock('@/components/supply-chain/SupplyChainMessages.tsx', () => ({
  SupplyChainMessages: function Chat({
    emptyState,
  }: {
    emptyState: ReactNode;
  }) {
    const [matches, setMatches] = useState<unknown>();
    const [purchases, setPurchases] = useState<unknown>();
    const [comparison, setComparison] = useState<unknown>();
    const [overview, setOverview] = useState<unknown>();
    const Overview = assistant.renderers!['supplier-overview'];
    const Comparison = assistant.renderers!['item-supplier-matches'];
    const PurchaseCard = assistant.renderers!['purchase-line-matches'];
    const Card = assistant.renderers!['supplier-matches'];
    return (
      <>
        {emptyState}
        <button
          onClick={async () => {
            const result = (await assistant
              .clientTools!.find((t) => t.name === 'find_suppliers')!
              .execute({ query: 'fixture' })) as { data: unknown };
            setMatches(result.data);
          }}
        >
          Ask for suppliers
        </button>
        <button
          onClick={async () => {
            const result = (await searchItems()) as { data: unknown };
            setPurchases(result.data);
          }}
        >
          Ask for Ziploc bags
        </button>
        <button
          onClick={async () => {
            const result = (await assistant
              .clientTools!.find((t) => t.name === 'find_item_suppliers')!
              .execute({ query: 'gravel' })) as { data: unknown };
            comparisonToolResult(result);
            setComparison(result.data);
          }}
        >
          Compare gravel suppliers
        </button>
        <button
          onClick={async () => {
            const result = (await showOverview()) as { data?: unknown };
            setOverview(result.data);
          }}
        >
          Ask what else we buy here
        </button>
        {overview !== undefined && <Overview data={overview} props={{}} />}
        {comparison !== undefined && (
          <Comparison data={comparison} props={{}} />
        )}
        {purchases !== undefined && (
          <PurchaseCard
            data={purchases}
            key={(purchases as { query: string }).query}
            props={{}}
          />
        )}
        {matches !== undefined && <Card data={matches} props={{}} />}
      </>
    );
  },
}));

const run = (name: string, args: unknown) =>
  assistant.clientTools!.find((t) => t.name === name)!.execute(args);

const showOverview = () =>
  assistant
    .clientTools!.find((t) => t.name === 'show_supplier_overview')!
    .execute({});

const searchItems = () =>
  assistant
    .clientTools!.find((t) => t.name === 'search_purchase_lines')!
    .execute({ query: 'Ziploc bags' });

const note = (index: number) => {
  const [messages] = connect.mock.lastCall!;
  return JSON.parse(messages[index].parts.at(-1).content.split('sent: ')[1]);
};
const readSelection = () =>
  assistant
    .clientTools!.find((t) => t.name === 'read_current_selection')!
    .execute({});

it('keeps the chat picker mounted while selecting, paging, changing and clearing the active scope', async () => {
  const user = userEvent.setup();
  const supplier = { supplier: 'Fixture Supplies', supplierNumber: '001' };
  const category = {
    amount: 125,
    categoryCode: 'CARDS',
    categoryName: 'Gift cards',
    lineCount: 26,
  };
  vi.mocked(findSuppliers).mockResolvedValue([supplier]);
  vi.mocked(readSummary).mockResolvedValue({
    ...supplier,
    amount: 200,
    categories: [category],
    lineCount: 30,
  });
  vi.mocked(readLines).mockImplementation(async (_number, _category, page) => ({
    lines: [
      {
        ...category,
        itemDescription: 'Private line ' + page,
        poDescription: null,
        sourceRowId: page,
      },
    ],
    page,
    pageSize: 25,
  }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SupplyChainChat />
    </QueryClientProvider>
  );
  await user.click(screen.getByRole('button', { name: 'Ask for suppliers' }));
  await user.click(
    await screen.findByRole('button', { name: 'Fixture Supplies · 001' })
  );
  await user.click(await screen.findByRole('button', { name: /Gift cards/ }));
  expect(await screen.findByText('Private line 1')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Private line 2')).toBeVisible();
  expect(await readSelection()).toEqual({
    ...supplier,
    selectedCategory: category,
  });
  await user.click(
    screen.getByRole('button', { name: 'View all purchase lines' })
  );
  expect(await screen.findByText('Private line 1')).toBeVisible();
  expect(await readSelection()).toMatchObject({ amount: 200, lineCount: 30 });
  await user.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(await readSelection()).toMatchObject({
    status: 'Choose a supplier in Walter.',
  });
  expect(
    screen.getByRole('button', { name: 'Fixture Supplies · 001' })
  ).toBeVisible();
  expect(screen.queryByText('Private line 1')).not.toBeInTheDocument();
});

it('starts a fresh chat after using the supplier picker before the first message', async () => {
  const user = userEvent.setup();
  const supplier = { supplier: 'Amazon', supplierNumber: '007' };
  vi.mocked(findSuppliers).mockResolvedValue([supplier]);
  vi.mocked(readSummary).mockResolvedValue({
    ...supplier,
    amount: 0,
    categories: [],
    lineCount: 0,
  });
  render(<SupplyChainChat />);
  const lookup = screen.getByText('Find a supplier by name or number');
  await user.click(lookup);
  await user.type(
    screen.getByRole('textbox', { name: 'Supplier name or number' }),
    'Amazon'
  );
  await user.click(screen.getByRole('button', { name: 'Find suppliers' }));
  await user.click(await screen.findByRole('button', { name: 'Amazon · 007' }));
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent(/^Amazon$/);
  await user.click(screen.getByRole('button', { name: 'New chat' }));
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent(/^All suppliers$/);
  expect(
    screen.getByText('Find a supplier by name or number').closest('details')
  ).not.toHaveAttribute('open');
  await user.click(screen.getByText('Find a supplier by name or number'));
  expect(
    screen.getByRole('textbox', { name: 'Supplier name or number' })
  ).toHaveValue('');
  expect(
    screen.queryByRole('button', { name: 'Amazon · 007' })
  ).not.toBeInTheDocument();
});

it('shows scoped matching lines, keeps raw descriptions in Walter, and preserves the original scope when paging a past search', async () => {
  const user = userEvent.setup();
  const supplier = { supplier: 'Amazon', supplierNumber: '007' };
  const category = {
    amount: 900,
    categoryCode: 'PACK',
    categoryName: 'Packaging',
    lineCount: 100,
  };
  vi.mocked(findSuppliers).mockResolvedValue([supplier]);
  vi.mocked(readSummary).mockResolvedValue({
    ...supplier,
    ...category,
    categories: [category],
  });
  vi.mocked(readLines).mockResolvedValue({ lines: [], page: 1, pageSize: 25 });
  vi.mocked(searchPurchaseLines).mockImplementation(
    async (_number, _category, _query, page) => ({
      amount: 14,
      lineCount: 7,
      lines: Array.from({ length: page === 1 ? 6 : 1 }, (_, index) => ({
        ...category,
        amount: 2,
        itemDescription: `Private item ${page}.${index + 1}`,
        poDescription: 'Private order',
        sourceRowId: index + 1,
      })),
      page,
      pageSize: 6,
    })
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SupplyChainChat />
    </QueryClientProvider>
  );
  expect(await showOverview()).toEqual({
    status: 'Choose a supplier in Walter.',
  });
  expect(await searchItems()).toMatchObject({
    status: 'Choose a supplier in Walter.',
  });
  await user.click(screen.getByText('Find a supplier by name or number'));
  await user.type(
    screen.getByRole('textbox', { name: 'Supplier name or number' }),
    'Amazon'
  );
  await user.click(screen.getByRole('button', { name: 'Find suppliers' }));
  await user.click(await screen.findByRole('button', { name: 'Amazon · 007' }));
  await user.click(
    await screen.findByRole('button', { name: 'Packaging (PACK)' })
  );
  const first = {
    id: 'user1',
    parts: [{ content: 'Find Amazon', type: 'text' }],
    role: 'user',
  };
  const second = {
    id: 'user2',
    parts: [{ content: 'Search for bags', type: 'text' }],
    role: 'user',
  };
  assistant.client!.connection.connect([second]);
  expect(note(0)).toMatchObject({
    category: { code: 'PACK', name: 'Packaging' },
    supplier: { name: 'Amazon', number: '007' },
  });
  expect(second.parts).toHaveLength(1);
  const toolResult = await searchItems();
  expect(toolResult).toEqual({
    data: {
      ...supplier,
      amount: 14,
      category: { categoryCode: 'PACK', categoryName: 'Packaging' },
      lineCount: 7,
      query: 'Ziploc bags',
    },
    display: {
      kind: 'purchase-line-matches',
      props: {},
      suppressAssistantText: true,
      visibility: 'inline',
    },
  });
  await user.click(screen.getByRole('button', { name: 'Ask for Ziploc bags' }));
  const card = within(
    await screen.findByRole('region', { name: 'Matching purchase lines' })
  );
  expect(await card.findByText('Private item 1.1')).toBeVisible();
  expect(searchPurchaseLines).toHaveBeenCalledTimes(1);
  expect(card.getByText('$14.00')).toHaveTextContent(
    'across 7 matching purchase lines'
  );
  expect(card.queryByText('Private item 1.6')).toBeNull();
  await user.click(card.getByRole('button', { name: /Show all 6 lines/ }));
  expect(card.getByText('Private item 1.6')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Clear selection' }));
  vi.mocked(findSuppliers).mockResolvedValueOnce([
    { supplier: 'Other Supplier', supplierNumber: '008' },
  ]);
  await user.click(screen.getByRole('button', { name: 'Ask for suppliers' }));
  await user.click(
    await screen.findByRole('button', { name: 'Other Supplier · 008' })
  );
  assistant.client!.connection.connect([second]);
  expect(note(0).supplier.number).toBe('007');
  expect(await searchItems()).toMatchObject({
    status: expect.stringContaining('Selection changed'),
  });
  expect(await readSelection()).toMatchObject({
    status: expect.stringContaining('Selection changed'),
  });
  assistant.client!.connection.connect([second, first]);
  expect(note(0).supplier.number).toBe('007');
  expect(note(1)).toMatchObject({
    category: null,
    supplier: { name: 'Other Supplier', number: '008' },
  });
  await user.click(screen.getByRole('button', { name: 'Clear selection' }));
  assistant.client!.connection.connect([
    second,
    first,
    { ...first, id: 'user3' },
  ]);
  expect(note(2)).toMatchObject({ category: null, supplier: null });
  expect(first.parts).toHaveLength(1);
  await user.click(card.getByRole('button', { name: 'Next' }));
  expect(await card.findByText('Private item 2.1')).toBeVisible();
  expect(
    card.getByText(
      'Supplier 007 · Packaging (PACK) · Matching item descriptions or categories'
    )
  ).toBeVisible();
  expect(searchPurchaseLines).toHaveBeenLastCalledWith(
    '007',
    { categoryCode: 'PACK' },
    'Ziploc bags',
    2,
    expect.any(AbortSignal),
    undefined
  );
  const allSuppliers = {
    amount: 28.75,
    categories: [category],
    leaderDifference: null,
    lineCount: 9,
    page: 1,
    pageSize: 10,
    supplierCount: 1,
    suppliers: [{ ...supplier, amount: 28.75, lineCount: 9 }],
  };
  vi.mocked(findItemSuppliers).mockResolvedValue(allSuppliers);
  await user.click(card.getByRole('button', { name: 'Search all suppliers' }));
  const comparison = within(
    await screen.findByRole('region', {
      name: 'Suppliers with matching purchase lines',
    })
  );
  expect(
    comparison.getByText('$28.75', { exact: false, selector: '.supply-total' })
  ).toBeVisible();
  expect(card.getByText('$14.00')).toBeVisible();
  expect(findItemSuppliers).toHaveBeenCalledWith(
    'Ziploc bags',
    { categoryCode: 'PACK' },
    1,
    expect.any(AbortSignal),
    undefined
  );
  const turns = [
    second,
    first,
    { ...first, id: 'user3' },
    { ...first, id: 'next' },
  ];
  assistant.client!.connection.connect(turns);
  expect(note(3)).toMatchObject({
    activeItemQuery: 'Ziploc bags',
    supplier: null,
    viewedComparison: {
      amount: 28.75,
      category: { categoryCode: 'PACK' },
      lineCount: 9,
      query: 'Ziploc bags',
    },
  });
  const compare = assistant.clientTools!.find(
    (tool) => tool.name === 'find_item_suppliers'
  )!;
  expect(
    await act(
      async () => await compare.execute({ mode: 'refine', query: 'freezer' })
    )
  ).toMatchObject({
    data: { category: { categoryCode: 'PACK' }, query: 'Ziploc bags freezer' },
  });
  expect(findItemSuppliers).toHaveBeenLastCalledWith(
    'Ziploc bags freezer',
    { categoryCode: 'PACK' },
    1,
    expect.any(AbortSignal),
    'Ziploc bags'
  );
});

it('shows zero matching lines with their category and skips the purchase table', () => {
  render(<SupplyChainChat />);
  const Card = assistant.renderers!['purchase-line-matches'];
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Card
        data={{
          amount: 0,
          category: { categoryCode: null, categoryName: null },
          lineCount: 0,
          query: 'Ziploc bags',
          supplier: 'Amazon',
          supplierNumber: '007',
        }}
        props={{}}
      />
    </QueryClientProvider>
  );
  const card = within(
    screen.getByRole('region', { name: 'Matching purchase lines' })
  );
  expect(
    card.getByText(
      'Supplier 007 · Uncategorized · Matching item descriptions or categories'
    )
  ).toBeVisible();
  expect(card.getByText('$0.00')).toHaveTextContent(
    'across 0 matching purchase lines'
  );
  expect(card.queryByRole('table')).toBeNull();
  expect(
    card.queryByRole('group', { name: 'Which purchases should count?' })
  ).toBeNull();
  expect(searchPurchaseLines).not.toHaveBeenCalled();
});

it('refines and repeats the active search, and clears the implicit scope on new chat', async () => {
  const user = userEvent.setup();
  const supplier = { supplier: 'Amazon', supplierNumber: '007' };
  vi.mocked(findSuppliers).mockResolvedValue([supplier]);
  vi.mocked(readSummary).mockResolvedValue({
    ...supplier,
    amount: 1,
    categories: [],
    lineCount: 1,
  });
  vi.mocked(searchPurchaseLines).mockResolvedValue({
    amount: 0,
    lineCount: 0,
    lines: [],
    page: 1,
    pageSize: 25,
  });
  chatMessages = ['existing'];
  render(<SupplyChainChat />);
  await user.click(screen.getByRole('button', { name: 'Ask for suppliers' }));
  await user.click(await screen.findByRole('button', { name: 'Amazon · 007' }));

  const messages: unknown[] = [];
  const send = (text: string) => {
    messages.push({
      id: String(messages.length),
      parts: [{ content: text, type: 'text' }],
      role: 'user',
    });
    assistant.client!.connection.connect(messages);
    return note(messages.length - 1);
  };
  const search = (mode: string, query: string) => {
    const tool = assistant.clientTools!.find(
      (t) => t.name === 'search_purchase_lines'
    )!;
    return act(async () => await tool.execute({ mode, query }));
  };
  send('Show me Ziploc bags');
  await user.click(screen.getByRole('button', { name: 'Ask for Ziploc bags' }));
  const original = within(
    await screen.findByRole('region', { name: 'Matching purchase lines' })
  );
  expect(send('Just freezer bags').activeItemQuery).toBe('Ziploc bags');
  expect(await search('refine', 'freezer BAGS')).toMatchObject({
    data: { query: 'Ziploc bags freezer' },
  });
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent('Amazon · “Ziploc bags freezer”');
  expect(
    original.getByRole('heading', { name: 'Searched Amazon for “Ziploc bags”' })
  ).toBeVisible();

  assistant.client!.connection.connect(messages);
  expect(note(1).activeItemQuery).toBe('Ziploc bags');
  expect(send('Run that again').activeItemQuery).toBe('Ziploc bags freezer');
  expect(await search('repeat', '')).toMatchObject({
    data: { query: 'Ziploc bags freezer' },
  });
  send('Start a new search for freezer bags');
  expect(await search('new', 'freezer bags')).toMatchObject({
    data: { query: 'freezer bags' },
  });
  send('Limit these to a longer description');
  expect(await search('refine', 'a'.repeat(95))).toMatchObject({
    status: expect.stringContaining('100 characters'),
  });
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent('Amazon · “freezer bags”');
  expect(
    original.getByRole('heading', { name: 'Searched Amazon for “Ziploc bags”' })
  ).toBeVisible();
  send('Look up tape');
  await search('new', 'tape');
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent('Amazon · “tape”');
  // New chat clears the prior implicit supplier, item and category.
  expect(screen.getByPlaceholderText('Ask a question…')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'New chat' }));
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent(/^All suppliers$/);
  expect(
    screen.queryByRole('button', { name: 'Clear item filter' })
  ).toBeNull();
  messages.length = 0;
  expect(send('Which supplier is selected?')).toEqual({
    category: null,
    supplier: null,
  });
});

const emptyScopeNote =
  '\n\nWalter selection when this message was sent: {"category":null,"supplier":null}';
it.each(['Find Amazon', 'Quoting the scope marker' + emptyScopeNote])(
  'preserves user text %j on snapshots and sends one app scope on replay',
  async (userText) => {
    render(<SupplyChainChat />);
    const original = {
      id: 'u1',
      parts: [{ content: userText, type: 'text' }],
      role: 'user',
    };
    const reply = {
      content: 'Choose a supplier.',
      id: 'a1',
      role: 'assistant',
    };
    connect.mockImplementationOnce(async function* (messages) {
      const content = messages[0].parts
        .map((part: { content: string }) => part.content)
        .join('');
      yield {
        messages: [{ content, id: 'u1', role: 'user' }, reply],
        type: 'MESSAGES_SNAPSHOT',
      };
    });
    const connection = assistant.client!.connection;
    const snapshots = [];
    for await (const event of connection.connect([original])) {
      snapshots.push(event);
    }
    expect(snapshots).toEqual([
      {
        messages: [{ content: userText, id: 'u1', role: 'user' }, reply],
        type: 'MESSAGES_SNAPSHOT',
      },
    ]);
    const [sent] = connect.mock.lastCall!;
    const echo = sent[0].parts
      .map((part: { content: string }) => part.content)
      .join('');
    expect(echo).toBe(userText + emptyScopeNote);
    connection.connect([
      { ...original, parts: [{ content: echo, type: 'text' }] },
    ]);
    expect(connect.mock.lastCall![0]).toEqual(sent);
  }
);

it('compares an unrelated product, explores a supplier on another page, and keeps later overview cards tied to that supplier', async () => {
  const user = userEvent.setup();
  const amazon = { supplier: 'Amazon', supplierNumber: 'A' };
  const first = {
    amount: 61.25,
    lineCount: 2,
    supplier: 'Hill Quarry',
    supplierNumber: '1',
  };
  const second = {
    amount: 10,
    lineCount: 1,
    supplier: 'River Quarry',
    supplierNumber: '2',
  };
  const third = {
    amount: -1,
    lineCount: 1,
    supplier: 'West Quarry',
    supplierNumber: '3',
  };
  const soil = {
    amount: 70.25,
    categoryCode: 'SOIL',
    categoryName: 'Soil',
    lineCount: 4,
  };
  const packaging = {
    amount: 1,
    categoryCode: 'PACK',
    categoryName: 'Packaging',
    lineCount: 1,
  };
  const all = {
    amount: 70.25,
    categories: [soil],
    leaderDifference: 51.25,
    lineCount: 4,
    page: 1,
    pageSize: 2,
    supplierCount: 3,
    suppliers: [first, second],
  };
  vi.mocked(findItemSuppliers).mockImplementation(
    async (_query, category, page) => ({
      ...all,
      leaderDifference: category ? 50.25 : 51.25,
      page: page ?? 1,
      suppliers:
        page === 2
          ? [third]
          : [
              {
                ...first,
                exampleItemDescription: 'Private scoop',
                examplePoDescription: 'Private gravel order',
              },
              {
                ...second,
                exampleCategoryName: 'Private aggregate category',
                exampleItemDescription: 'Private minerals',
              },
            ],
    })
  );
  vi.mocked(findSuppliers).mockResolvedValue([amazon]);
  vi.mocked(readSummary).mockResolvedValue({
    ...amazon,
    amount: 1,
    categories: [packaging],
    lineCount: 1,
  });
  vi.mocked(readLines).mockResolvedValue({ lines: [], page: 1, pageSize: 25 });
  vi.mocked(searchPurchaseLines).mockResolvedValue({
    amount: -1,
    lineCount: 1,
    lines: [
      {
        ...soil,
        amount: -1,
        itemDescription: 'Private gravel sample',
        poDescription: 'Private PO',
        sourceRowId: 9,
      },
    ],
    page: 1,
    pageSize: 25,
  });
  render(<SupplyChainChat />);
  await user.click(screen.getByRole('button', { name: 'Ask for suppliers' }));
  await user.click(await screen.findByRole('button', { name: 'Amazon · A' }));
  await user.click(
    await screen.findByRole('button', { name: 'Packaging (PACK)' })
  );
  await act(async () =>
    assistant
      .clientTools!.find((t) => t.name === 'search_purchase_lines')!
      .execute({ query: 'Ziploc freezer bags' })
  );
  await user.click(
    screen.getByRole('button', { name: 'Compare gravel suppliers' })
  );
  const card = within(
    await screen.findByRole('region', {
      name: 'Suppliers with matching purchase lines',
    })
  );
  expect(findItemSuppliers).toHaveBeenCalledWith(
    'gravel',
    undefined,
    1,
    expect.any(AbortSignal),
    undefined
  );
  expect(
    card.queryByRole('group', { name: 'Which purchases should count?' })
  ).toBeNull();
  expect(JSON.stringify(comparisonToolResult.mock.lastCall)).not.toContain(
    'Private'
  );
  expect(await card.findByText('Example item: Private scoop')).toBeVisible();
  expect(
    card.queryByText('Matched purchase order: Private gravel order')
  ).toBeNull();
  expect(
    card.getByText('Matched category: Private aggregate category')
  ).toBeVisible();
  expect(card.getByText('Showing suppliers 1–2 of 3.')).toBeVisible();
  expect(card.getByText('$51.25')).toBeVisible();
  await user.selectOptions(card.getByRole('combobox'), '0');
  expect(await card.findByText('$50.25')).toBeVisible();
  await user.click(card.getByRole('button', { name: 'Next suppliers' }));
  expect(await card.findByText('3. West Quarry')).toBeVisible();
  await user.click(
    card.getByRole('button', { name: 'Show matching lines for West Quarry' })
  );
  expect(await card.findByText('Private gravel sample')).toBeVisible();
  expect(searchPurchaseLines).toHaveBeenLastCalledWith(
    '3',
    { categoryCode: 'SOIL' },
    'gravel',
    1,
    expect.any(AbortSignal),
    undefined
  );
  const message = {
    id: '1',
    parts: [{ content: 'How much more?', type: 'text' }],
    role: 'user',
  };
  assistant.client!.connection.connect([message]);
  const comparison = note(0);
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent('All suppliers · “gravel” · Soil (SOIL)');
  expect(comparison).toMatchObject({
    activeItemQuery: 'gravel',
    category: null,
    supplier: null,
    viewedComparison: {
      category: { categoryCode: 'SOIL' },
      leaderDifference: 50.25,
      leaders: [first, second],
      query: 'gravel',
    },
  });
  expect(JSON.stringify(comparison)).not.toContain('Private');
  const west = { supplier: 'West Quarry', supplierNumber: '3' };
  vi.mocked(readSummary).mockResolvedValue({
    ...west,
    amount: 905,
    categories: [packaging, soil],
    lineCount: 32,
  });
  await user.click(
    card.getByRole('button', { name: 'Explore supplier West Quarry' })
  );
  const rowOverview = within(
    await card.findByRole('region', { name: 'Supplier summary' })
  );
  expect(
    rowOverview.getByRole('heading', { name: 'All purchases from West Quarry' })
  ).toBeVisible();
  expect(rowOverview.getByText('$905.00')).toBeVisible();
  expect(card.queryByText('Private gravel sample')).toBeNull();
  await user.click(
    card.getByRole('button', {
      name: 'Close supplier overview for West Quarry',
    })
  );
  expect(card.queryByRole('region', { name: 'Supplier summary' })).toBeNull();
  expect(
    screen.getByRole('status', { name: 'Current search' })
  ).toHaveTextContent('All suppliers · “gravel” · Soil (SOIL)');
  await user.click(
    card.getByRole('button', { name: 'Explore supplier West Quarry' })
  );
  const turns = [message];
  function sendTurn(text: string) {
    turns.push({
      ...message,
      id: String(turns.length + 1),
      parts: [{ content: text, type: 'text' }],
    });
    assistant.client!.connection.connect(turns);
    return note(turns.length - 1);
  }
  const westScope = {
    category: null,
    supplier: { name: 'West Quarry', number: '3' },
  };
  expect(sendTurn('How much was that?')).toMatchObject(westScope);
  expect(note(0)).toEqual(comparison);
  await user.click(
    await card.findByRole('button', { name: 'Packaging (PACK)' })
  );
  expect(sendTurn('Find Ziploc bags').category).toEqual({
    code: 'PACK',
    name: 'Packaging',
  });
  await act(async () => await searchItems());
  expect(sendTurn('What else do we buy here?').activeItemQuery).toBe(
    'Ziploc bags'
  );
  expect(await act(async () => await showOverview())).toEqual({
    data: west,
    display: {
      kind: 'supplier-overview',
      props: {},
      suppressAssistantText: true,
      visibility: 'inline',
    },
  });
  sendTurn('Show the overview again');
  await user.click(
    screen.getByRole('button', { name: 'Ask what else we buy here' })
  );
  const history = within(
    await screen.findByRole('region', { name: 'Supplier summary' })
  );
  expect(
    history.getByRole('table', { name: 'Categories ranked by net spend' })
  ).toBeVisible();
  expect(sendTurn('How much did those cost?')).toMatchObject(westScope);
  await user.click(
    history.getByRole('button', { name: 'View all purchase lines' })
  );
  await user.click(screen.getByRole('button', { name: 'Amazon · A' }));
  await user.click(await history.findByRole('button', { name: 'Next' }));
  expect(readLines).toHaveBeenLastCalledWith(
    '3',
    undefined,
    2,
    expect.any(AbortSignal)
  );
  expect(sendTurn('What supplier is selected?').supplier.number).toBe('A');
  expect(
    history.getByRole('heading', { name: 'All purchases from West Quarry' })
  ).toBeVisible();
  await user.click(history.getByRole('button', { name: 'Packaging (PACK)' }));
  expect(readLines).toHaveBeenLastCalledWith(
    '3',
    packaging,
    1,
    expect.any(AbortSignal)
  );
  expect(sendTurn('And how much was that?')).toMatchObject({
    ...westScope,
    category: { code: 'PACK', name: 'Packaging' },
  });
});

it('resolves the named supplier on the first turn, retains its filter and never searches all suppliers on ambiguity', async () => {
  const supplier = { supplier: 'Fixture Supply Inc.', supplierNumber: '042' };
  vi.mocked(resolveProductSupplier).mockResolvedValue({
    choices: [],
    match: supplier,
  });
  vi.mocked(searchPurchaseLines).mockResolvedValue({
    amount: 10,
    lineCount: 2,
    lines: [],
    page: 1,
    pageSize: 25,
  });
  render(<SupplyChainChat />);
  const turns: unknown[] = [];
  function send(question: string) {
    turns.push({
      id: String(turns.length),
      parts: [{ content: question, type: 'text' }],
      role: 'user',
    });
    assistant.client!.connection.connect(turns);
  }
  send('gloves from Fixture Supply');
  expect(
    await run('find_item_suppliers', { mode: 'new', query: 'gloves' })
  ).toHaveProperty('status');
  expect(
    await run('inspect_product_evidence', {
      alternatives: [],
      query: 'gloves',
      scope: 'all',
    })
  ).toMatchObject({
    data: { status: expect.stringContaining('search_purchase_lines') },
  });
  await act(async () => {
    expect(
      await run('search_purchase_lines', {
        mode: 'new',
        query: 'gloves',
        supplier: 'Fixture Supply Cloud Services',
      })
    ).toMatchObject({
      data: { ...supplier, lineCount: 2, query: 'gloves' },
      display: { kind: 'purchase-line-matches' },
    });
  });
  expect(resolveProductSupplier).toHaveBeenCalledWith(
    'Fixture Supply',
    'gloves',
    undefined
  );
  send('Just nitrile');
  expect(note(1)).toMatchObject({
    activeItemQuery: 'gloves',
    supplier: { number: '042' },
  });
  await act(async () => {
    expect(
      await run('search_purchase_lines', { mode: 'refine', query: 'nitrile' })
    ).toMatchObject({
      data: { ...supplier, baseQuery: 'gloves', query: 'gloves nitrile' },
    });
  });
  send('Pipettes from Similar Name');
  vi.mocked(resolveProductSupplier).mockResolvedValue({
    choices: [supplier, { supplier: 'Another fixture', supplierNumber: '007' }],
    match: null,
  });
  expect(
    await run('search_purchase_lines', { mode: 'new', query: 'pipettes' })
  ).toMatchObject({ status: expect.stringContaining('Another fixture (007)') });
  vi.mocked(resolveProductSupplier).mockResolvedValue({
    choices: [],
    match: null,
  });
  expect(
    await run('search_purchase_lines', { mode: 'new', query: 'pipettes' })
  ).toMatchObject({ status: expect.stringContaining('No supplier found') });
  vi.mocked(resolveProductSupplier).mockResolvedValue({
    choices: Array(20).fill(supplier),
    match: null,
  });
  expect(
    await run('search_purchase_lines', { mode: 'new', query: 'pipettes' })
  ).toMatchObject({ status: expect.stringContaining('more specific name') });
  expect(findItemSuppliers).not.toHaveBeenCalled();
  expect(searchPurchaseLines).toHaveBeenCalledTimes(2);
});

it.each(['composer', 'suggestion'])(
  'releases a failed continuation before a new %s question',
  async (entry) => {
    const user = userEvent.setup();
    const view = render(<SupplyChainChat />);
    const submit = async () => {
      if (entry === 'composer') {
        const input = screen.getByRole('textbox', { name: 'Ask Walter' });
        await user.clear(input);
        await user.type(input, 'Another question');
        await user.click(screen.getByRole('button', { name: 'Send' }));
      } else {
        await user.click(screen.getByRole('button', { name: 'Find Amazon' }));
      }
    };
    await submit();
    expect(send).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();
    chatError = new Error('Stream response body read failed');
    view.rerender(<SupplyChainChat />);
    expect(screen.getByRole('alert')).toHaveTextContent('You can ask again');
    expect(stop).not.toHaveBeenCalled();
    await submit();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(stop.mock.invocationCallOrder[0]).toBeLessThan(
      send.mock.invocationCallOrder[1]
    );
    chatError = new Error('This request requires approval.');
    view.rerender(<SupplyChainChat />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This request requires approval.'
    );
  }
);

it.each([502, 503, 504])(
  'explains how to continue after HTTP %i interrupts a reply',
  (status) => {
    chatError = new Error('HTTP error! status: ' + status + ' ');
    const view = render(<SupplyChainChat />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The reply was interrupted.'
    );
    chatError = new Error('HTTP error! status: 403 Forbidden');
    view.rerender(<SupplyChainChat />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'HTTP error! status: 403 Forbidden'
    );
  }
);
