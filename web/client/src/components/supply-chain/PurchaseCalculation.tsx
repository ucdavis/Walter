import type { AssistantRendererProps } from '@ucdavis/caes-ai-assistant-react';
import { formatCurrency } from '@/lib/currency.ts';
import type { CalculationAnswer } from './purchaseCalculationTool.ts';
import { categoryLabel, SelectionContext } from './selection.ts';
import { useContext, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  calculatePurchases,
  type Category,
  type PurchaseCalculationResult,
} from '@/queries/supplyChain.ts';
import {
  recordedCategory,
  type PurchaseResultScope,
} from './purchaseResults.ts';

function SourceLines({
  result,
}: {
  result: Pick<PurchaseCalculationResult, 'lines' | 'lineCount'>;
}) {
  return (
    <table className="supply-table">
      <caption className="supply-caption text-left">
        Highest-value purchase lines · showing {result.lines.length} of{' '}
        {result.lineCount.toLocaleString()}
      </caption>
      <thead>
        <tr>
          <th>Source row</th>
          <th>Supplier and item</th>
          <th>Net amount</th>
        </tr>
      </thead>
      <tbody>
        {result.lines.map((line) => (
          <tr key={line.sourceRowId}>
            <td>{line.sourceRowId}</td>
            <td>
              {line.supplier}
              <br />
              {line.itemDescription ?? 'No item description'}
              <br />
              {categoryLabel(line)}
            </td>
            <td>{formatCurrency(line.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CategoryLines({
  category,
  scope,
}: {
  category: Category;
  scope: PurchaseResultScope;
}) {
  const request = {
    ...scope.filters,
    ...recordedCategory(category),
    groupBy: 'line',
    limit: 5,
    orderBy: 'amount',
  } as const;
  const lines = useQuery({
    queryFn: ({ signal }) => calculatePurchases(request, signal),
    queryKey: ['supply-calculation-lines', request],
  });
  if (lines.isPending) {
    return <p role="status">Loading category source lines…</p>;
  }
  if (lines.isError) {
    return <p role="alert">Couldn’t load these category source lines.</p>;
  }
  return <SourceLines result={lines.data} />;
}

export function InlinePurchaseCalculation({ data }: AssistantRendererProps) {
  const result = data as CalculationAnswer;
  const { denominator } = result;
  const context = useContext(SelectionContext);
  const scope = context?.resultScope?.(result.resultId);
  const [selectedCode, setSelectedCode] = useState<string | null>();
  const selected = result.groups.find(
    (group) => group.categoryCode === selectedCode
  );
  return (
    <section aria-label="Calculated purchases">
      <h3 className="supply-card-title">{result.label}</h3>
      <p className="supply-total">
        {formatCurrency(result.amount)} net{' '}
        <span>
          across {result.lineCount.toLocaleString()} purchase{' '}
          {result.lineCount === 1 ? 'line' : 'lines'}
        </span>
      </p>
      {result.calculation === 'average' && (
        <p>
          {result.averageAmount === null
            ? 'No matching lines to average.'
            : formatCurrency(result.averageAmount) +
              ' average per purchase line.'}
        </p>
      )}
      {denominator && (
        <p>
          {denominator.percent === null
            ? 'Share is undefined because the denominator is zero.'
            : denominator.percent.toLocaleString(undefined, {
                maximumFractionDigits: 2,
              }) + '% of net spend.'}{' '}
          Denominator: {denominator.label} ({formatCurrency(denominator.amount)}
          ).
        </p>
      )}
      {!!result.suppliers?.length && (
        <table className="supply-table">
          <caption className="supply-caption text-left">
            Top {result.suppliers.length}{' '}
            {result.suppliers.length === 1 ? 'supplier' : 'suppliers'} by{' '}
            {result.orderBy === 'amount' ? 'net spend' : 'purchase line count'}
          </caption>
          <thead>
            <tr>
              <th>Supplier</th>
              <th>Lines</th>
              <th>Net spend</th>
            </tr>
          </thead>
          <tbody>
            {result.suppliers.map((supplier) => (
              <tr key={supplier.supplierNumber}>
                <td>{supplier.supplier}</td>
                <td>{supplier.lineCount.toLocaleString()}</td>
                <td>{formatCurrency(supplier.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {result.groups.length > 0 && (
        <table className="supply-table">
          <caption className="supply-caption text-left">
            Top {result.groups.length}{' '}
            {result.groups.length === 1 ? 'category' : 'categories'} by{' '}
            {result.orderBy === 'amount' ? 'net spend' : 'purchase line count'}
          </caption>
          <thead>
            <tr>
              <th>Recorded category</th>
              <th>Lines</th>
              <th>Net spend</th>
            </tr>
          </thead>
          <tbody>
            {result.groups.map((group) => (
              <tr key={JSON.stringify(group.categoryCode)}>
                <td>
                  {context?.focusCategory ? (
                    <button
                      aria-expanded={selected === group}
                      className="supply-link"
                      onClick={() => {
                        const next = selected === group ? undefined : group;
                        setSelectedCode(next?.categoryCode);
                        context.focusCategory?.(result.resultId, next);
                      }}
                      type="button"
                    >
                      {categoryLabel(group)}
                    </button>
                  ) : (
                    categoryLabel(group)
                  )}
                </td>
                <td>{group.lineCount.toLocaleString()}</td>
                <td>{formatCurrency(group.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selected && (
        <section aria-label="Category source lines">
          <h4 className="supply-card-title">
            {categoryLabel(selected)} source lines
          </h4>
          {scope ? (
            <CategoryLines category={selected} scope={scope} />
          ) : (
            <p>The saved result is unavailable.</p>
          )}
        </section>
      )}
      {result.lines.length > 0 && <SourceLines result={result} />}
    </section>
  );
}
