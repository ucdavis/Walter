import type {
  AssistantClient,
  AssistantConnection,
} from '@ucdavis/caes-ai-assistant-react';
import type {
  CategoryScope,
  Selection,
  ViewedComparison,
} from './selection.ts';

import {
  PurchaseResults,
  recordedCategory,
  resultLabel,
  type PurchaseResultFilters,
  type PurchaseResultScope,
  type ResultTotals,
} from './purchaseResults.ts';
import type {
  CalculationLine,
  Category,
  ProductEvidenceLine,
  Supplier,
} from '@/queries/supplyChain.ts';
import { findSuppliers } from '@/queries/supplyChain.ts';
import {
  assortmentSupplier,
  classificationSupplier,
  mentionsSupplier,
  originalProductPhrase,
  productClassification,
  supplierAfterProduct,
} from './productPhrase.ts';

function scopeNote(
  selection?: Selection,
  activeItemQuery?: string,
  viewedComparison?: ViewedComparison,
  reviewedProduct?: ProductReviewSummary,
  requestedSupplierAssortment?: string,
  baseQuery?: string,
  purchaseResults?: ReturnType<PurchaseResults['context']>,
  productCategories?: { query: string; recommendation: string }
) {
  const supplier = selection?.supplier;
  const category = selection?.category;
  const scope = {
    activeItemQuery,
    baseQuery,
    category: category
      ? { code: category.categoryCode, name: category.categoryName }
      : null,
    productCategories,
    purchaseResults,
    requestedSupplierAssortment,
    reviewedProduct,
    supplier: supplier
      ? { name: supplier.supplier, number: supplier.supplierNumber }
      : null,
    viewedComparison,
  };
  return (
    '\n\nWalter selection when this message was sent: ' + JSON.stringify(scope)
  );
}

export interface ProductReviewSummary {
  candidateLineCount: number;
  category?: CategoryScope;
  excludedSupplier?: Selection['supplier'];
  matchedCount: number;
  query: string;
  refinedFrom?: string;
  reviewedCount: number;
  reviewId: string;
  supplier?: Selection['supplier'];
}

export interface CategorySearchScope {
  baseQuery?: string;
  category?: CategoryScope;
  excludedSupplier?: Selection['supplier'];
  query: string;
  reviewId?: string;
  supplier?: Selection['supplier'];
}

interface ScopedClient extends AssistantClient {
  beginComparison: (
    origin?: 'chat' | 'card'
  ) => (summary: ViewedComparison) => boolean;
  calculationRedirect: () => { status: string } | undefined;
  comparisonScope: (args: unknown) =>
    | {
        baseQuery?: string;
        category?: CategoryScope;
        query: string;
      }
    | { status: string };
  focusCategory: (parentId: string, category?: Category) => void;
  resetChat: () => void;
  restoreReview: (
    summary: ProductReviewSummary,
    pickerId: string,
    lines?: ProductEvidenceLine[]
  ) => void;
  resultScope: (id: string) => PurchaseResultScope | undefined;
  select: (selection?: Selection) => void;
  startCalculation: (id: string) =>
    | { status: string }
    | {
        complete: (
          filters: PurchaseResultFilters,
          label: string,
          totals: ResultTotals,
          subset?: boolean,
          suppliers?: Supplier[]
        ) => string | undefined;
        isCurrent: () => boolean;
        resolveSupplier: (number: string) => Promise<Supplier | undefined>;
        sameTurnSupplierSearch?: boolean;
        saveDisplayedRows: (
          parentId: string,
          lines: Pick<CalculationLine, 'sourceRowId' | 'amount'>[]
        ) => string | undefined;
        scope: PurchaseResultScope;
      };
  startItemSearch: (args: unknown) =>
    | { status: string }
    | {
        baseQuery?: string;
        complete: (selection?: Selection, totals?: ResultTotals) => boolean;
        isCurrent: () => boolean;
        query: string;
        selection?: Selection;
        supplierName?: string;
      };
  startMatchedCategories: (args?: unknown) =>
    | { status: string }
    | {
        complete: (totals: ResultTotals, recommendation?: string) => void;
        filters: CategorySearchScope;
        isCurrent: () => boolean;
        recommend: boolean;
      };
  startProductReview: () =>
    | {
        category?: CategoryScope;
        complete: (
          summary: ProductReviewSummary,
          lines?: ProductEvidenceLine[]
        ) => boolean;
        isCurrent: () => boolean;
        previous?: ProductReviewSummary;
        previousQuery?: string;
        question: string;
        selection?: Selection;
      }
    | { status: string };
  startSupplierAnalysis: () =>
    | { status: string }
    | {
        complete: (
          supplier?: Selection['supplier'],
          totals?: ResultTotals
        ) => boolean;
        isCurrent: () => boolean;
        requestedSupplierAssortment?: string;
        selection?: Selection;
      };
  startSupplierOverview: () =>
    | { status: string }
    | { complete: (totals?: ResultTotals) => boolean; selection: Selection };
  toolSelection: () => Selection | { status: string };
}

interface UserTurn {
  activeItemQuery?: string;
  classification?: ReturnType<typeof productClassification>;
  interactionVersion: number;
  namedSupplierSearchId?: string;
  note: string;
  parts: unknown[];
  question: string;
  requestedSupplierAssortment?: string;
  scopeVersion: number;
}

function isUserMessage(
  message: unknown
): message is { id: string; parts: unknown[]; role: 'user' } {
  return (
    !!message &&
    typeof message === 'object' &&
    'role' in message &&
    message.role === 'user' &&
    'id' in message &&
    typeof message.id === 'string' &&
    'parts' in message &&
    Array.isArray(message.parts)
  );
}

async function* visibleChatEvents(
  events: ReturnType<AssistantConnection['connect']>,
  turns: Map<string, UserTurn>
): ReturnType<AssistantConnection['connect']> {
  for await (const event of events) {
    if (event.type !== 'MESSAGES_SNAPSHOT') {
      yield event;
      continue;
    }
    // The server echoes the outbound transcript. Remove only the note added to this message ID.
    const messages = event.messages.map((message) => {
      const turn = turns.get(message.id);
      if (
        message.role !== 'user' ||
        !turn ||
        !message.content.endsWith(turn.note)
      ) {
        return message;
      }
      return {
        ...message,
        content: message.content.slice(0, -turn.note.length),
      };
    });
    yield { ...event, messages };
  }
}

function effectiveItemQuery(
  args: unknown,
  base?: string,
  baseQuery?: string
): { baseQuery?: string; query: string } | { status: string } {
  const { mode = 'new', query } = (args ?? {}) as {
    mode?: unknown;
    query?: unknown;
  };
  if ((mode === 'refine' || mode === 'repeat') && !base) {
    return {
      status:
        'No active item filter. For general purchases from a named supplier, call analyze_supplier with includeExamples true.',
    };
  }
  if (mode === 'repeat' && base) {
    return { baseQuery, query: base };
  }
  if (mode !== 'new' && mode !== 'refine') {
    return { status: 'Choose new, refine, or repeat for the item search.' };
  }
  if (typeof query !== 'string' || !query.trim() || query.includes('\0')) {
    return {
      status:
        'Item searches need product keywords. For general purchases from a named supplier, call analyze_supplier with includeExamples true.',
    };
  }
  // The server combines whitespace-separated keywords with AND. Keep prior terms on refinement.
  const keywords = mode === 'refine' ? base + ' ' + query : query;
  const terms = new Map<string, string>();
  for (const word of keywords.trim().split(/\s+/u)) {
    const key = word.toLowerCase();
    if (!terms.has(key)) {
      terms.set(key, word);
    }
  }
  const effective = [...terms.values()].join(' ');
  if (effective.length > 100) {
    return {
      status:
        'The combined item filter exceeds 100 characters. Ask for a shorter search.',
    };
  }
  // Added terms restrict items within the original product definition, including category matches.
  const original = mode === 'refine' ? (baseQuery ?? base) : undefined;
  return {
    baseQuery: original !== effective ? original : undefined,
    query: effective,
  };
}

export function scopedAssistantClient(
  client: AssistantClient,
  showItemFilter: (query?: string) => void,
  showComparison?: (comparison?: ViewedComparison) => void,
  showSelection?: (selection?: Selection) => void,
  showResult?: (label?: string) => void
): ScopedClient {
  const results = new PurchaseResults();
  let productCategories:
    | { query: string; recommendation: string; resultId?: string }
    | undefined;
  let derivedResultId: string | undefined;
  function resetDerived() {
    derivedResultId = undefined;
    productCategories = undefined;
    showResult?.(undefined);
  }
  function saveSupplier(
    selection: Pick<Selection, 'supplier' | 'category'>,
    totals?: ResultTotals
  ) {
    const { category, supplier } = selection;
    const parent = results.rememberSupplier(supplier);
    return results.save(
      {
        supplierNumber: supplier.supplierNumber,
        ...recordedCategory(category),
      },
      resultLabel(undefined, supplier.supplier, category),
      totals,
      parent
    );
  }
  function saveReview(
    summary: ProductReviewSummary,
    lines?: ProductEvidenceLine[]
  ) {
    results.currentId = undefined;
    if (!lines) {
      return;
    }
    if (summary.excludedSupplier) {
      results.rememberSupplier(summary.excludedSupplier);
    }
    const label = resultLabel(
      'Reviewed ' + summary.query,
      summary.supplier?.supplier ??
        (summary.excludedSupplier
          ? 'All suppliers except ' + summary.excludedSupplier.supplier
          : undefined),
      summary.category
    );
    const parent =
      summary.supplier && results.rememberSupplier(summary.supplier);
    results.save(
      {
        sourceRowIds: lines.map((line) => line.sourceRowId),
        ...(summary.supplier && {
          supplierNumber: summary.supplier.supplierNumber,
        }),
        ...(summary.excludedSupplier && {
          excludedSupplierNumbers: [summary.excludedSupplier.supplierNumber],
        }),
        ...recordedCategory(summary.category),
      },
      label,
      {
        amount:
          lines.reduce((sum, line) => sum + Math.round(line.amount * 100), 0) /
          100,
        lineCount: lines.length,
      },
      parent
    );
  }
  function calculationRedirect() {
    if (derivedResultId && derivedResultId === results.currentId) {
      return {
        status:
          'Use calculate_purchases with the saved result to keep its filters.',
      };
    }
  }
  let reviewedProduct: ProductReviewSummary | undefined;
  let current: Selection | undefined;
  let viewedComparison: ViewedComparison | undefined;
  let activeBaseQuery: string | undefined;
  let activeItemQuery: string | undefined;
  let lastTurn: UserTurn | undefined;
  let interactionVersion = 0;
  let scopeVersion = 0;
  let searchVersion = 0;
  let turns = new Map<string, UserTurn>();
  function clearComparison() {
    searchVersion++;
    reviewedProduct = undefined;
    viewedComparison = undefined;
    showComparison?.(undefined);
  }
  function clearItemFilter() {
    // Invalidate pending tools even if the same supplier and category are selected again.
    scopeVersion++;
    clearComparison();
    activeBaseQuery = undefined;
    activeItemQuery = undefined;
    showItemFilter(undefined);
  }
  function setItemFilter(query: string, baseQuery?: string) {
    activeBaseQuery = baseQuery;
    activeItemQuery = query;
    showItemFilter(query);
  }
  function activateResult(result: PurchaseResultScope) {
    // Old cards can be reopened after switching suppliers. Keep the visible scope
    // and any subsequent supplier-relative search on the same supplier number.
    const filters = result.filters;
    const supplierNumber = filters.supplierNumber;
    current = supplierNumber
      ? {
          pickerId: 'calculation',
          supplier: {
            supplier:
              results.get('supplier-' + supplierNumber)?.label ??
              supplierNumber,
            supplierNumber,
          },
          ...(filters.categoryCode !== undefined || filters.uncategorized
            ? {
                category: {
                  categoryCode: filters.categoryCode ?? null,
                  categoryName: null,
                },
              }
            : {}),
        }
      : undefined;
    reviewedProduct = undefined;
    viewedComparison = undefined;
    showComparison?.(undefined);
    showSelection?.(current);
    activeItemQuery = filters.query;
    activeBaseQuery = filters.baseQuery;
    showItemFilter(activeItemQuery);
    results.currentId = result.id;
    derivedResultId = result.id;
    showResult?.(result.label);
  }
  function resetChat() {
    clearItemFilter();
    interactionVersion++;
    results.reset();
    resetDerived();
    current = undefined;
    showSelection?.(undefined);
    turns = new Map();
    lastTurn = undefined;
  }
  const categoryToolRedirect = {
    status:
      'Call show_matched_categories with the product named in this question, or recommend true and no query for established product matches. The buyer must request a supplier before searching its purchases.',
  };
  function classificationRedirect() {
    if (lastTurn?.classification && lastTurn.scopeVersion === scopeVersion) {
      if (
        lastTurn.classification.currentProduct &&
        productCategories &&
        productCategories.resultId === results.currentId
      ) {
        return {
          status:
            'Use the saved category recommendation for ' +
            productCategories.query +
            ': ' +
            productCategories.recommendation,
        };
      }
      return categoryToolRedirect;
    }
  }
  function purchaseIntentRedirect() {
    if (
      lastTurn?.scopeVersion === scopeVersion &&
      lastTurn.requestedSupplierAssortment
    ) {
      return {
        status:
          'Call analyze_supplier for the supplier named in the latest question with includeExamples true.',
      };
    }
  }
  function toolSelection(forProductSearch = false) {
    if (lastTurn && lastTurn.scopeVersion !== scopeVersion) {
      return {
        status:
          'Selection changed after the user sent this question. Ask them to submit it again for the new selection.',
      };
    }
    return (
      (forProductSearch ? undefined : classificationRedirect()) ??
      purchaseIntentRedirect() ??
      current ?? { status: 'Choose a supplier in Walter.' }
    );
  }
  return {
    ...client,
    beginComparison(origin = 'card') {
      // A card action supersedes tools the previous chat turn has yet to start.
      if (origin === 'card') {
        interactionVersion++;
        scopeVersion++;
      }
      const version = ++searchVersion;
      const turn = lastTurn;
      return (summary) => {
        if (version !== searchVersion || turn !== lastTurn) {
          return false;
        }
        current = undefined;
        showSelection?.(undefined);
        setItemFilter(summary.query, summary.baseQuery);
        reviewedProduct = undefined;
        resetDerived();
        results.save(
          {
            baseQuery: summary.baseQuery,
            query: summary.query,
            ...recordedCategory(summary.category ?? undefined),
          },
          resultLabel(summary.query, undefined, summary.category ?? undefined),
          { amount: summary.amount, lineCount: summary.lineCount }
        );
        summary.leaders.forEach((supplier) =>
          results.rememberSupplier(supplier)
        );
        viewedComparison = summary;
        showComparison?.(summary);
        return true;
      };
    },
    calculationRedirect,
    comparisonScope(args) {
      const redirect = purchaseIntentRedirect();
      if (redirect) {
        return redirect;
      }
      if (lastTurn && lastTurn.scopeVersion !== scopeVersion) {
        return {
          status:
            'Selection changed after this question. Ask again using the current search.',
        };
      }
      const { mode = 'new', query } = (args ?? {}) as {
        mode?: unknown;
        query?: unknown;
      };
      const calculated = mode === 'new' ? undefined : calculationRedirect();
      if (calculated) {
        return calculated;
      }
      if (supplierAfterProduct(lastTurn?.question ?? '', query)) {
        return {
          status:
            'Call search_purchase_lines with the requested product and named supplier.',
        };
      }
      // A lookup earlier in this same turn can already have replaced the product.
      // Broaden must identify that product so a conflicting name cannot be silently discarded.
      if (
        mode === 'broaden' &&
        (!activeItemQuery ||
          typeof query !== 'string' ||
          query.trim().toLowerCase() !== activeItemQuery.toLowerCase())
      ) {
        return {
          status:
            'Use new with the requested product to search all suppliers. To remove only the supplier filter, use broaden with the current product keywords.',
        };
      }
      const effective = effectiveItemQuery(
        { mode: mode === 'broaden' ? 'repeat' : mode, query },
        activeItemQuery,
        activeBaseQuery
      );
      if ('status' in effective) {
        return effective;
      }
      const category =
        current?.category ??
        viewedComparison?.category ??
        reviewedProduct?.category ??
        undefined;
      return {
        category: mode === 'new' ? undefined : category,
        ...effective,
      };
    },
    connection: {
      connect(messages, ...rest) {
        const userMessages = messages.filter(isUserMessage);
        if (
          turns.size &&
          !userMessages.some((message) => turns.has(message.id))
        ) {
          resetChat();
        }
        const replay = new Map<string, UserTurn>();
        const outgoing = messages.map((message) => {
          if (!isUserMessage(message)) {
            return message;
          }
          // Tool continuations replay history. Keep the original selection for each user turn.
          let turn = turns.get(message.id);
          if (!turn) {
            const question = message.parts
              .flatMap((part) =>
                part &&
                typeof part === 'object' &&
                'type' in part &&
                part.type === 'text' &&
                'content' in part &&
                typeof part.content === 'string'
                  ? [part.content]
                  : []
              )
              .join(' ');
            const requestedSupplierAssortment = assortmentSupplier(question);
            turn = {
              activeItemQuery,
              classification: productClassification(
                question,
                !!productCategories &&
                  productCategories.resultId === results.currentId
              ),
              interactionVersion,
              note: scopeNote(
                current,
                activeItemQuery,
                viewedComparison,
                reviewedProduct,
                requestedSupplierAssortment,
                activeBaseQuery,
                results.context(),
                productCategories?.resultId === results.currentId
                  ? productCategories
                  : undefined
              ),
              parts: [...message.parts],
              question,
              requestedSupplierAssortment,
              scopeVersion,
            };
          }
          replay.set(message.id, turn);
          lastTurn = turn;
          return {
            ...message,
            parts: [...turn.parts, { content: turn.note, type: 'text' }],
          };
        });
        // New chat drops old message IDs and their selection snapshots.
        turns = replay;
        return visibleChatEvents(
          client.connection.connect(outgoing, ...rest),
          replay
        );
      },
    },
    focusCategory(parentId, category) {
      const parent = results.get(parentId);
      if (!parent) {
        return;
      }
      // Closing an older card must not replace a newer active selection.
      if (!category && results.get('current')?.parentId !== parent.id) {
        return;
      }
      interactionVersion++;
      scopeVersion++;
      searchVersion++;
      const focused = category
        ? results.save(
            { ...parent.filters, ...recordedCategory(category) },
            parent.label +
              ' · ' +
              (category.categoryName ??
                category.categoryCode ??
                'Uncategorized'),
            { amount: category.amount, lineCount: category.lineCount },
            parent.id
          )
        : parent;
      activateResult(focused);
    },
    resetChat,
    restoreReview(summary, pickerId, lines) {
      interactionVersion++;
      resetDerived();
      saveReview(summary, lines);
      // Switching back to reviewed purchases supersedes any pending keyword comparison.
      scopeVersion++;
      clearComparison();
      current = summary.supplier
        ? { category: summary.category, pickerId, supplier: summary.supplier }
        : undefined;
      showSelection?.(current);
      setItemFilter(summary.query);
      reviewedProduct = summary;
    },
    resultScope: (id) => results.get(id),
    select(selection) {
      interactionVersion++;
      clearItemFilter();
      current = selection;
      resetDerived();
      results.currentId = undefined;
      if (selection) {
        saveSupplier(selection);
      }
      showSelection?.(selection);
    },
    startCalculation(id) {
      const scope = results.get(id);
      if (!scope) {
        return {
          status:
            'That result is unavailable. Look up the purchases first or ask which result to use.',
        };
      }
      if (lastTurn && lastTurn.interactionVersion !== interactionVersion) {
        return {
          status: 'The selection changed. Ask again for the current result.',
        };
      }
      const turn = lastTurn;
      const version = ++searchVersion;
      const isCurrent = () => turn === lastTurn && version === searchVersion;
      return {
        complete(filters, label, totals, subset = true, suppliers = []) {
          if (!isCurrent()) {
            return;
          }
          suppliers.forEach((supplier) => results.rememberSupplier(supplier));
          // A supplier switch or expansion starts a new chain of valid spend denominators.
          const result = results.save(
            filters,
            label,
            totals,
            subset ? scope.id : undefined
          );
          activateResult(result);
          return result.id;
        },
        isCurrent,
        async resolveSupplier(number) {
          const known = results.get('supplier-' + number);
          if (known) {
            return { supplier: known.label, supplierNumber: number };
          }
          // The directory can return fuzzy name matches. Only its exact number identifies this scope.
          return (await findSuppliers(number)).find(
            (supplier) => supplier.supplierNumber === number
          );
        },
        sameTurnSupplierSearch: turn?.namedSupplierSearchId === scope.id,
        saveDisplayedRows(parentId, lines) {
          const parent = results.get(parentId);
          if (!isCurrent() || !parent || results.currentId !== parent.id) {
            return;
          }
          return results.save(
            {
              ...parent.filters,
              sourceRowIds: lines.map((line) => line.sourceRowId),
            },
            parent.label + ' · ' + lines.length + ' displayed purchase lines',
            {
              amount:
                lines.reduce(
                  (sum, line) => sum + Math.round(line.amount * 100),
                  0
                ) / 100,
              lineCount: lines.length,
            },
            parent.id,
            false
          ).id;
        },
        scope,
      };
    },
    startItemSearch(args) {
      const redirect = purchaseIntentRedirect();
      if (redirect) {
        return redirect;
      }
      const {
        mode,
        query: product,
        supplier,
      } = (args ?? {}) as {
        mode?: string;
        query?: string;
        supplier?: string;
      };
      const calculated =
        mode === 'repeat' || mode === 'refine'
          ? calculationRedirect()
          : undefined;
      if (calculated) {
        return calculated;
      }
      const statedSupplier = supplierAfterProduct(
        lastTurn?.question ?? '',
        product
      );
      const proposed = supplier?.trim();
      const classification = lastTurn?.classification;
      let supplierName = statedSupplier || proposed;
      if (classification && lastTurn) {
        if (classification.currentProduct) {
          return categoryToolRedirect;
        }
        const literal = originalProductPhrase(product ?? '', lastTurn.question);
        if ('status' in literal || literal.suggested.length) {
          return categoryToolRedirect;
        }
        classification.query = literal.query;
        supplierName =
          classificationSupplier(lastTurn.question, literal.query) ||
          supplierName;
        if (classification.currentSupplier) {
          supplierName = current?.supplier.supplierNumber;
        } else if (
          !supplierName ||
          (!statedSupplier &&
            !mentionsSupplier(lastTurn.question, supplierName))
        ) {
          return categoryToolRedirect;
        }
      }
      // The buyer's name takes precedence over a guessed expansion. Accept a shorter literal name before a trailing clause.
      if (
        statedSupplier &&
        proposed &&
        statedSupplier.toLowerCase().startsWith(proposed.toLowerCase())
      ) {
        const remainder = statedSupplier.slice(proposed.length);
        if (
          /^,?\s+(?:last|this|during|where|that|which|with|between|costing|over|under|in\s+\d{4})\b/iu.test(
            remainder
          )
        ) {
          supplierName = proposed;
        }
      }
      const selection = toolSelection(true);
      if (
        'status' in selection &&
        (!supplierName || (lastTurn && lastTurn.scopeVersion !== scopeVersion))
      ) {
        return selection;
      }
      const effective = effectiveItemQuery(
        statedSupplier && product
          ? { ...(args as object), query: product.split(/\s+from\s+/iu)[0] }
          : args,
        activeItemQuery,
        activeBaseQuery
      );
      if ('status' in effective) {
        return effective;
      }
      const { baseQuery, query } = effective;
      const version = ++searchVersion;
      const scope = scopeVersion;
      const turn = lastTurn;
      const isCurrent = () =>
        version === searchVersion &&
        scope === scopeVersion &&
        turn === lastTurn;
      return {
        baseQuery,
        complete(active = current, totals) {
          if (!active || !isCurrent()) {
            return false;
          }
          clearComparison();
          current = active;
          showSelection?.(active);
          setItemFilter(query, baseQuery);
          const supplierScope = results.rememberSupplier(active.supplier);
          const previous = results.get('current');
          const parentId =
            (mode === 'refine' || mode === 'repeat') &&
            previous?.filters.supplierNumber ===
              active.supplier.supplierNumber &&
            previous.filters.query &&
            !previous.filters.sourceRowIds
              ? previous.id
              : supplierScope;
          resetDerived();
          const saved = results.save(
            {
              baseQuery,
              query,
              supplierNumber: active.supplier.supplierNumber,
              ...recordedCategory(active.category),
            },
            resultLabel(query, active.supplier.supplier, active.category),
            totals,
            parentId
          );
          // A tool continuation reuses this turn. Keep the named supplier on the result it just requested.
          if (turn && supplierName) {
            turn.namedSupplierSearchId = saved.id;
          }
          return true;
        },
        isCurrent,
        query,
        selection:
          classification && current
            ? { pickerId: current.pickerId, supplier: current.supplier }
            : current,
        supplierName,
      };
    },
    startMatchedCategories(args) {
      if (lastTurn && lastTurn.scopeVersion !== scopeVersion) {
        return {
          status: 'The selection changed. Ask again for the current search.',
        };
      }
      let { query } = (args ?? {}) as { query?: unknown };
      const classification = lastTurn?.classification;
      const scopedSearch =
        lastTurn?.namedSupplierSearchId &&
        lastTurn.namedSupplierSearchId === results.currentId;
      if (classification && !classification.currentProduct && !scopedSearch) {
        query ??= classification.query;
        if (!query) {
          return {
            status:
              'Pass the exact product named in this question to show_matched_categories. The previous selection belongs to an earlier question.',
          };
        }
      }
      if (classification && (classification.currentProduct || scopedSearch)) {
        query = undefined;
      }
      if (query !== undefined) {
        const effective = effectiveItemQuery({ query });
        if ('status' in effective) {
          return effective;
        }
        const question = lastTurn?.question ?? '';
        const literal = originalProductPhrase(effective.query, question);
        if ('status' in literal || literal.suggested.length) {
          return {
            status:
              'Use the exact product words in this question, or omit query for the current matches.',
          };
        }
        if (
          supplierAfterProduct(question, literal.query) ||
          classification?.currentSupplier ||
          (classification && classificationSupplier(question, literal.query)) ||
          /\b(?:current|selected|this|that) (?:supplier|vendor)\b/iu.test(
            question
          )
        ) {
          return {
            status:
              'Call search_purchase_lines with the product and requested supplier, then show_matched_categories with recommend true and no query.',
          };
        }
        // Even if the lookup fails, the next category question refers to the new product.
        clearComparison();
        current = undefined;
        showSelection?.(undefined);
        resetDerived();
        results.currentId = undefined;
        setItemFilter(literal.query);
      } else {
        const calculated = calculationRedirect();
        if (calculated) {
          return calculated;
        }
      }
      if (!activeItemQuery) {
        return {
          status:
            'Supply the product words for a new classification, or search for purchase lines first.',
        };
      }
      const turn = lastTurn;
      const version = searchVersion;
      const filters: CategorySearchScope = reviewedProduct
        ? {
            category: reviewedProduct.category,
            excludedSupplier: reviewedProduct.excludedSupplier,
            query: reviewedProduct.query,
            reviewId: reviewedProduct.reviewId,
            supplier: reviewedProduct.supplier,
          }
        : {
            baseQuery: activeBaseQuery,
            category:
              current?.category ?? viewedComparison?.category ?? undefined,
            query: activeItemQuery,
            supplier: current?.supplier,
          };
      if (filters.category) {
        const { categoryCode, categoryName } = filters.category;
        filters.category = { categoryCode, categoryName };
      }
      if (filters.supplier) {
        const { supplier, supplierNumber } = filters.supplier;
        filters.supplier = { supplier, supplierNumber };
      }
      return {
        complete(totals, recommendation) {
          if (version !== searchVersion || turn !== lastTurn) {
            return;
          }
          if (!results.currentId && !filters.reviewId) {
            results.save(
              { query: filters.query },
              resultLabel(filters.query),
              totals
            );
          }
          if (recommendation) {
            productCategories = {
              query: filters.query,
              recommendation,
              resultId: results.currentId,
            };
          }
        },
        filters,
        isCurrent: () => version === searchVersion && turn === lastTurn,
        recommend: !!classification,
      };
    },
    startProductReview() {
      const redirect = purchaseIntentRedirect();
      if (redirect) {
        return redirect;
      }
      if (lastTurn && lastTurn.scopeVersion !== scopeVersion) {
        return {
          status: 'The search changed. Ask again for the current search.',
        };
      }
      const version = ++searchVersion;
      const turn = lastTurn;
      // A review spans two tool calls. A new turn, search or card action invalidates both.
      const isCurrent = () => turn === lastTurn && version === searchVersion;
      return {
        category:
          current?.category ??
          viewedComparison?.category ??
          reviewedProduct?.category ??
          undefined,
        complete(summary, lines) {
          if (!isCurrent()) {
            return false;
          }
          clearComparison();
          if (!summary.supplier) {
            current = undefined;
            showSelection?.(undefined);
          }
          resetDerived();
          saveReview(summary, lines);
          setItemFilter(summary.query);
          reviewedProduct = summary;
          return true;
        },
        isCurrent,
        previous: reviewedProduct,
        previousQuery: turn?.activeItemQuery,
        question: turn?.question ?? '',
        selection: current,
      };
    },
    startSupplierAnalysis() {
      const redirect = classificationRedirect();
      if (redirect) {
        return redirect;
      }
      if (lastTurn && lastTurn.scopeVersion !== scopeVersion) {
        return {
          status: 'The selection changed. Ask again for the current supplier.',
        };
      }
      const version = ++searchVersion;
      const turn = lastTurn;
      const isCurrent = () => version === searchVersion && turn === lastTurn;
      return {
        complete(supplier, totals) {
          if (!isCurrent()) {
            return false;
          }
          clearItemFilter();
          current = supplier
            ? { pickerId: 'chat-supplier-analysis', supplier }
            : undefined;
          resetDerived();
          results.currentId = undefined;
          if (current) {
            saveSupplier(current, totals);
          }
          showSelection?.(current);
          return true;
        },
        isCurrent,
        requestedSupplierAssortment: turn?.requestedSupplierAssortment,
        selection: current,
      };
    },
    startSupplierOverview() {
      const selection = toolSelection();
      if ('status' in selection) {
        return selection;
      }
      const version = ++searchVersion;
      const turn = lastTurn;
      return {
        complete(totals) {
          if (version !== searchVersion || turn !== lastTurn) {
            return false;
          }
          clearItemFilter();
          current = { pickerId: 'chat-overview', supplier: selection.supplier };
          resetDerived();
          saveSupplier(current, totals);
          showSelection?.(current);
          return true;
        },
        selection,
      };
    },
    toolSelection,
  };
}
