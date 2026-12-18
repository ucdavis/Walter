import type { AssistantRendererProps } from '@ucdavis/caes-ai-assistant-react';
import { useQuery } from '@tanstack/react-query';
import { useContext, useState } from 'react';
import { formatCurrency } from '@/lib/currency.ts';
import type { Category } from '@/queries/supplyChain.ts';
import { LineTable } from './Explorer.tsx';
import { InlineItemSuppliers } from './ItemSuppliers.tsx';
import { ProductReviewContext, ReviewedLines } from './ReviewedProducts.tsx';
import { itemSupplierFirstPage } from './purchaseSearchPage.ts';
import type { CategoryResult } from './matchedCategoryTool.ts';
import { categoryLabel, SelectionContext } from './selection.ts';

function CategorySources({
  category,
  result,
}: {
  category: Category;
  result: CategoryResult;
}) {
  const reviews = useContext(ProductReviewContext);
  const suppliers = useQuery({
    ...itemSupplierFirstPage(result.query, category, result.baseQuery),
    enabled: !result.reviewId && !result.supplier,
  });
  if (result.reviewId) {
    const review = reviews?.get(result.reviewId);
    return review ? (
      <ReviewedLines
        lines={review.lines.filter(
          (line) => line.categoryCode === category.categoryCode
        )}
      />
    ) : (
      <p role="alert">The reviewed purchase lines are no longer available.</p>
    );
  }
  if (result.supplier) {
    return (
      <LineTable
        baseQuery={result.baseQuery}
        category={category}
        lineCount={category.lineCount}
        query={result.query}
        supplierNumber={result.supplier.supplierNumber}
      />
    );
  }
  if (suppliers.isPending) {
    return <p role="status">Loading matching suppliers…</p>;
  }
  if (suppliers.isError) {
    return <p role="alert">Couldn’t load matching suppliers.</p>;
  }
  return (
    <InlineItemSuppliers
      data={{
        ...suppliers.data,
        baseQuery: result.baseQuery,
        category,
        query: result.query,
      }}
      fixedCategory
      props={{}}
    />
  );
}

export function InlineMatchedCategories({ data }: AssistantRendererProps) {
  const result = data as CategoryResult;
  const selection = useContext(SelectionContext);
  const [all, setAll] = useState(false);
  const [expandedCode, setExpandedCode] = useState<string | null>();
  const expanded = result.categories.find(
    (category) => category.categoryCode === expandedCode
  );
  const rows = all ? result.categories : result.categories.slice(0, 5);
  return (
    <section aria-label="Categories of matching purchases">
      <h3 className="supply-card-title">Categories for “{result.query}”</h3>
      {result.recommendation && <p>{result.recommendation}</p>}
      <p className="supply-caption">
        {result.supplier
          ? result.supplier.supplier + ' · ' + result.supplier.supplierNumber
          : 'All suppliers'}
        {result.excludedSupplier &&
          ' except ' + result.excludedSupplier.supplier}
        {result.category && ' · ' + categoryLabel(result.category)}
      </p>
      <p className="supply-total">
        {formatCurrency(result.amount)} net{' '}
        <span>
          across {result.lineCount.toLocaleString()}{' '}
          {result.reviewId ? 'reviewed' : 'matching'} purchase{' '}
          {result.lineCount === 1 ? 'line' : 'lines'}
        </span>
      </p>
      {rows.length > 0 ? (
        <table className="supply-table">
          <caption className="supply-caption text-left">
            {rows.length} of {result.categories.length} recorded categories by
            matching line count
          </caption>
          <thead>
            <tr>
              <th>Recorded category</th>
              <th>Lines</th>
              <th>Net spend</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((category) => (
              <tr key={JSON.stringify(category.categoryCode)}>
                <td>
                  <button
                    aria-expanded={expanded === category}
                    className="supply-link"
                    onClick={() => {
                      const next = expanded === category ? undefined : category;
                      setExpandedCode(next?.categoryCode);
                      if (result.resultId) {
                        selection?.focusCategory?.(result.resultId, next);
                      }
                    }}
                    type="button"
                  >
                    {categoryLabel(category)}
                  </button>
                </td>
                <td>{category.lineCount.toLocaleString()}</td>
                <td>{formatCurrency(category.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>No matching lines have a recorded category breakdown.</p>
      )}
      {result.categories.length > 5 && (
        <button
          aria-expanded={all}
          className="supply-link"
          onClick={() => {
            setAll(!all);
            if (expanded && result.resultId) {
              selection?.focusCategory?.(result.resultId);
            }
            setExpandedCode(undefined);
          }}
          type="button"
        >
          {all
            ? 'Show fewer categories'
            : 'Show all ' + result.categories.length + ' categories'}
        </button>
      )}
      {expanded && (
        <section
          aria-label="Category source lines"
          key={JSON.stringify(expanded.categoryCode)}
        >
          <h4 className="supply-card-title">
            Matching lines · {categoryLabel(expanded)}
          </h4>
          <CategorySources category={expanded} result={result} />
        </section>
      )}
    </section>
  );
}
