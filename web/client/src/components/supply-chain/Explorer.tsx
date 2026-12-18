import {
  categoryLabel,
  SelectionContext,
  type CategoryScope,
} from './selection.ts';
import { purchaseSearchPage, supplierSummary } from './purchaseSearchPage.ts';
import { useQuery } from '@tanstack/react-query';
import { useContext, useId, useState } from 'react';
import type { AssistantRendererProps } from '@ucdavis/caes-ai-assistant-react';
import { formatCurrency } from '@/lib/currency.ts';
import {
  findSuppliers,
  readLines,
  type Category,
  type Supplier,
} from '@/queries/supplyChain.ts';

export function LineTable({
  baseQuery,
  category,
  lineCount,
  query,
  supplierNumber,
}: {
  baseQuery?: string;
  category?: Pick<Category, 'categoryName' | 'categoryCode'>;
  lineCount: number;
  query?: string;
  supplierNumber: string;
}) {
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState(false);
  const result = useQuery(
    query
      ? purchaseSearchPage(supplierNumber, category, query, page, baseQuery)
      : {
          gcTime: 0,
          queryFn: ({ signal }: { signal: AbortSignal }) =>
            readLines(supplierNumber, category, page, signal),
          queryKey: ['supply-lines', supplierNumber, category, page],
        }
  );
  const data = result.data;
  const pages = data ? Math.ceil(lineCount / data.pageSize) : 0;
  const previewSize = 5;
  const goTo = (next: number) => {
    setExpanded(false);
    setPage(next);
  };
  return (
    <section aria-label="Purchase lines" className="supply-lines">
      {result.isPending && <p role="status">Loading purchase lines…</p>}
      {result.isError && <p role="alert">Couldn’t load purchase lines.</p>}
      {data && (
        <>
          <table className="supply-table supply-line-table">
            <caption className="sr-only">Purchase lines, page {page}</caption>
            <thead>
              <tr>
                <th>Item / purchase order description</th>
                <th>Line amount</th>
              </tr>
            </thead>
            <tbody>
              {(expanded ? data.lines : data.lines.slice(0, previewSize)).map(
                (line) => (
                  <tr key={line.sourceRowId}>
                    <td>
                      <strong>
                        {line.itemDescription ||
                          line.poDescription ||
                          'No description'}
                      </strong>
                      {line.itemDescription &&
                        line.poDescription &&
                        line.poDescription !== line.itemDescription && (
                          <details className="supply-po-description">
                            <summary>PO description</summary>
                            <p>{line.poDescription}</p>
                          </details>
                        )}
                      <small>{categoryLabel(line)}</small>
                      <small>Source row {line.sourceRowId}</small>
                    </td>
                    <td>{formatCurrency(line.amount)}</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
          {data.lines.length > previewSize && (
            <button
              className="supply-link"
              onClick={() => setExpanded(!expanded)}
              type="button"
            >
              {expanded
                ? 'Show fewer lines'
                : `Show all ${data.lines.length} lines on this page`}
            </button>
          )}
          {pages > 1 && (
            <nav aria-label="Purchase line pages" className="supply-pagination">
              <button
                className="btn btn-sm"
                disabled={page === 1}
                onClick={() => goTo(page - 1)}
                type="button"
              >
                Previous
              </button>
              <span aria-live="polite">
                Page {page} of {pages.toLocaleString()}
              </span>
              <button
                className="btn btn-sm"
                disabled={page >= pages}
                onClick={() => goTo(page + 1)}
                type="button"
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export function SupplierDetails({
  onClear,
  pickerId,
  supplier,
}: {
  onClear?: () => void;
  pickerId: string;
  supplier: Supplier;
}) {
  const { select } = useContext(SelectionContext)!;
  const [visibleCategories, setVisibleCategories] = useState(5);
  const [lines, setLines] = useState<{ category?: CategoryScope }>();
  const summary = useQuery(supplierSummary(supplier.supplierNumber));
  function showLines(category?: CategoryScope) {
    setLines({ category });
    select({ category, pickerId, supplier });
  }
  if (summary.isPending) {
    return <p role="status">Loading supplier totals…</p>;
  }
  if (summary.isError) {
    return (
      <p role="alert">
        Couldn’t load supplier totals.{' '}
        <button
          className="supply-link"
          onClick={() => void summary.refetch()}
          type="button"
        >
          Try again
        </button>
      </p>
    );
  }
  const category = summary.data.categories.find(
    (item) => item.categoryCode === lines?.category?.categoryCode
  );
  return (
    <section aria-label="Supplier summary" className="supply-summary">
      <h2 className="supply-card-title">
        All purchases from {supplier.supplier}
      </h2>
      <p className="supply-caption">
        Supplier {supplier.supplierNumber} ·{' '}
        {summary.data.categories.length.toLocaleString()}{' '}
        {summary.data.categories.length === 1 ? 'category' : 'categories'}
      </p>
      <p className="supply-total">
        {formatCurrency(summary.data.amount)}{' '}
        <span>
          net across {summary.data.lineCount.toLocaleString()} purchase lines
        </span>
      </p>
      <button
        className="btn btn-sm mt-2"
        onClick={() => showLines()}
        type="button"
      >
        View all purchase lines
      </button>
      {onClear && (
        <button className="supply-link ml-3" onClick={onClear} type="button">
          Clear selection
        </button>
      )}
      <div className="mt-3">
        <table className="supply-table">
          <caption className="supply-caption text-left">
            Categories ranked by net spend
          </caption>
          <thead>
            <tr>
              <th>Category</th>
              <th>Lines</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {summary.data.categories.slice(0, visibleCategories).map((item) => (
              <tr key={JSON.stringify(item.categoryCode)}>
                <td>
                  <button
                    aria-pressed={category?.categoryCode === item.categoryCode}
                    className="supply-link text-left"
                    onClick={() => showLines(item)}
                    type="button"
                  >
                    {categoryLabel(item)}
                  </button>
                </td>
                <td>{item.lineCount.toLocaleString()}</td>
                <td>{formatCurrency(item.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {visibleCategories < summary.data.categories.length && (
        <button
          className="supply-link"
          onClick={() => setVisibleCategories(visibleCategories + 10)}
          type="button"
        >
          Show more categories (
          {summary.data.categories.length - visibleCategories} remaining)
        </button>
      )}
      {lines?.category && !category && (
        <p role="status">This category is no longer available.</p>
      )}
      {lines && (!lines.category || category) && (
        <section className="supply-lines">
          <h3 className="supply-card-title">
            Purchase lines ·{' '}
            {category ? categoryLabel(category) : 'All categories'}
          </h3>
          {category && (
            <p className="supply-caption">
              {category.lineCount.toLocaleString()} lines totaling{' '}
              {formatCurrency(category.amount)}
            </p>
          )}
          <LineTable
            category={category}
            key={JSON.stringify([
              supplier.supplierNumber,
              category ? [category.categoryCode] : [],
            ])}
            lineCount={(category ?? summary.data).lineCount}
            supplierNumber={supplier.supplierNumber}
          />
        </section>
      )}
    </section>
  );
}

export function InlineSupplierOverview({ data }: AssistantRendererProps) {
  const pickerId = useId();
  const supplier = data as Supplier;
  return (
    <SupplierDetails
      key={supplier.supplierNumber}
      pickerId={pickerId}
      supplier={supplier}
    />
  );
}

function Matches({
  pickerId,
  suppliers,
}: {
  pickerId: string;
  suppliers: Supplier[];
}) {
  const context = useContext(SelectionContext)!;
  return (
    <div>
      {suppliers.length === 0 && <p>No matching suppliers.</p>}
      <ul className="supply-matches">
        {suppliers.map((supplier) => {
          const selected =
            context.selection?.pickerId === pickerId &&
            context.selection.supplier.supplierNumber ===
              supplier.supplierNumber;
          return (
            <li key={supplier.supplierNumber}>
              <button
                aria-pressed={selected}
                className="btn btn-sm"
                onClick={() =>
                  context.select(selected ? undefined : { pickerId, supplier })
                }
                type="button"
              >
                {supplier.supplier} · {supplier.supplierNumber}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function InlineSupplierMatches({ data }: AssistantRendererProps) {
  const pickerId = useId();
  const context = useContext(SelectionContext)!;
  return (
    <div className="space-y-2">
      {Array.isArray(data) && data.length > 0 && <p>Choose a supplier</p>}
      <Matches pickerId={pickerId} suppliers={data as Supplier[]} />
      {context.selection?.pickerId === pickerId && (
        <SupplierDetails
          key={context.selection.supplier.supplierNumber}
          onClear={() => context.select()}
          pickerId={context.selection.pickerId}
          supplier={context.selection.supplier}
        />
      )}
    </div>
  );
}

export function SupplierPicker() {
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const context = useContext(SelectionContext)!;
  const matches = useQuery({
    enabled: Boolean(query),
    gcTime: 0,
    queryFn: ({ signal }) => findSuppliers(query, signal),
    queryKey: ['supply-suppliers', query],
  });
  return (
    <section aria-label="Supplier lookup" className="supply-picker">
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(input.trim());
        }}
      >
        <label className="grid min-w-0 flex-1 gap-1 text-sm font-semibold">
          Supplier name or number
          <input
            className="input input-bordered w-full"
            maxLength={100}
            onChange={(event) => setInput(event.target.value)}
            placeholder="e.g. Amazon"
            value={input}
          />
        </label>
        <button
          className="btn btn-primary"
          disabled={!input.trim()}
          type="submit"
        >
          Find suppliers
        </button>
      </form>
      {query && matches.isPending && <p role="status">Searching suppliers…</p>}
      {matches.isError && <p role="alert">Couldn’t search suppliers.</p>}
      {matches.data && <Matches pickerId="direct" suppliers={matches.data} />}
      {context.selection?.pickerId === 'direct' && (
        <SupplierDetails
          key={context.selection.supplier.supplierNumber}
          onClear={() => context.select()}
          pickerId={context.selection.pickerId}
          supplier={context.selection.supplier}
        />
      )}
    </section>
  );
}
