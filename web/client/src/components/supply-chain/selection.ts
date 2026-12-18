import type { PurchaseResultScope } from './purchaseResults.ts';
import { createContext } from 'react';
import type { ProductReviewSummary } from './scopedAssistantClient.ts';
import type {
  Category,
  ItemSupplierPage,
  ItemSupplier,
  Supplier,
  ProductEvidenceLine,
} from '@/queries/supplyChain.ts';

export type CategoryScope = Pick<Category, 'categoryCode' | 'categoryName'>;

export function categoryLabel(
  category: Pick<Category, 'categoryCode' | 'categoryName'>
) {
  const { categoryCode, categoryName } = category;
  if (
    categoryCode === 'GIFTCARD' &&
    (!categoryName || categoryName === categoryCode)
  ) {
    return 'Gift cards (GIFTCARD)';
  }
  if (categoryCode && categoryName && categoryCode !== categoryName) {
    return `${categoryName} (${categoryCode})`;
  }
  return categoryName ?? categoryCode ?? 'Uncategorized';
}

export interface Selection {
  category?: CategoryScope;
  pickerId: string;
  supplier: Supplier;
}

export interface ViewedComparison
  extends Pick<
    ItemSupplierPage,
    'amount' | 'lineCount' | 'leaderDifference' | 'supplierCount'
  > {
  baseQuery?: string;
  category: Pick<Category, 'categoryCode' | 'categoryName'> | null;
  leaders: ItemSupplier[];
  query: string;
}

// Keyword comparison results and context contain only supplier aggregates.
export function supplierTotals({
  amount,
  lineCount,
  supplier,
  supplierNumber,
}: ItemSupplier) {
  return { amount, lineCount, supplier, supplierNumber };
}

export function comparisonSummary(
  query: string,
  results: Omit<ItemSupplierPage, 'categories'>,
  leaders: ItemSupplier[],
  category?: CategoryScope,
  baseQuery?: string
): ViewedComparison {
  const { amount, leaderDifference, lineCount, supplierCount } = results;
  return {
    amount,
    ...(baseQuery && { baseQuery }),
    category: category
      ? {
          categoryCode: category.categoryCode,
          categoryName: category.categoryName,
        }
      : null,
    leaderDifference,
    leaders: leaders.map(supplierTotals),
    lineCount,
    query,
    supplierCount,
  };
}

export const SelectionContext = createContext<
  | {
      beginComparison: () => (summary: ViewedComparison) => boolean;
      focusCategory?: (parentId: string, category?: Category) => void;
      restoreReview: (
        summary: ProductReviewSummary,
        pickerId: string,
        lines?: ProductEvidenceLine[]
      ) => void;
      resultScope?: (id: string) => PurchaseResultScope | undefined;
      select: (selection?: Selection) => void;
      selection: Selection | undefined;
    }
  | undefined
>(undefined);
