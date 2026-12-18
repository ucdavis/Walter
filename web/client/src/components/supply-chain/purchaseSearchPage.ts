import {
  findItemSuppliers,
  searchPurchaseLines,
  readSummary,
  type Category,
} from '@/queries/supplyChain.ts';

export function purchaseSearchPage(
  supplierNumber: string,
  category: Pick<Category, 'categoryCode'> | undefined,
  query: string,
  page: number,
  baseQuery?: string
) {
  const filter = category && { categoryCode: category.categoryCode };
  return {
    // The chat tool and its inline card share the same short-lived browser result.
    gcTime: 30_000,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      searchPurchaseLines(
        supplierNumber,
        filter,
        query,
        page,
        signal,
        baseQuery
      ),
    queryKey: [
      'supply-item-search',
      supplierNumber,
      filter,
      query,
      page,
      baseQuery,
    ],
    staleTime: 30_000,
  };
}

export function itemSupplierFirstPage(
  query: string,
  category?: Pick<Category, 'categoryCode'>,
  baseQuery?: string
) {
  const filter = category && { categoryCode: category.categoryCode };
  return {
    gcTime: 30_000,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      findItemSuppliers(query, filter, 1, signal, baseQuery),
    queryKey: ['supply-item-suppliers', query, filter, baseQuery],
    staleTime: 30_000,
  };
}

export function supplierSummary(supplierNumber: string) {
  return {
    gcTime: 30_000,
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      readSummary(supplierNumber, signal),
    queryKey: ['supply-summary', supplierNumber],
    staleTime: 30_000,
  };
}
