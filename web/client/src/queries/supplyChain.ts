import { fetchJson, postJson } from '@/lib/api.ts';

export interface Supplier {
  supplier: string;
  supplierNumber: string;
}

export interface Category {
  amount: number;
  categoryCode: string | null;
  categoryName: string | null;
  lineCount: number;
}

export interface Summary extends Supplier {
  amount: number;
  categories: Category[];
  lineCount: number;
}

export interface PurchaseLine extends Omit<Category, 'lineCount'> {
  itemDescription: string | null;
  poDescription: string | null;
  sourceRowId: number;
}

function read<T>(
  path: string,
  parameters: Record<string, string>,
  signal?: AbortSignal
) {
  return fetchJson<T>(
    `/api/supply-chain/${path}?${new URLSearchParams(parameters)}`,
    {},
    signal
  );
}

export function findSuppliers(query: string, signal?: AbortSignal) {
  return read<Supplier[]>('suppliers', { q: query }, signal);
}

export function resolveProductSupplier(
  supplier: string,
  query: string,
  baseQuery?: string
) {
  return read<{ choices: Supplier[]; match: Supplier | null }>(
    'product-supplier',
    { query, supplier, ...(baseQuery && { baseQuery }) }
  );
}

export function readSummary(supplierNumber: string, signal?: AbortSignal) {
  return read<Summary>('summary', { supplierNumber }, signal);
}

function categoryFilter(category: Pick<Category, 'categoryCode'> | undefined) {
  const filter: Record<string, string> = {};
  if (category) {
    if (category.categoryCode === null) {
      filter.uncategorized = 'true';
    } else {
      filter.categoryCode = category.categoryCode;
    }
  }
  return filter;
}

export function readLines(
  supplierNumber: string,
  category: Pick<Category, 'categoryCode'> | undefined,
  page: number,
  signal?: AbortSignal
) {
  return read<{ lines: PurchaseLine[]; page: number; pageSize: number }>(
    'lines',
    { supplierNumber, ...categoryFilter(category), page: String(page) },
    signal
  );
}

export interface PurchaseLineSearch {
  amount: number;
  lineCount: number;
  lines: PurchaseLine[];
  page: number;
  pageSize: number;
}

export function searchPurchaseLines(
  supplierNumber: string,
  category: Pick<Category, 'categoryCode'> | undefined,
  query: string,
  page: number,
  signal?: AbortSignal,
  baseQuery?: string
) {
  return read<PurchaseLineSearch>(
    'lines/search',
    {
      supplierNumber,
      ...categoryFilter(category),
      ...(baseQuery && { baseQuery }),
      page: String(page),
      query,
    },
    signal
  );
}

export interface MatchedCategories {
  amount: number;
  categories: Category[];
  lineCount: number;
}

export function readMatchedCategories(
  query: string,
  filters: {
    baseQuery?: string;
    category?: Pick<Category, 'categoryCode'>;
    supplierNumber?: string;
  } = {},
  signal?: AbortSignal
) {
  return read<MatchedCategories>(
    'matched-categories',
    {
      query,
      ...(filters.baseQuery && { baseQuery: filters.baseQuery }),
      ...(filters.supplierNumber !== undefined && {
        supplierNumber: filters.supplierNumber,
      }),
      ...categoryFilter(filters.category),
    },
    signal
  );
}

export interface ItemSupplier extends Supplier {
  amount: number;
  exampleCategoryName?: string | null;
  exampleItemDescription?: string | null;
  lineCount: number;
}

export interface ItemSupplierPage {
  amount: number;
  categories: Category[];
  leaderDifference: number | null;
  lineCount: number;
  page: number;
  pageSize: number;
  supplierCount: number;
  suppliers: ItemSupplier[];
}

export function findItemSuppliers(
  query: string,
  category?: Pick<Category, 'categoryCode'>,
  page = 1,
  signal?: AbortSignal,
  baseQuery?: string
) {
  return read<ItemSupplierPage>(
    'item-suppliers',
    {
      ...(baseQuery && { baseQuery }),
      page: String(page),
      query,
      ...categoryFilter(category),
    },
    signal
  );
}

export interface ProductEvidenceLine extends Supplier {
  amount: number;
  categoryCode: string | null;
  categoryName: string | null;
  itemEvidence: string | null;
  sourceRowId: number;
}

export function readProductEvidence(
  terms: string[],
  filters: {
    category?: Pick<Category, 'categoryCode'>;
    excludeSupplierNumber?: string;
    supplierNumber?: string;
  } = {}
) {
  const params = new URLSearchParams(categoryFilter(filters.category));
  if (filters.excludeSupplierNumber) {
    params.set('excludeSupplierNumber', filters.excludeSupplierNumber);
  }
  if (filters.supplierNumber) {
    params.set('supplierNumber', filters.supplierNumber);
  }
  for (const term of terms) {
    params.append('terms', term);
  }
  return fetchJson<{
    candidateLineCount: number;
    lines: ProductEvidenceLine[];
  }>('/api/supply-chain/product-evidence?' + params);
}

export interface PurchaseCalculationRequest {
  baseQuery?: string;
  categoryCode?: string;
  excludedSupplierNumbers?: string[];
  excludeTerms?: string[];
  groupBy: 'summary' | 'category' | 'line' | 'supplier';
  includeTerms?: string[];
  limit: number;
  maxAmount?: number;
  maxInclusive?: boolean;
  minAmount?: number;
  minInclusive?: boolean;
  orderBy: 'amount' | 'lineCount';
  query?: string;
  sourceRowIds?: number[];
  supplierNumber?: string;
  uncategorized?: boolean;
}

export type CalculationLine = Supplier & Omit<PurchaseLine, 'poDescription'>;

export interface PurchaseCalculationResult {
  amount: number;
  averageAmount: number | null;
  groups: Category[];
  lineCount: number;
  lines: CalculationLine[];
  suppliers: (Supplier & Pick<Category, 'amount' | 'lineCount'>)[];
}

export function calculatePurchases(
  request: PurchaseCalculationRequest,
  signal?: AbortSignal
) {
  return postJson<PurchaseCalculationResult>(
    '/api/supply-chain/calculate',
    request,
    signal
  );
}
