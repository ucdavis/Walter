import { purchaseCalculationTool } from './purchaseCalculationTool.ts';
import { InlinePurchaseCalculation } from './PurchaseCalculation.tsx';
import { matchedCategoriesTool } from './matchedCategoryTool.ts';
import {
  AssistantProvider,
  createAssistantClient,
  type AssistantSession,
  type AssistantClientTool,
  useAssistant,
} from '@ucdavis/caes-ai-assistant-react';
import {
  AssistantApproval,
  AssistantComposer,
} from '@ucdavis/caes-ai-assistant-react/ui';
import { SupplyChainMessages } from './SupplyChainMessages.tsx';
import '@ucdavis/caes-ai-assistant-react/theme.css';
import '@/components/supply-chain/supply-chain.css';
import { fetchJson } from '@/lib/api.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';
import { canAccessSupplyChain } from '@/shared/auth/roleAccess.ts';
import {
  InlineSupplierMatches,
  InlineSupplierOverview,
  SupplierPicker,
} from '@/components/supply-chain/Explorer.tsx';
import {
  InlinePurchaseMatches,
  type MatchedScope,
} from './PurchaseMatches.tsx';
import {
  findSuppliers,
  readSummary,
  resolveProductSupplier,
} from '@/queries/supplyChain.ts';
import { ChatBubbleLeftRightIcon } from '@heroicons/react/24/outline';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  categoryLabel,
  comparisonSummary,
  supplierTotals,
  type ViewedComparison,
  SelectionContext,
  type Selection,
} from './selection.ts';
import { scopedAssistantClient } from './scopedAssistantClient.ts';
import {
  InlineReviewedProducts,
  ProductReviewContext,
} from './ReviewedProducts.tsx';
import { productReviewTools, type ReviewedProduct } from './productReview.ts';
import {
  InlineSupplierAnalysis,
  InlineRecordedCommodities,
  supplierAnalysisTool,
} from './SupplierAnalysis.tsx';
import { InlineMatchedCategories } from './MatchedCategories.tsx';
import { InlineItemSuppliers } from './ItemSuppliers.tsx';
import {
  itemSupplierFirstPage,
  purchaseSearchPage,
  supplierSummary,
} from './purchaseSearchPage.ts';
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from '@tanstack/react-query';
import { Navigate } from '@tanstack/react-router';

function createSession() {
  return fetchJson<AssistantSession>('/api/supply-chain/session', {
    method: 'POST',
  });
}

function ChatPanel({
  comparison,
  itemFilter,
  resetChat,
  resultLabel,
}: {
  comparison?: ViewedComparison;
  itemFilter?: string;
  resetChat: () => void;
  resultLabel?: string;
}) {
  const { selection } = useContext(SelectionContext)!;
  const {
    composerRef,
    ensureSession,
    error,
    isLoading,
    messages,
    reset,
    send,
    session,
    sessionError,
    sessionLoading,
    stop,
  } = useAssistant();
  const panel = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const follow = useRef(false);

  useLayoutEffect(() => {
    const navigation = document.querySelector('header');
    if (!navigation || navigation === header.current || !panel.current) {
      return;
    }
    const updateOffset = () =>
      panel.current?.style.setProperty(
        '--supply-navigation-height',
        navigation.offsetHeight + 'px'
      );
    updateOffset();
    const observer = new ResizeObserver(updateOffset);
    observer.observe(navigation);
    return () => observer.disconnect();
  }, [session]);

  useEffect(() => {
    const pause = () => {
      follow.current = false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (
        [
          'PageUp',
          'PageDown',
          'Home',
          'End',
          'ArrowUp',
          'ArrowDown',
          ' ',
          'Tab',
        ].includes(event.key)
      ) {
        pause();
      }
    };
    window.addEventListener('wheel', pause, { passive: true });
    window.addEventListener('touchmove', pause, { passive: true });
    window.addEventListener('pointerdown', pause);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('wheel', pause);
      window.removeEventListener('touchmove', pause);
      window.removeEventListener('pointerdown', pause);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useLayoutEffect(() => {
    if (!follow.current || !panel.current || !header.current) {
      return;
    }
    const questions = panel.current.querySelectorAll(
      '[data-caes-ai-slot="message"][data-role="user"]'
    );
    const question = questions.item(questions.length - 1);
    const anchor = question?.nextElementSibling ?? question;
    if (!anchor) {
      return;
    }
    const chat = panel.current;
    const toolbar = header.current;
    const composer = chat.querySelector('[data-caes-ai-slot="composer"]');
    function revealAnswer() {
      if (!follow.current) {
        return;
      }
      const { bottom, top } = anchor.getBoundingClientRect();
      const navigationHeight =
        Number.parseFloat(getComputedStyle(toolbar).top) || 0;
      const visibleTop = navigationHeight + toolbar.offsetHeight + 12;
      const visibleBottom = Math.min(
        window.innerHeight,
        composer?.getBoundingClientRect().top ?? window.innerHeight
      );
      // Keep short exchanges together. A tall reply starts below the sticky header.
      if (
        Math.abs(top - visibleTop) > 4 &&
        (top < visibleTop || bottom > visibleBottom)
      ) {
        window.scrollBy({ behavior: 'instant', top: top - visibleTop });
      }
    }
    revealAnswer();
    // A tool can replace a short loading message with a table in the same article.
    const observer = new ResizeObserver(revealAnswer);
    observer.observe(anchor);
    return () => observer.disconnect();
  }, [messages, isLoading]);

  function prepareQuestion() {
    // An interrupted tool continuation can still block new messages after loading ends.
    if (error && !isLoading) {
      stop();
    }
    follow.current = true;
  }
  function ask(question: string) {
    prepareQuestion();
    void send(question);
  }
  function newChat() {
    follow.current = false;
    reset();
    resetChat();
    requestAnimationFrame(() => composerRef.current?.focus());
  }
  const category = selection?.category ?? comparison?.category;
  const scope = [
    selection?.supplier.supplier ?? 'All suppliers',
    itemFilter && '“' + itemFilter + '”',
    category && categoryLabel(category),
  ]
    .filter(Boolean)
    .join(' · ');
  const suggestion = selection
    ? 'Show me orders with Ziploc bags'
    : 'Find Amazon';
  if (!session) {
    if (sessionError && !sessionLoading) {
      return (
        <div className="space-y-3">
          <p role="alert">Couldn’t connect to supply chain chat.</p>
          <button
            className="btn btn-outline"
            onClick={() => void ensureSession().catch(() => undefined)}
            type="button"
          >
            Try again
          </button>
        </div>
      );
    }
    return <p role="status">Connecting to CAES AI…</p>;
  }

  return (
    <div
      className="caes-ai-assistant caes-ai-assistant--inline supply-chain-chat"
      data-layout="inline"
      ref={panel}
    >
      <header className="caes-ai-assistant__header" ref={header}>
        <div className="supply-chat-context">
          <strong>
            CAES AI <span>{isLoading ? 'Working…' : 'Ready'}</span>
          </strong>
          <p aria-label="Current search" role="status">
            {resultLabel ?? scope}
          </p>
        </div>
        <button onClick={newChat} type="button">
          New chat
        </button>
      </header>
      <SupplyChainMessages
        emptyState={
          <div className="supply-welcome">
            <ChatBubbleLeftRightIcon aria-hidden="true" />
            <div>
              <h2>
                {selection
                  ? 'Explore this supplier’s purchases'
                  : 'What would you like to look up?'}
              </h2>
              <p>
                {selection
                  ? 'Search item descriptions or ask for spend by category.'
                  : 'Find a supplier by name or compare suppliers for an item.'}
              </p>
              <button
                className="mr-4"
                onClick={() => ask('Who do we buy gravel from?')}
                type="button"
              >
                Who do we buy gravel from?
              </button>
              <button onClick={() => ask(suggestion)} type="button">
                {suggestion}
              </button>
            </div>
          </div>
        }
      />
      <AssistantApproval />
      {error && (
        <p className="caes-ai-assistant__error" role="alert">
          {/^http error! status: 50[2-4]\b|network|failed to fetch|load failed|error in input stream|stream response body read failed|(?:stream|connection).*(?:closed|reset|interrupted|ended|terminated)/i.test(
            error.message
          )
            ? 'The reply was interrupted. You can ask again or continue with another question.'
            : error.message}
        </p>
      )}
      {sessionError && (
        <p className="caes-ai-assistant__error" role="alert">
          Assistant unavailable.
        </p>
      )}
      <AssistantComposer
        onSubmitCapture={() => {
          if (composerRef.current?.value.trim()) {
            prepareQuestion();
          }
        }}
        placeholder="Ask a question…"
      />
    </div>
  );
}

export function SupplyChainChat() {
  const user = useUser();
  if (!canAccessSupplyChain(user.roles)) {
    return <Navigate replace to="/" />;
  }
  return <SupplyChainSession key={user.id} />;
}

const renderers = {
  'item-supplier-matches': InlineItemSuppliers,
  'matched-categories': InlineMatchedCategories,
  'purchase-calculation': InlinePurchaseCalculation,
  'purchase-line-matches': InlinePurchaseMatches,
  'reviewed-products': InlineReviewedProducts,
  'supplier-analysis': InlineSupplierAnalysis,
  'supplier-commodities': InlineRecordedCommodities,
  'supplier-matches': InlineSupplierMatches,
  'supplier-overview': InlineSupplierOverview,
};

function SupplyChainSession() {
  // Purchase descriptions stay in a cache scoped to this user's visit.
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <SupplyChainWorkspace />
    </QueryClientProvider>
  );
}

function SupplyChainWorkspace() {
  const queryClient = useQueryClient();
  const [reviews] = useState(() => new Map<string, ReviewedProduct>());
  const [selection, setSelection] = useState<Selection>();
  const [comparison, setComparison] = useState<ViewedComparison>();
  const [pickerVersion, setPickerVersion] = useState(0);
  const [itemFilter, setItemFilter] = useState<string>();
  const [resultLabel, setResultLabel] = useState<string>();
  const [client] = useState(() =>
    scopedAssistantClient(
      createAssistantClient({ createSession }),
      setItemFilter,
      setComparison,
      setSelection,
      setResultLabel
    )
  );
  const selectionContext = useMemo(
    () => ({
      beginComparison: client.beginComparison,
      focusCategory: client.focusCategory,
      restoreReview: client.restoreReview,
      resultScope: client.resultScope,
      select: client.select,
      selection,
    }),
    [client, selection]
  );
  const tools = useMemo<AssistantClientTool[]>(
    () => [
      purchaseCalculationTool(client),
      matchedCategoriesTool(client, reviews),
      supplierAnalysisTool(client),
      ...productReviewTools(client, reviews),
      {
        async execute(args) {
          const matches = await findSuppliers(
            (args as { query: string }).query
          );
          return {
            data: matches,
            display: {
              kind: 'supplier-matches',
              props: {},
              suppressAssistantText: true,
              visibility: 'inline',
            },
          };
        },
        name: 'find_suppliers',
      },
      {
        async execute(args) {
          const scope = client.comparisonScope(args);
          if ('status' in scope) {
            return scope;
          }
          const { baseQuery, category, query } = scope;
          const complete = client.beginComparison('chat');
          const result = await queryClient.fetchQuery(
            itemSupplierFirstPage(query, category, baseQuery)
          );
          if (
            !complete(
              comparisonSummary(
                query,
                result,
                result.suppliers.slice(0, 2),
                category,
                baseQuery
              )
            )
          ) {
            return { status: 'Another search replaced this comparison.' };
          }
          return {
            data: {
              ...(baseQuery && { baseQuery }),
              amount: result.amount,
              leaderDifference: result.leaderDifference,
              lineCount: result.lineCount,
              page: result.page,
              pageSize: result.pageSize,
              query,
              ...(category && {
                category: {
                  categoryCode: category.categoryCode,
                  categoryName: category.categoryName,
                },
              }),
              supplierCount: result.supplierCount,
              suppliers: result.suppliers.map(supplierTotals),
            },
            display: {
              kind: 'item-supplier-matches',
              props: {},
              suppressAssistantText: true,
              visibility: 'inline',
            },
          };
        },
        name: 'find_item_suppliers',
      },
      {
        async execute(args) {
          const search = client.startItemSearch(args);
          if ('status' in search) {
            return search;
          }
          const { baseQuery, query, supplierName } = search;
          let active = search.selection;
          if (supplierName) {
            const { choices, match } = await resolveProductSupplier(
              supplierName,
              query,
              baseQuery
            );
            if (!search.isCurrent()) {
              return { status: 'A newer search replaced this request.' };
            }
            if (!match) {
              if (!choices.length) {
                return {
                  status: `No supplier found for “${supplierName}”. Ask for its name or number.`,
                };
              }
              if (choices.length >= 20) {
                return {
                  status: `At least 20 suppliers have names similar to “${supplierName}”. Ask for a more specific name or supplier number to search for “${query}”.`,
                };
              }
              const names = choices
                .map((s) => `${s.supplier} (${s.supplierNumber})`)
                .join(', ');
              return {
                status: `For “${query}”, ask which supplier the buyer means: ${names}. Retry search_purchase_lines with the chosen number and the product.`,
              };
            }
            if (active?.supplier.supplierNumber !== match.supplierNumber) {
              active = { pickerId: 'chat-purchase-lines', supplier: match };
            }
          }
          if (!active) {
            return { status: 'Ask for the supplier name or number.' };
          }
          const result = await queryClient.fetchQuery(
            purchaseSearchPage(
              active.supplier.supplierNumber,
              active.category,
              query,
              1,
              baseQuery
            )
          );
          const { amount, lineCount } = result;
          if (!search.complete(active, { amount, lineCount })) {
            return {
              status:
                'The search changed before the results arrived. Use the current selection and item filter.',
            };
          }
          // Historical result cards keep their search scope. Only totals and scope enter chat history.
          const data: MatchedScope = {
            ...active.supplier,
            ...(baseQuery && { baseQuery }),
            amount,
            lineCount,
            query,
            ...(active.category && {
              category: {
                categoryCode: active.category.categoryCode,
                categoryName: active.category.categoryName,
              },
            }),
          };
          return {
            data,
            display: {
              kind: 'purchase-line-matches',
              props: {},
              suppressAssistantText: true,
              visibility: 'inline',
            },
          };
        },
        name: 'search_purchase_lines',
      },
      {
        async execute() {
          const request = client.startSupplierOverview();
          if ('status' in request) {
            return request;
          }
          const { amount, lineCount, supplier, supplierNumber } =
            await queryClient.fetchQuery(
              supplierSummary(request.selection.supplier.supplierNumber)
            );
          if (!request.complete({ amount, lineCount })) {
            return {
              status: 'Selection changed before the supplier overview loaded.',
            };
          }
          return {
            data: { supplier, supplierNumber },
            display: {
              kind: 'supplier-overview',
              props: {},
              suppressAssistantText: true,
              visibility: 'inline',
            },
          };
        },
        name: 'show_supplier_overview',
      },
      {
        async execute() {
          const calculated = client.calculationRedirect();
          if (calculated) {
            return calculated;
          }
          const active = client.toolSelection();
          if ('status' in active) {
            return active;
          }
          const summary = await readSummary(active.supplier.supplierNumber);
          if (client.toolSelection() !== active) {
            return {
              status: 'Selection changed. Read the current selection again.',
            };
          }
          const selectedCategory = active.category
            ? summary.categories.find(
                (item) => item.categoryCode === active.category?.categoryCode
              )
            : null;
          if (active.category && !selectedCategory) {
            return {
              status:
                'This category is no longer available. Choose a category again.',
            };
          }
          const { amount, categories, lineCount, supplier, supplierNumber } =
            summary;
          if (selectedCategory) {
            return { selectedCategory, supplier, supplierNumber };
          }
          return {
            amount,
            categoryCount: categories.length,
            lineCount,
            supplier,
            supplierNumber,
            topCategoriesByAmount: categories.slice(0, 8),
          };
        },
        name: 'read_current_selection',
      },
    ],
    [client, queryClient, reviews]
  );
  return (
    <ProductReviewContext.Provider value={reviews}>
      <SelectionContext.Provider value={selectionContext}>
        <section
          aria-labelledby="supply-chain-title"
          className="container supply-workspace"
        >
          <header className="supply-heading">
            <h1 className="h1" id="supply-chain-title">
              Supply chain
            </h1>
            <p>
              Explore supplier spending and purchase lines in the 2025 Oracle
              purchasing data.
            </p>
          </header>
          <details className="supply-lookup" key={pickerVersion}>
            <summary>Find a supplier by name or number</summary>
            <SupplierPicker />
          </details>
          <AssistantProvider
            client={client}
            clientTools={tools}
            createSession={createSession}
            eager
            renderers={renderers}
            title="CAES AI"
          >
            <ChatPanel
              comparison={comparison}
              itemFilter={itemFilter}
              resetChat={() => {
                reviews.clear();
                client.resetChat();
                setPickerVersion((version) => version + 1);
              }}
              resultLabel={resultLabel}
            />
          </AssistantProvider>
        </section>
      </SelectionContext.Provider>
    </ProductReviewContext.Provider>
  );
}
