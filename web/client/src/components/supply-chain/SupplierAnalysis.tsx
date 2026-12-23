import { useContext, useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type {
  AssistantClientTool,
  AssistantRendererProps,
} from '@ucdavis/caes-ai-assistant-react';
import type {
  Category,
  PurchaseLine,
  Supplier,
} from '@/queries/supplyChain.ts';
import { fetchJson } from '@/lib/api.ts';
import { formatCurrency } from '@/lib/currency.ts';
import type { scopedAssistantClient } from './scopedAssistantClient.ts';
import { categoryLabel, SelectionContext } from './selection.ts';
import { LineTable } from './Explorer.tsx';

interface SupplierExample {
  amount: number;
  categoryCode: string | null;
  categoryName: string | null;
  field: 'item' | 'PO';
  fragment: string;
  sourceRowId: number;
}
interface Analysis extends Supplier {
  amount: number;
  categories: Category[];
  categoryCount: number;
  examples: SupplierExample[];
  lineCount: number;
  orderBy: 'lineCount' | 'amount';
}

export function supplierAnalysisTool(
  client: Pick<
    ReturnType<typeof scopedAssistantClient>,
    'startSupplierAnalysis'
  >
): AssistantClientTool {
  return {
    async execute(args) {
      const scope = client.startSupplierAnalysis();
      if ('status' in scope) {
        return scope;
      }
      const { includeExamples, limit, orderBy, recordedCommodities, supplier } =
        args as {
          includeExamples: boolean;
          limit: number;
          orderBy: string;
          recordedCommodities: boolean;
          supplier: string;
        };
      const name =
        scope.requestedSupplierAssortment ||
        supplier.trim() ||
        scope.selection?.supplier.supplierNumber;
      const withExamples =
        includeExamples || !!scope.requestedSupplierAssortment;
      if (!name) {
        return { status: 'Ask for the supplier name or number.' };
      }
      const params = new URLSearchParams({
        includeExamples: String(withExamples || recordedCommodities),
        limit: String(limit),
        orderBy,
        supplier: name,
      });
      const result = await fetchJson<
        Analysis | { choices: Supplier[]; status: string }
      >('/api/supply-chain/supplier-analysis?' + params);
      const changed = {
        status: 'The search changed before this supplier answer arrived.',
      };
      if (!scope.isCurrent()) {
        return changed;
      }
      if ('status' in result) {
        // A pending choice has no selected supplier for the next question.
        scope.complete();
        return {
          data: result.choices,
          display: {
            kind: 'supplier-matches',
            props: {},
            suppressAssistantText: true,
            visibility: 'inline',
          },
        };
      }
      if (
        !scope.complete(
          {
            supplier: result.supplier,
            supplierNumber: result.supplierNumber,
          },
          { amount: result.amount, lineCount: result.lineCount }
        )
      ) {
        return changed;
      }
      return {
        data: result,
        display: {
          kind: recordedCommodities
            ? 'supplier-commodities'
            : 'supplier-analysis',
          props: {},
          suppressAssistantText: recordedCommodities || !withExamples,
          visibility: 'inline',
        },
      };
    },
    name: 'analyze_supplier',
  };
}

export function SourceLine({
  rowId,
  supplierNumber,
}: {
  rowId: number;
  supplierNumber: string;
}) {
  const params = new URLSearchParams({
    rowId: String(rowId),
    supplierNumber,
  }).toString();
  const result = useQuery({
    gcTime: 0,
    queryFn: ({ signal }) =>
      fetchJson<PurchaseLine>(
        '/api/supply-chain/supplier-evidence?' + params,
        {},
        signal
      ),
    queryKey: ['supply-evidence-row', params],
  });
  if (result.isPending) {
    return <p role="status">Loading source row…</p>;
  }
  if (result.isError) {
    return <p role="alert">Couldn’t load the source row.</p>;
  }
  const { itemDescription, poDescription } = result.data;
  return (
    <div>
      {itemDescription && <p>Item · {itemDescription}</p>}
      {poDescription && <p>PO · {poDescription}</p>}
    </div>
  );
}

export function InlineSupplierAnalysis({ data }: AssistantRendererProps) {
  const result = data as Analysis;
  const pickerId = useId();
  const { select } = useContext(SelectionContext)!;
  const [category, setCategory] = useState<Category>();
  const [source, setSource] = useState<number>();
  const supplier = {
    supplier: result.supplier,
    supplierNumber: result.supplierNumber,
  };
  const table = (
    <>
      <table className="supply-table">
        <caption className="supply-caption text-left">
          Top {result.categories.length} of {result.categoryCount} recorded
          categories by{' '}
          {result.orderBy === 'amount' ? 'net spend' : 'purchase-line count'}
        </caption>
        <thead>
          <tr>
            <th>Category</th>
            <th>Lines</th>
            <th>Net amount</th>
          </tr>
        </thead>
        <tbody>
          {result.categories.map((c) => (
            <tr key={JSON.stringify(c.categoryCode)}>
              <td>
                <button
                  className="supply-link text-left"
                  onClick={() => {
                    setCategory(c);
                    select({ category: c, pickerId, supplier });
                  }}
                  type="button"
                >
                  {categoryLabel(c)}
                </button>
              </td>
              <td>{c.lineCount.toLocaleString()}</td>
              <td>{formatCurrency(c.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {category && (
        <LineTable
          category={category}
          key={JSON.stringify(category.categoryCode)}
          lineCount={category.lineCount}
          supplierNumber={result.supplierNumber}
        />
      )}
    </>
  );
  return (
    <section aria-label="Supplier analysis" className="supply-summary">
      <h2 className="supply-card-title">{result.supplier}</h2>
      <p className="supply-caption">
        Supplier {result.supplierNumber} · {result.lineCount.toLocaleString()}{' '}
        purchase lines · {formatCurrency(result.amount)} net
      </p>
      {result.examples.length ? (
        <>
          <ul
            aria-label="Sample purchase descriptions"
            className="supply-caption"
          >
            {result.examples.slice(0, 3).map((e) => {
              const words = e.fragment.split(/\s+/);
              const excerpt =
                words.slice(0, 7).join(' ') + (words.length > 7 ? '…' : '');
              return (
                <li key={e.sourceRowId}>
                  <button
                    aria-expanded={source === e.sourceRowId}
                    aria-label={`Show ${e.field} source row ${e.sourceRowId} · ${excerpt}`}
                    className="supply-link text-left"
                    onClick={() =>
                      setSource(
                        source === e.sourceRowId ? undefined : e.sourceRowId
                      )
                    }
                    type="button"
                  >
                    {excerpt} · Row {e.sourceRowId}
                  </button>
                </li>
              );
            })}
          </ul>
          {source && (
            <SourceLine rowId={source} supplierNumber={result.supplierNumber} />
          )}
          <details>
            <summary>
              Recorded categories and all {result.examples.length} source
              examples
            </summary>
            {table}
            <ul>
              {result.examples.map((e) => (
                <li key={e.sourceRowId}>
                  <button
                    aria-expanded={source === e.sourceRowId}
                    className="supply-link text-left"
                    onClick={() =>
                      setSource(
                        source === e.sourceRowId ? undefined : e.sourceRowId
                      )
                    }
                    type="button"
                  >
                    {e.fragment} · {e.field} row {e.sourceRowId}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        table
      )}
    </section>
  );
}

export function InlineRecordedCommodities({ data }: AssistantRendererProps) {
  const result = data as Analysis;
  const [rowId, setRowId] = useState<number>();
  const groups = new Map(
    result.categories.map((category) => [
      categoryLabel(category),
      [] as SupplierExample[],
    ])
  );
  for (const example of result.examples) {
    const label = categoryLabel(example);
    const samples = groups.get(label) ?? [];
    samples.push(example);
    groups.set(label, samples);
  }
  return (
    <section
      aria-label="Recorded commodity classifications"
      className="supply-summary"
    >
      <h2 className="supply-card-title">
        Recorded commodities for {result.supplier}
      </h2>
      <p className="supply-caption">
        These are the category names and codes on Walter’s purchase lines. The
        extract includes local codes and does not verify an official UNSPSC
        mapping.
      </p>
      <table className="supply-table">
        <caption className="sr-only">
          Recorded categories with source examples
        </caption>
        <thead>
          <tr>
            <th>Recorded category</th>
            <th>Item or PO examples</th>
          </tr>
        </thead>
        <tbody>
          {Array.from(groups, ([label, samples]) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="supply-example-cell">
                {samples.length ? (
                  <ul>
                    {samples.map((e) => (
                      <li key={e.sourceRowId}>
                        <button
                          aria-expanded={rowId === e.sourceRowId}
                          className="supply-link text-left"
                          onClick={() =>
                            setRowId(
                              rowId === e.sourceRowId
                                ? undefined
                                : e.sourceRowId
                            )
                          }
                          type="button"
                        >
                          {e.fragment} · {e.field} row {e.sourceRowId} ·{' '}
                          {formatCurrency(e.amount)}
                        </button>
                        {rowId === e.sourceRowId && (
                          <SourceLine
                            rowId={e.sourceRowId}
                            supplierNumber={result.supplierNumber}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  'No example in this sample.'
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
