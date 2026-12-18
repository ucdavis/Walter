import { useContext, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AssistantRendererProps } from '@ucdavis/caes-ai-assistant-react';
import { formatCurrency } from '@/lib/currency.ts';
import type { Supplier, ItemSupplierPage } from '@/queries/supplyChain.ts';
import {
  categoryLabel,
  comparisonSummary,
  SelectionContext,
  type CategoryScope,
} from './selection.ts';
import { InlineItemSuppliers } from './ItemSuppliers.tsx';
import { itemSupplierFirstPage } from './purchaseSearchPage.ts';
import { LineTable } from './Explorer.tsx';

export interface MatchedScope extends Supplier {
  amount: number;
  baseQuery?: string;
  category?: CategoryScope;
  lineCount: number;
  query: string;
}

export function InlinePurchaseMatches({ data }: AssistantRendererProps) {
  const scope = data as MatchedScope;
  const client = useQueryClient();
  const context = useContext(SelectionContext)!;
  const [comparison, setComparison] = useState<ItemSupplierPage>();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function broaden() {
    const complete = context.beginComparison();
    setPending(true);
    setFailed(false);
    try {
      const result = await client.fetchQuery(
        itemSupplierFirstPage(scope.query, scope.category, scope.baseQuery)
      );
      if (
        complete(
          comparisonSummary(
            scope.query,
            result,
            result.suppliers.slice(0, 2),
            scope.category,
            scope.baseQuery
          )
        )
      ) {
        setComparison(result);
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <section aria-label="Matching purchase lines">
        <h3 className="supply-card-title">
          Searched {scope.supplier} for “{scope.query}”
        </h3>
        <p className="supply-caption">
          Supplier {scope.supplierNumber}
          {scope.category && ' · ' + categoryLabel(scope.category)}
          {' · Matching item descriptions or categories'}
        </p>
        <p className="supply-total">
          {formatCurrency(scope.amount)}{' '}
          <span>
            net across {scope.lineCount.toLocaleString()} matching purchase{' '}
            {scope.lineCount === 1 ? 'line' : 'lines'}
          </span>
        </p>
        {!comparison && (
          <button
            className="supply-link mt-2"
            disabled={pending}
            onClick={() => void broaden()}
            type="button"
          >
            Search all suppliers
          </button>
        )}
        {pending && <p role="status">Loading purchase matches…</p>}
        {failed && (
          <p role="alert">
            Couldn’t load the requested search. Please try again.
          </p>
        )}
        {scope.lineCount > 0 && (
          <details open={!comparison}>
            <summary className="supply-link" hidden={!comparison}>
              Purchase lines from {scope.supplier}
            </summary>
            <LineTable
              baseQuery={scope.baseQuery}
              category={scope.category}
              lineCount={scope.lineCount}
              query={scope.query}
              supplierNumber={scope.supplierNumber}
            />
          </details>
        )}
      </section>
      {comparison && (
        <div className="supply-broadened">
          <InlineItemSuppliers
            data={{
              ...comparison,
              baseQuery: scope.baseQuery,
              category: scope.category,
              query: scope.query,
            }}
            props={{}}
          />
        </div>
      )}
    </>
  );
}
