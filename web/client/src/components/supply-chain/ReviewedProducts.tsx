import { ChevronRightIcon } from '@heroicons/react/20/solid';
import type { AssistantRendererProps } from '@ucdavis/caes-ai-assistant-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useId, useState } from 'react';
import { formatCurrency } from '@/lib/currency.ts';
import type {
  ItemSupplierPage,
  ProductEvidenceLine,
} from '@/queries/supplyChain.ts';
import { SourceLine } from './SupplierAnalysis.tsx';
import { SupplierDetails } from './Explorer.tsx';
import { InlineItemSuppliers } from './ItemSuppliers.tsx';
import type { ReviewedProduct } from './productReview.ts';
import { itemSupplierFirstPage } from './purchaseSearchPage.ts';
import {
  categoryLabel,
  comparisonSummary,
  SelectionContext,
} from './selection.ts';

import './reviewed-products.css';

export const ProductReviewContext = createContext<
  Map<string, ReviewedProduct> | undefined
>(undefined);

export function ReviewedLines({ lines }: { lines: ProductEvidenceLine[] }) {
  const [source, setSource] = useState<number>();
  return (
    <ul className="list-disc pl-5">
      {lines.map((line) => (
        <li key={line.sourceRowId}>
          {line.itemEvidence || 'Item description unavailable'}
          <small className="block">
            {categoryLabel(line)} · {formatCurrency(line.amount)} ·{' '}
            <button
              aria-expanded={source === line.sourceRowId}
              className="supply-link"
              onClick={() =>
                setSource(
                  source === line.sourceRowId ? undefined : line.sourceRowId
                )
              }
              type="button"
            >
              Source row {line.sourceRowId}
            </button>
          </small>
          {source === line.sourceRowId && (
            <SourceLine
              rowId={line.sourceRowId}
              supplierNumber={line.supplierNumber}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function supplierTotals(lines: ProductEvidenceLine[]) {
  const groups = new Map<
    string,
    { cents: number; lines: ProductEvidenceLine[] }
  >();
  let totalCents = 0;
  for (const line of lines) {
    const cents = Math.round(line.amount * 100);
    const group = groups.get(line.supplierNumber) ?? { cents: 0, lines: [] };
    group.cents += cents;
    group.lines.push(line);
    groups.set(line.supplierNumber, group);
    totalCents += cents;
  }
  const suppliers = [...groups.values()].sort(
    (a, b) =>
      b.cents - a.cents ||
      a.lines[0].supplierNumber.localeCompare(b.lines[0].supplierNumber)
  );
  return { suppliers, totalCents };
}

function ReviewedSupplier({
  cents,
  lines,
  pickerId,
}: {
  cents: number;
  lines: ProductEvidenceLine[];
  pickerId: string;
}) {
  const { select, selection } = useContext(SelectionContext)!;
  const { supplier, supplierNumber } = lines[0];
  const selected =
    selection?.pickerId === pickerId &&
    selection.supplier.supplierNumber === supplierNumber;
  return (
    <details className="reviewed-supplier">
      <summary>
        <ChevronRightIcon aria-hidden="true" />
        <span className="reviewed-supplier-name">{supplier}</span>
        <span className="reviewed-supplier-count">
          {lines.length} {lines.length === 1 ? 'line' : 'lines'}
        </span>
        <strong>{formatCurrency(cents / 100)}</strong>
      </summary>
      <div className="reviewed-supplier-evidence">
        <ReviewedLines lines={lines} />
        <button
          aria-expanded={selected}
          className="supply-link"
          onClick={() =>
            select(
              selected
                ? undefined
                : { pickerId, supplier: { supplier, supplierNumber } }
            )
          }
          type="button"
        >
          {selected ? 'Close supplier overview' : 'Explore supplier'} {supplier}{' '}
          · {supplierNumber}
        </button>
        {selected && (
          <SupplierDetails
            pickerId={pickerId}
            supplier={{ supplier, supplierNumber }}
          />
        )}
      </div>
    </details>
  );
}

function ReviewedMatches({
  pickerId,
  review,
}: {
  pickerId: string;
  review: ReviewedProduct;
}) {
  const [showAll, setShowAll] = useState(false);
  const { suppliers, totalCents } = supplierTotals(review.lines);
  return (
    <>
      {review.lines.length > 0 ? (
        <p className="reviewed-total">
          <strong>{formatCurrency(totalCents / 100)}</strong> net in{' '}
          {review.lines.length} reviewed{' '}
          {review.lines.length === 1 ? 'match' : 'matches'} from{' '}
          {suppliers.length} {suppliers.length === 1 ? 'supplier' : 'suppliers'}
          .
        </p>
      ) : (
        <p>No product matches in the reviewed lines.</p>
      )}
      <p className="supply-caption">
        Reviewed {review.reviewedCount.toLocaleString()} of{' '}
        {review.candidateLineCount.toLocaleString()}{' '}
        {review.refinedFrom
          ? 'previously matched lines for “' + review.refinedFrom + '”'
          : 'candidate lines'}
        {review.excludedSupplier &&
          ' excluding ' + review.excludedSupplier.supplier}
        {review.supplier && ' from ' + review.supplier.supplier}
        {review.category && ' in ' + categoryLabel(review.category)}.
      </p>
      {suppliers.length > 0 && (
        <div
          aria-label="Suppliers ranked by reviewed net spend"
          className="reviewed-suppliers"
          role="group"
        >
          {suppliers
            .slice(0, showAll ? undefined : 5)
            .map(({ cents, lines }) => (
              <ReviewedSupplier
                cents={cents}
                key={lines[0].supplierNumber}
                lines={lines}
                pickerId={pickerId}
              />
            ))}
          {suppliers.length > 5 && (
            <button
              aria-expanded={showAll}
              className="supply-link"
              onClick={() => setShowAll(!showAll)}
              type="button"
            >
              {showAll
                ? 'Show fewer suppliers'
                : 'Show ' +
                  (suppliers.length - 5) +
                  (suppliers.length === 6
                    ? ' more supplier'
                    : ' more suppliers')}
            </button>
          )}
        </div>
      )}
    </>
  );
}

function KeywordComparisonLink({
  compareKeywords,
  loading,
  query,
  review,
}: {
  compareKeywords: () => Promise<void>;
  loading: boolean;
  query: string;
  review?: ReviewedProduct;
}) {
  const showKeywordTotals = Boolean(
    review &&
      !review.supplier &&
      !review.excludedSupplier &&
      !review.refinedFrom &&
      !review.category
  );
  const keywords = useQuery({
    ...itemSupplierFirstPage(query, review?.category),
    enabled: showKeywordTotals,
    refetchOnWindowFocus: false,
  });
  const keywordTotals = showKeywordTotals ? keywords.data : undefined;
  const comparisonLabel = review?.excludedSupplier
    ? 'Compare keyword matches for “' +
      query +
      '” across all suppliers, including ' +
      review.excludedSupplier.supplier
    : review?.supplier
      ? 'Compare keyword matches for “' + query + '” across all suppliers'
      : 'Compare all keyword matches for “' + query + '”';
  const comparisonScopeLabel =
    comparisonLabel +
    (review?.category ? ' in ' + categoryLabel(review.category) : '');
  return (
    <div className="reviewed-keywords">
      {keywordTotals && (
        <span>
          All “{query}” keyword matches ·{' '}
          <strong>{formatCurrency(keywordTotals.amount)} net</strong> ·{' '}
          {keywordTotals.lineCount.toLocaleString()}{' '}
          {keywordTotals.lineCount === 1 ? 'line' : 'lines'} ·{' '}
          {keywordTotals.supplierCount.toLocaleString()}{' '}
          {keywordTotals.supplierCount === 1 ? 'supplier' : 'suppliers'}
        </span>
      )}
      <button
        aria-label={comparisonScopeLabel}
        className="supply-link"
        disabled={loading}
        onClick={() => void compareKeywords()}
        type="button"
      >
        {loading
          ? 'Loading comparison…'
          : keywordTotals
            ? 'Compare'
            : comparisonScopeLabel}
      </button>
    </div>
  );
}

export function InlineReviewedProducts({ data }: AssistantRendererProps) {
  const { query, reviewId } = data as { query: string; reviewId: string };
  const review = useContext(ProductReviewContext)?.get(reviewId);
  const { beginComparison, restoreReview } = useContext(SelectionContext)!;
  const client = useQueryClient();
  const pickerId = useId();
  const [comparison, setComparison] = useState<ItemSupplierPage>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  async function compareKeywords() {
    const complete = beginComparison();
    setError(false);
    setLoading(true);
    try {
      const page = await client.fetchQuery(
        itemSupplierFirstPage(query, review?.category)
      );
      if (
        complete(
          comparisonSummary(
            query,
            page,
            page.suppliers.slice(0, 2),
            review?.category
          )
        )
      ) {
        setComparison(page);
      }
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section aria-label="Reviewed product purchases" className="space-y-3">
      {!comparison && (
        <>
          <h3 className="supply-card-title">Who supplied “{query}”?</h3>
          {review ? (
            <ReviewedMatches pickerId={pickerId} review={review} />
          ) : (
            <p>Purchase examples are unavailable in this session.</p>
          )}
          <KeywordComparisonLink
            compareKeywords={compareKeywords}
            loading={loading}
            query={query}
            review={review}
          />
        </>
      )}
      {comparison && (
        <>
          {review && (
            <button
              className="supply-link"
              onClick={() => {
                const { lines, ...summary } = review;
                restoreReview(summary, pickerId, lines);
                setComparison(undefined);
              }}
              type="button"
            >
              Back to reviewed matches
            </button>
          )}
          <InlineItemSuppliers
            data={{ ...comparison, category: review?.category, query }}
            props={{}}
          />
        </>
      )}
      {error && (
        <p role="alert">
          Couldn’t load keyword matches. Try the comparison again.
        </p>
      )}
    </section>
  );
}
