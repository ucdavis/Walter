import { useQuery, useQueryClient } from '@tanstack/react-query';
import { itemSupplierFirstPage } from './purchaseSearchPage.ts';
import type { AssistantRendererProps } from '@ucdavis/caes-ai-assistant-react';
import { Fragment, useContext, useId, useState } from 'react';
import { formatCurrency } from '@/lib/currency.ts';
import {
  findItemSuppliers,
  type ItemSupplierPage,
} from '@/queries/supplyChain.ts';

import { LineTable, SupplierDetails } from './Explorer.tsx';
import {
  categoryLabel,
  comparisonSummary,
  SelectionContext,
  type CategoryScope,
} from './selection.ts';

function categoryOptions(
  categories: CategoryScope[],
  selected?: CategoryScope
) {
  // A broadened search can keep a category with zero matching lines.
  if (
    selected &&
    !categories.some((item) => item.categoryCode === selected.categoryCode)
  ) {
    return [selected, ...categories];
  }
  return categories;
}

export function InlineItemSuppliers({
  data,
  fixedCategory = false,
}: AssistantRendererProps & { fixedCategory?: boolean }) {
  const initial = data as Omit<ItemSupplierPage, 'categories'> & {
    baseQuery?: string;
    category?: CategoryScope;
    query: string;
  };
  const { baseQuery, query } = initial;
  const client = useQueryClient();
  const pickerId = useId();
  const { beginComparison, select, selection } = useContext(SelectionContext)!;
  const [results, setResults] = useState(
    initial as Omit<ItemSupplierPage, 'categories'>
  );
  const [leaders, setLeaders] = useState(() => initial.suppliers.slice(0, 2));
  const [category, setCategory] = useState<CategoryScope | undefined>(
    initial.category
  );
  const facets = useQuery(itemSupplierFirstPage(query, category, baseQuery));
  const categories = categoryOptions(facets.data?.categories ?? [], category);
  const [expanded, setExpanded] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function changePage(page: number, facet?: CategoryScope) {
    const complete = beginComparison();
    setLoading(true);
    setError(false);
    try {
      const next =
        page === 1
          ? await client.fetchQuery(
              itemSupplierFirstPage(query, facet, baseQuery)
            )
          : await findItemSuppliers(query, facet, page, undefined, baseQuery);
      const top = page === 1 ? next.suppliers.slice(0, 2) : leaders;
      if (!complete(comparisonSummary(query, next, top, facet, baseQuery))) {
        return;
      }
      setLeaders(top);
      setExpanded(undefined);
      setCategory(facet);
      setResults(next);
    } catch {
      // The previous page remains visible if the request fails.
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  const offset = (results.page - 1) * results.pageSize;
  const pages = Math.ceil(results.supplierCount / results.pageSize);
  return (
    <section
      aria-label="Suppliers with matching purchase lines"
      className="space-y-2"
    >
      <h3 className="supply-card-title">
        {results.supplierCount.toLocaleString()}{' '}
        {results.supplierCount === 1 ? 'supplier' : 'suppliers'} with purchases
        matching the keywords “{query}”
      </h3>
      {category && <p className="supply-caption">{categoryLabel(category)}</p>}
      <p className="supply-total">
        {formatCurrency(results.amount)} net{' '}
        <span>
          across {results.lineCount.toLocaleString()} matching purchase lines
        </span>
      </p>
      {pages > 1 && (
        <p>
          Showing {results.suppliers.length === 1 ? 'supplier' : 'suppliers'}{' '}
          {(offset + 1).toLocaleString()}
          {results.suppliers.length > 1 &&
            `–${(offset + results.suppliers.length).toLocaleString()}`}{' '}
          of {results.supplierCount.toLocaleString()}.
        </p>
      )}
      {results.leaderDifference !== null && leaders.length === 2 && (
        <p className="text-sm">
          {results.leaderDifference === 0 ? (
            <>
              {leaders[0].supplier} and {leaders[1].supplier} tie for first by
              net spend.
            </>
          ) : (
            <>
              We spent{' '}
              <strong>{formatCurrency(results.leaderDifference)}</strong> more
              with {leaders[0].supplier} than with {leaders[1].supplier} on
              matching lines.
            </>
          )}
        </p>
      )}
      {facets.isError && (
        <p role="alert">
          Couldn’t load categories.{' '}
          <button
            className="supply-link"
            onClick={() => void facets.refetch()}
            type="button"
          >
            Try again
          </button>
        </p>
      )}
      {!fixedCategory && categories.length > 0 && (
        <label className="grid gap-1 text-sm">
          Category
          <select
            className="select select-bordered w-full"
            disabled={loading}
            onChange={(event) =>
              void changePage(1, categories[Number(event.target.value)])
            }
            value={
              category
                ? categories.findIndex(
                    (item) => item.categoryCode === category.categoryCode
                  )
                : -1
            }
          >
            <option value={-1}>All categories</option>
            {categories.map((item, index) => (
              <option key={JSON.stringify(item.categoryCode)} value={index}>
                {categoryLabel(item)}
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && <p role="status">Loading comparison…</p>}
      {error && (
        <p role="alert">
          Couldn’t load the requested comparison. Please try again.
        </p>
      )}
      {results.suppliers.length > 0 && (
        <table className="supply-table">
          <caption className="sr-only">Suppliers ranked by net spend</caption>
          <thead>
            <tr>
              <th>Supplier</th>
              <th>Lines</th>
              <th>Net spend</th>
            </tr>
          </thead>
          <tbody>
            {results.suppliers.map((supplier, index) => {
              const { amount, lineCount, supplierNumber } = supplier;
              const example =
                results.page === 1
                  ? (facets.data?.suppliers.find(
                      (row) => row.supplierNumber === supplierNumber
                    ) ?? supplier)
                  : supplier;
              const open = expanded === supplierNumber;
              const overviewOpen =
                selection?.pickerId === pickerId &&
                selection.supplier.supplierNumber === supplierNumber;
              return (
                <Fragment key={supplierNumber}>
                  <tr
                    className={
                      overviewOpen ? 'supply-open-supplier' : undefined
                    }
                  >
                    <td>
                      <strong>
                        {offset + index + 1}. {supplier.supplier}
                      </strong>
                      <small className="block">{supplierNumber}</small>
                      {example?.exampleItemDescription && (
                        <small className="block">
                          Example item: {example.exampleItemDescription}
                        </small>
                      )}
                      {example?.exampleCategoryName && (
                        <small className="block">
                          Matched category: {example.exampleCategoryName}
                        </small>
                      )}
                      <div className="flex flex-wrap gap-x-3">
                        <button
                          aria-expanded={open}
                          aria-label={`${open ? 'Hide' : 'Show'} matching lines for ${supplier.supplier}`}
                          className="supply-link"
                          disabled={loading}
                          onClick={() => {
                            setExpanded(open ? undefined : supplierNumber);
                            beginComparison()(
                              comparisonSummary(
                                query,
                                results,
                                leaders,
                                category,
                                baseQuery
                              )
                            );
                          }}
                          type="button"
                        >
                          {open ? 'Hide matching lines' : 'Show matching lines'}
                        </button>
                        <button
                          aria-expanded={overviewOpen}
                          aria-label={`${overviewOpen ? 'Close supplier overview for' : 'Explore supplier'} ${supplier.supplier}`}
                          className="supply-link"
                          disabled={loading}
                          onClick={() => {
                            if (overviewOpen) {
                              beginComparison()(
                                comparisonSummary(
                                  query,
                                  results,
                                  leaders,
                                  category,
                                  baseQuery
                                )
                              );
                            } else {
                              setExpanded(undefined);
                              select({
                                pickerId,
                                supplier: {
                                  supplier: supplier.supplier,
                                  supplierNumber,
                                },
                              });
                            }
                          }}
                          type="button"
                        >
                          {overviewOpen
                            ? 'Close supplier overview'
                            : 'Explore supplier'}
                        </button>
                      </div>
                    </td>
                    <td>{lineCount.toLocaleString()}</td>
                    <td>{formatCurrency(amount)}</td>
                  </tr>
                  {overviewOpen && (
                    <tr>
                      <td
                        className="supply-example-cell supply-overview-cell"
                        colSpan={3}
                      >
                        <SupplierDetails
                          pickerId={pickerId}
                          supplier={selection.supplier}
                        />
                      </td>
                    </tr>
                  )}
                  {open && (
                    <tr>
                      <td className="supply-example-cell" colSpan={3}>
                        <LineTable
                          baseQuery={baseQuery}
                          category={category}
                          lineCount={lineCount}
                          query={query}
                          supplierNumber={supplierNumber}
                        />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      )}
      {pages > 1 && (
        <nav
          aria-label="Supplier comparison pages"
          className="supply-pagination"
        >
          <button
            className="btn btn-sm"
            disabled={loading || results.page === 1}
            onClick={() => void changePage(results.page - 1, category)}
            type="button"
          >
            Previous suppliers
          </button>
          <span>
            Page {results.page} of {pages}
          </span>
          <button
            className="btn btn-sm"
            disabled={loading || results.page >= pages}
            onClick={() => void changePage(results.page + 1, category)}
            type="button"
          >
            Next suppliers
          </button>
        </nav>
      )}
    </section>
  );
}
