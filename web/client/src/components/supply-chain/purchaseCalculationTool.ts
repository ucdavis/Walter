import type { AssistantClientTool } from '@ucdavis/caes-ai-assistant-react';
import { z } from 'zod';
import { formatCurrency } from '@/lib/currency.ts';
import {
  calculatePurchases,
  type PurchaseCalculationResult,
  type Supplier,
} from '@/queries/supplyChain.ts';
import {
  appliedPurchaseFilters,
  type PurchaseResultFilters,
  type PurchaseResultScope,
} from './purchaseResults.ts';
import type { scopedAssistantClient } from './scopedAssistantClient.ts';

const terms = z.array(z.string().trim().min(1).max(100)).max(12);
const input = z.strictObject({
  answerStyle: z.enum(['text', 'card']).default('card'),
  atLeast: z.number().optional(),
  atMost: z.number().optional(),
  calculation: z.enum(['total', 'average', 'percent']).default('total'),
  categoryCode: z.string().trim().min(1).max(100).optional(),
  denominatorResultId: z.string().min(1).optional(),
  excludeTerms: terms.optional(),
  greaterThan: z.number().optional(),
  groupBy: z
    .enum(['summary', 'category', 'line', 'supplier'])
    .default('summary'),
  includeTerms: terms.optional(),
  lessThan: z.number().optional(),
  limit: z.number().int().min(1).max(10).default(5),
  orderBy: z.enum(['amount', 'lineCount']).default('amount'),
  resultId: z.string().min(1),
  supplierMode: z.enum(['keep', 'all', 'only', 'exclude']).optional(),
  supplierNumber: z.string().trim().min(1).max(100).optional(),
  uncategorized: z.boolean().optional(),
});
type Input = z.infer<typeof input>;
type Client = Pick<
  ReturnType<typeof scopedAssistantClient>,
  'resultScope' | 'startCalculation'
>;

export interface CalculationAnswer extends PurchaseCalculationResult {
  appliedFilters: ReturnType<typeof appliedPurchaseFilters>;
  calculation: Input['calculation'];
  denominator?: {
    amount: number;
    label: string;
    percent: number | null;
    resultId: string;
  };
  displayedResultId?: string;
  groupBy: Input['groupBy'];
  label: string;
  limit: number;
  orderBy: Input['orderBy'];
  resultId: string;
}

function refine(scope: PurchaseResultScope, args: Input) {
  const filters: PurchaseResultFilters = { ...scope.filters };
  const additions: string[] = [];
  for (const key of ['includeTerms', 'excludeTerms'] as const) {
    if (!args[key]?.length) {
      continue;
    }
    const previous = filters[key] ?? [];
    const seen = new Set(previous.map((term) => term.toLowerCase()));
    const extra = args[key].filter((term) => {
      if (seen.has(term.toLowerCase())) {
        return false;
      }
      seen.add(term.toLowerCase());
      return true;
    });
    if (!extra.length) {
      continue;
    }
    filters[key] = [...previous, ...extra];
    if (filters[key].length > 12) {
      return {
        status:
          'A result supports at most 12 required and 12 excluded item terms.',
      } as const;
    }
    additions.push(
      (key === 'includeTerms' ? 'including ' : 'excluding ') + extra.join(', ')
    );
  }
  if (args.categoryCode && args.uncategorized) {
    return {
      status: 'Choose a recorded category or uncategorized purchases.',
    } as const;
  }
  const requestedCategory = args.uncategorized ? null : args.categoryCode;
  if (requestedCategory !== undefined) {
    const previous = filters.uncategorized ? null : filters.categoryCode;
    if (previous !== undefined && previous !== requestedCategory) {
      return {
        status:
          'That category differs from the selected category. Choose the earlier result to switch categories.',
      } as const;
    }
    if (previous === undefined) {
      if (requestedCategory === null) {
        filters.uncategorized = true;
      } else {
        filters.categoryCode = requestedCategory;
      }
      additions.push(
        requestedCategory === null
          ? 'uncategorized'
          : 'category ' + requestedCategory
      );
    }
  }
  for (const bound of ['min', 'max'] as const) {
    const key = bound === 'min' ? 'minAmount' : 'maxAmount';
    const inclusive = bound === 'min' ? 'minInclusive' : 'maxInclusive';
    const strictValue = bound === 'min' ? args.greaterThan : args.lessThan;
    const inclusiveValue = bound === 'min' ? args.atLeast : args.atMost;
    if (strictValue !== undefined && inclusiveValue !== undefined) {
      return {
        status:
          bound === 'min'
            ? 'Choose one lower bound: greaterThan or atLeast.'
            : 'Choose one upper bound: lessThan or atMost.',
      } as const;
    }
    const value = strictValue ?? inclusiveValue;
    if (value === undefined) {
      continue;
    }
    const previous = filters[key];
    const closed = inclusiveValue !== undefined;
    // A calculation can narrow its input. To recover previously omitted rows,
    // the model needs to select the result before this cutoff was applied.
    if (
      previous !== undefined &&
      ((bound === 'min' ? value < previous : value > previous) ||
        (value === previous && closed && filters[inclusive] === false))
    ) {
      return {
        status:
          'This would loosen an existing amount filter. Choose the result before that filter was applied.' +
          (scope.parentId
            ? ' The parent result is ' + scope.parentId + '.'
            : ''),
      } as const;
    }
    if (value === previous && closed === (filters[inclusive] ?? true)) {
      continue;
    }
    filters[key] = value;
    filters[inclusive] = closed;
    const operator =
      bound === 'min' ? (closed ? '≥' : '>') : closed ? '≤' : '<';
    additions.push('line amount ' + operator + ' ' + formatCurrency(value));
  }
  if (
    filters.minAmount !== undefined &&
    filters.maxAmount !== undefined &&
    (filters.minAmount > filters.maxAmount ||
      (filters.minAmount === filters.maxAmount &&
        (filters.minInclusive === false || filters.maxInclusive === false)))
  ) {
    return {
      status: 'These amount bounds do not overlap. No line can satisfy both.',
    } as const;
  }
  return {
    filters,
    label: [scope.label, ...additions].join(' · '),
    narrowed: additions.length > 0,
  };
}

function supplierScope(
  filters: PurchaseResultFilters,
  label: string,
  mode: Input['supplierMode'],
  supplier: Supplier | undefined,
  supplierName: (number: string) => string
) {
  const selected = filters.supplierNumber;
  const excluded = filters.excludedSupplierNumbers ?? [];
  let subset = true;
  let changed = false;
  if (
    mode === 'exclude' &&
    supplier &&
    !excluded.includes(supplier.supplierNumber)
  ) {
    if (excluded.length >= 12) {
      return {
        status: 'A result supports up to 12 excluded suppliers.',
      } as const;
    }
    filters.excludedSupplierNumbers = [...excluded, supplier.supplierNumber];
    changed = true;
  } else if (mode === 'only' && supplier) {
    subset =
      (!selected || selected === supplier.supplierNumber) &&
      !excluded.includes(supplier.supplierNumber);
    changed = selected !== supplier.supplierNumber || excluded.length > 0;
    filters.supplierNumber = supplier.supplierNumber;
    delete filters.excludedSupplierNumbers;
  } else if (mode === 'all') {
    if (
      selected &&
      !filters.query &&
      !filters.categoryCode &&
      !filters.uncategorized &&
      !filters.sourceRowIds
    ) {
      return {
        status:
          'To rank this supplier’s categories, omit supplierMode and use groupBy category. To compare all suppliers, select a product or category first.',
      } as const;
    }
    changed = !!selected || excluded.length > 0;
    subset = !changed;
    delete filters.supplierNumber;
    delete filters.excludedSupplierNumbers;
  }

  // Fixed sets have no query that can recover rows outside the original review or ranking.
  if (filters.sourceRowIds && !subset) {
    return {
      status:
        'This result contains fixed purchase lines. Choose the earlier keyword search or run a new product review to change its supplier coverage.',
    } as const;
  }
  if (changed && filters.sourceRowIds) {
    label +=
      ' · ' + (mode === 'only' ? 'only ' : 'excluding ') + supplier?.supplier;
  } else if (changed) {
    // Rebuild the label from the full SQL scope so the old supplier isn't left in the title.
    label = [
      filters.baseQuery &&
        filters.baseQuery !== filters.query &&
        'base search ' + filters.baseQuery,
      filters.query,
      filters.supplierNumber
        ? supplierName(filters.supplierNumber)
        : 'All suppliers',
      filters.excludedSupplierNumbers?.length &&
        'excluding suppliers ' +
          filters.excludedSupplierNumbers.map(supplierName).join(', '),
      filters.uncategorized
        ? 'Uncategorized'
        : filters.categoryCode && 'category ' + filters.categoryCode,
      filters.includeTerms?.length &&
        'including ' + filters.includeTerms.join(', '),
      filters.excludeTerms?.length &&
        'excluding ' + filters.excludeTerms.join(', '),
      filters.minAmount !== undefined &&
        'line amount ' +
          (filters.minInclusive === false ? '> ' : '≥ ') +
          formatCurrency(filters.minAmount),
      filters.maxAmount !== undefined &&
        'line amount ' +
          (filters.maxInclusive === false ? '< ' : '≤ ') +
          formatCurrency(filters.maxAmount),
    ]
      .filter(Boolean)
      .join(' · ');
  }
  return { changed, label, subset };
}

function denominatorFor(
  client: Client,
  scope: PurchaseResultScope,
  id: string | undefined,
  narrowed: boolean
) {
  const target = id
    ? client.resultScope(id)
    : narrowed
      ? scope
      : scope.parentId
        ? client.resultScope(scope.parentId)
        : undefined;
  // A spend share is meaningful only within the selected result or one of its ancestors.
  for (
    let ancestor: PurchaseResultScope | undefined = scope;
    ancestor && target;
    ancestor = ancestor.parentId
      ? client.resultScope(ancestor.parentId)
      : undefined
  ) {
    if (ancestor.id === target.id) {
      return target;
    }
  }
}

export function purchaseCalculationTool(client: Client): AssistantClientTool {
  return {
    async execute(raw) {
      // The model can send null for optional tool fields. Null retains the saved filter.
      const argsWithoutNulls =
        raw && typeof raw === 'object' && !Array.isArray(raw)
          ? Object.fromEntries(
              Object.entries(raw).filter(([, value]) => value !== null)
            )
          : raw;
      const parsed = input.safeParse(argsWithoutNulls);
      if (!parsed.success) {
        return {
          status:
            'Use a saved result and supported calculation fields. The ranking limit is 1 to 10.',
        };
      }
      const args = parsed.data;
      const request = client.startCalculation(args.resultId);
      if ('status' in request) {
        return request;
      }
      const refined = refine(request.scope, args);
      if ('status' in refined) {
        return { status: refined.status };
      }
      const { filters } = refined;
      const requiresSupplier =
        args.supplierMode === 'only' || args.supplierMode === 'exclude';
      if (requiresSupplier !== !!args.supplierNumber) {
        return {
          status:
            'Use an exact supplierNumber with supplierMode only or exclude. Omit the number to keep the supplier scope or select all suppliers.',
        };
      }
      if (
        request.sameTurnSupplierSearch &&
        (args.supplierMode === 'all' ||
          (args.supplierMode === 'only' &&
            args.supplierNumber !== filters.supplierNumber) ||
          (args.supplierMode === 'exclude' &&
            args.supplierNumber === filters.supplierNumber))
      ) {
        return {
          status:
            'This keyword search was just run for a named supplier. Use supplierMode keep to calculate its purchases. For an independent all-supplier search, call find_item_suppliers with mode new and the product keywords.',
        };
      }
      const { calculation, groupBy, limit, orderBy } = args;
      if (groupBy === 'line' && orderBy === 'lineCount') {
        return {
          status:
            'Each purchase line counts once. Rank individual lines by amount.',
        };
      }
      const stale = {
        status: 'The search changed before the calculation finished.',
      };
      try {
        const supplier = args.supplierNumber
          ? await request.resolveSupplier(args.supplierNumber)
          : undefined;
        if (!request.isCurrent()) {
          return stale;
        }
        if (requiresSupplier && !supplier) {
          return {
            status:
              'That supplier number was not found. Use find_suppliers or a supplier number returned in the ranking.',
          };
        }
        const selected = supplierScope(
          filters,
          refined.label,
          args.supplierMode,
          supplier,
          (number) =>
            supplier?.supplierNumber === number
              ? supplier.supplier
              : (client.resultScope('supplier-' + number)?.label ?? number)
        );
        if ('status' in selected) {
          return { status: selected.status };
        }
        const { label } = selected;
        const denominator =
          calculation === 'percent' && selected.subset
            ? denominatorFor(
                client,
                request.scope,
                args.denominatorResultId,
                refined.narrowed || selected.changed
              )
            : undefined;
        if (calculation === 'percent' && !denominator) {
          return {
            status:
              'Identify the earlier result whose net spend is the denominator. It must contain the selected purchases.',
          };
        }
        const result = await calculatePurchases({
          ...filters,
          groupBy,
          limit,
          orderBy,
        });
        if (!request.isCurrent()) {
          return stale;
        }
        let share: CalculationAnswer['denominator'];
        if (denominator) {
          const amount =
            denominator.amount ??
            (
              await calculatePurchases({
                ...denominator.filters,
                groupBy: 'summary',
                limit: 1,
                orderBy: 'amount',
              })
            ).amount;
          share = {
            amount,
            label: denominator.label,
            percent: amount === 0 ? null : (result.amount / amount) * 100,
            resultId: denominator.id,
          };
        }
        const resultId = request.complete(
          filters,
          label,
          {
            amount: result.amount,
            lineCount: result.lineCount,
          },
          selected.subset,
          [...(result.suppliers ?? []), ...(supplier ? [supplier] : [])]
        );
        if (!resultId) {
          return stale;
        }
        const displayedResultId =
          groupBy === 'line' &&
          result.lines.length > 0 &&
          result.lines.length < result.lineCount
            ? request.saveDisplayedRows(resultId, result.lines)
            : undefined;
        const data: CalculationAnswer = {
          ...(displayedResultId && { displayedResultId }),
          amount: result.amount,
          appliedFilters: appliedPurchaseFilters(filters),
          averageAmount: result.averageAmount,
          groups: result.groups,
          lineCount: result.lineCount,
          suppliers: result.suppliers ?? [],
          // Share only short item excerpts and the workbook row needed to check them.
          calculation,
          groupBy,
          label,
          limit,
          lines: result.lines.map(
            ({
              amount,
              categoryCode,
              categoryName,
              itemDescription,
              sourceRowId,
              supplier,
              supplierNumber,
            }) => ({
              amount,
              categoryCode,
              categoryName,
              itemDescription: itemDescription?.slice(0, 120) ?? null,
              sourceRowId,
              supplier,
              supplierNumber,
            })
          ),
          orderBy,
          resultId,
          ...(share && { denominator: share }),
        };
        return {
          data,
          display: {
            kind: 'purchase-calculation',
            props: {},
            suppressAssistantText: args.answerStyle !== 'text',
            visibility: 'inline',
          },
        };
      } catch {
        return {
          status:
            'Walter could not calculate this result. Retry with the same filters.',
        };
      }
    },
    name: 'calculate_purchases',
  };
}
