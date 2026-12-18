import { userEvent } from '@testing-library/user-event';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type {
  AssistantMessage,
  AssistantMessagePart,
} from '@ucdavis/caes-ai-assistant-react';
import { SupplyChainMessages } from '@/components/supply-chain/SupplyChainMessages.tsx';

import { InlinePurchaseCalculation } from '@/components/supply-chain/PurchaseCalculation.tsx';

let messages: AssistantMessage[] = [];
let isLoading = true;
const renderers = {
  'purchase-calculation': InlinePurchaseCalculation,
  'reviewed-products': () => <button>View purchases</button>,
};
vi.mock('@ucdavis/caes-ai-assistant-react', () => ({
  useAssistant: () => ({
    isLoading,
    messages,
    renderers,
    session: {
      tools: [
        {
          name: 'show_reviewed_products',
          presentation: { label: 'Reviewed purchases' },
        },
      ],
    },
  }),
}));
afterEach(() => {
  cleanup();
  messages = [];
  isLoading = true;
});

const question: AssistantMessage = {
  id: 'q',
  parts: [{ content: 'Who supplies gravel?', type: 'text' }],
  role: 'user',
};
function assistant(
  id: string,
  ...parts: AssistantMessagePart[]
): AssistantMessage {
  return { id, parts, role: 'assistant' };
}

it('keeps the answer mounted from the first wait through hidden evidence, the next tool and its final card', async () => {
  const transcript = <SupplyChainMessages emptyState="Start a search" />;
  messages = [question];
  const view = render(transcript);
  // Renders must read each new SDK snapshot, including changes to loading without new messages.
  function refresh() {
    view.rerender(<SupplyChainMessages emptyState="Start a search" />);
  }
  const answer = screen.getByText('Assistant').closest('article')!;
  expect(within(answer).getByText('Working…')).toBeVisible();
  const preface = {
    content: 'I’ll check the purchase descriptions.',
    type: 'text',
  } as const;
  const inspect = {
    id: 'call-1',
    name: 'inspect_product_evidence',
    state: 'input-streaming',
    type: 'tool-call',
  } as const;
  messages = [question, assistant('a1', preface, inspect)];
  refresh();
  expect(within(answer).getByText(preface.content)).toBeVisible();
  const inspectRow = within(answer).getByText('Check purchase descriptions');
  expect(inspectRow).toHaveTextContent('Working…');
  const checked = assistant('a1', preface, {
    ...inspect,
    output: {
      data: { privateEvidence: 'private candidate descriptions' },
      display: { kind: 'product-evidence', props: {}, visibility: 'hidden' },
    },
    state: 'complete',
  });
  messages = [question, checked];
  refresh();
  expect(inspectRow).toHaveTextContent('Done');
  expect(within(answer).queryByText(/private candidate/)).toBeNull();
  const show = {
    id: 'call-2',
    name: 'show_reviewed_products',
    state: 'input-streaming',
    type: 'tool-call',
  } as const;
  messages = [question, checked, assistant('a2', show)];
  refresh();
  expect(inspectRow).toBeVisible();
  expect(within(answer).getByText('Reviewed purchases')).toHaveTextContent(
    'Working…'
  );
  const shown = assistant('a2', {
    ...show,
    output: {
      data: {},
      display: {
        kind: 'reviewed-products',
        props: {},
        suppressAssistantText: true,
        visibility: 'inline',
      },
    },
    state: 'complete',
  });
  messages = [
    question,
    checked,
    shown,
    assistant('a3', { content: 'A duplicate card summary.', type: 'text' }),
  ];
  isLoading = false;
  refresh();
  const cardButton = within(answer).getByRole('button');
  expect(cardButton).toBeVisible();
  expect(within(answer).queryByText('A duplicate card summary.')).toBeNull();
  const history = within(answer).getByText('Search steps');
  expect(history.closest('details')).not.toHaveAttribute('open');
  expect(within(answer).getByText(preface.content)).not.toBeVisible();
  expect(within(answer).queryByText('Reviewed purchases')).toBeNull();
  await userEvent.click(history);
  expect(within(answer).getByText('Check purchase descriptions')).toBeVisible();
  expect(within(answer).getByText(preface.content)).toBeVisible();
  expect(cardButton).toBeVisible();
  messages = [
    ...messages,
    { ...question, id: 'q2' },
    assistant('a4', { content: 'Another answer.', type: 'text' }),
  ];
  refresh();
  expect(cardButton).toBeVisible();
  expect(screen.getByText('Another answer.')).toBeVisible();
  messages = [];
  refresh();
  expect(screen.getByText('Start a search')).toBeVisible();
  expect(cardButton).not.toBeInTheDocument();
});

it('keeps the written explanation alongside a card that asks for one', () => {
  messages = [
    question,
    assistant('analysis', {
      id: 'analysis-call',
      name: 'analyze_supplier',
      output: {
        data: {},
        display: {
          kind: 'reviewed-products',
          props: {},
          suppressAssistantText: false,
          visibility: 'inline',
        },
      },
      state: 'complete',
      type: 'tool-call',
    }),
    assistant('explanation', {
      content: 'Source row **42** records the purchase.',
      type: 'text',
    }),
  ];
  isLoading = false;
  render(<SupplyChainMessages emptyState="Start a search" />);
  expect(screen.getByRole('button', { name: 'View purchases' })).toBeVisible();
  expect(screen.getByText('42', { selector: 'strong' })).toBeVisible();
});

it('moves the initial lookup into search steps when the buyer requested a calculation', () => {
  const card = {
    output: {
      data: {},
      display: {
        kind: 'reviewed-products',
        props: {},
        suppressAssistantText: true,
        visibility: 'inline',
      },
    },
    state: 'complete',
    type: 'tool-call',
  } as const;
  messages = [
    question,
    assistant('lookup', {
      ...card,
      id: 'search',
      name: 'search_purchase_lines',
    }),
    assistant('calc', {
      ...card,
      id: 'calculate',
      name: 'calculate_purchases',
    }),
  ];
  isLoading = false;
  render(<SupplyChainMessages emptyState="Start a search" />);
  expect(
    screen.getByRole('region', { name: 'calculate purchases' })
  ).toBeVisible();
  expect(
    within(screen.getByText('Search steps').closest('details')!).getByText(
      'View purchases'
    )
  ).not.toBeVisible();
});

type ToolCall = Extract<AssistantMessagePart, { type: 'tool-call' }>;

const calculation = (id: string, label: string, ranked: boolean): ToolCall => ({
  id,
  name: 'calculate_purchases',
  output: {
    data: {
      amount: 270,
      calculation: 'total',
      groups: [],
      label,
      lineCount: 4,
      lines: [],
      orderBy: 'amount',
      resultId: id,
      ...(ranked && {
        suppliers: [
          {
            amount: 210,
            lineCount: 2,
            supplier: 'Supplier A',
            supplierNumber: '01',
          },
          {
            amount: 40,
            lineCount: 1,
            supplier: 'Supplier B',
            supplierNumber: '02',
          },
        ],
      }),
    },
    display: {
      kind: 'purchase-calculation',
      props: {},
      suppressAssistantText: !ranked,
      visibility: 'inline',
    },
  },
  state: 'complete',
  type: 'tool-call',
});

it('shows the final written answer with one-click access to earlier and ranked supplier figures', async () => {
  messages = [
    question,
    assistant('first', calculation('total', 'All purchases', false)),
    assistant('second', calculation('rank', 'Ranked purchases', true)),
  ];
  const view = render(<SupplyChainMessages emptyState="Start a search" />);
  const earlier = screen.getByText('All purchases');
  const ranking = screen.getByText('Ranked purchases');
  expect(earlier).toBeVisible();
  expect(ranking).toBeVisible();

  // The final calculation supplies the answer if the stream stops before prose arrives.
  isLoading = false;
  view.rerender(<SupplyChainMessages emptyState="Start a search" />);
  expect(earlier).not.toBeVisible();
  expect(ranking).toBeVisible();

  messages = [
    ...messages,
    assistant('answer', {
      content: 'Supplier A accounts for $210 of the $270 total.',
      type: 'text',
    }),
  ];
  view.rerender(<SupplyChainMessages emptyState="Start a search" />);
  expect(screen.getByText(/accounts for/)).toBeVisible();
  expect(screen.getByText('Ranked purchases')).not.toBeVisible();
  await userEvent.click(screen.getByText('View supporting figures'));
  expect(screen.getByText('All purchases')).toBeVisible();
  const card = screen.getByText('Ranked purchases').closest('section')!;
  expect(within(card).getByText(/\$270.00 net/)).toHaveTextContent(
    'across 4 purchase lines'
  );
  const table = within(card).getByRole('table', {
    name: 'Top 2 suppliers by net spend',
  });
  expect(
    within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent)
  ).toEqual(['Supplier A2$210.00', 'Supplier B1$40.00']);
});
