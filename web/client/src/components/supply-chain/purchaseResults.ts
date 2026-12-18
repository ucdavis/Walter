import type {
  PurchaseCalculationRequest,
  Supplier,
} from '@/queries/supplyChain.ts';
import { categoryLabel, type CategoryScope } from './selection.ts';

export type PurchaseResultFilters = Omit<
  PurchaseCalculationRequest,
  'groupBy' | 'orderBy' | 'limit'
>;

export function appliedPurchaseFilters(filters: PurchaseResultFilters) {
  const { sourceRowIds, ...criteria } = filters;
  // Chat messages round-trip through JSON. Omit absent fields and keep fixed row IDs local.
  return {
    ...Object.fromEntries(
      Object.entries(criteria).filter(([, value]) => value !== undefined)
    ),
    ...(sourceRowIds && { savedLineCount: sourceRowIds.length }),
  };
}

export interface PurchaseResultScope {
  amount?: number;
  filters: PurchaseResultFilters;
  id: string;
  label: string;
  lineCount?: number;
  parentId?: string;
}

export type ResultTotals = Pick<PurchaseResultScope, 'amount' | 'lineCount'>;

export function recordedCategory(
  category?: CategoryScope
): PurchaseResultFilters {
  if (!category) {
    return {};
  }
  return category.categoryCode === null
    ? { uncategorized: true }
    : { categoryCode: category.categoryCode };
}

export function resultLabel(
  product?: string,
  supplier?: string,
  category?: CategoryScope
) {
  return [
    product,
    supplier ?? 'All suppliers',
    category && categoryLabel(category),
  ]
    .filter(Boolean)
    .join(' · ');
}

// IDs live in this chat. Keeping the rows here lets the model refer to a reviewed
// set without copying its source records into every subsequent user message.
export class PurchaseResults {
  private readonly saved = new Map<string, PurchaseResultScope>();
  private readonly suppliers = new Map<string, PurchaseResultScope>();
  private sequence = 0;
  currentId?: string;

  get(id: string) {
    const key = id === 'current' ? (this.currentId ?? '') : id;
    return this.saved.get(key) ?? this.suppliers.get(key);
  }

  rememberSupplier({ supplier, supplierNumber }: Supplier) {
    const id = 'supplier-' + supplierNumber;
    this.suppliers.set(id, {
      filters: { supplierNumber },
      id,
      label: supplier,
    });
    return id;
  }

  save(
    filters: PurchaseResultFilters,
    label: string,
    totals?: ResultTotals,
    parentId?: string,
    focus = true
  ) {
    const id = 'result-' + ++this.sequence;
    const result = {
      filters,
      id,
      label,
      ...totals,
      ...(parentId && { parentId }),
    };
    this.saved.set(id, result);
    if (focus) {
      this.currentId = id;
    }
    return result;
  }

  context() {
    if (!this.saved.size) {
      return undefined;
    }
    const recent = [...this.saved.values()].slice(-10);
    const current = this.get('current');
    if (current && !recent.includes(current)) {
      recent.push(current);
    }
    return {
      currentResultId: this.currentId ?? null,
      // Resolving a name also makes its full supplier available as a basis for a
      // new category calculation. Keep these separate from the buyer's actual answers.
      recent: recent.map(({ filters, ...result }) => {
        const { sourceRowIds, ...criteria } = filters;
        return {
          ...result,
          filters: criteria,
          ...(sourceRowIds && { savedLineCount: sourceRowIds.length }),
        };
      }),
      supplierScopes: [
        ...new Set(recent.map((result) => result.filters.supplierNumber)),
      ].flatMap((number) => {
        const ref = number && this.suppliers.get('supplier-' + number);
        return ref ? [{ id: ref.id, supplier: ref.label }] : [];
      }),
    };
  }

  reset() {
    this.saved.clear();
    this.suppliers.clear();
    this.currentId = undefined;
  }
}
