import type { AssistantClientTool } from '@ucdavis/caes-ai-assistant-react';
import {
  originalProductPhrase,
  supplierAfterProduct,
} from './productPhrase.ts';
import { z } from 'zod';
import {
  readProductEvidence,
  type ProductEvidenceLine,
  type Supplier,
} from '@/queries/supplyChain.ts';
import type {
  scopedAssistantClient,
  ProductReviewSummary,
} from './scopedAssistantClient.ts';

const phrase = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !value.includes('\0') && value.split(/\s+/u).length <= 6);
const inspectArgs = z.object({
  alternatives: z.array(phrase).max(7),
  excludeCurrentSupplier: z.boolean().optional(),
  mode: z.enum(['new', 'refine']).optional(),
  query: phrase,
  scope: z.enum(['all', 'current']).optional(),
});
const showArgs = z.object({
  ids: z.array(z.string()).max(40),
  reviewId: z.string(),
});

function hidden(data: unknown) {
  return {
    data,
    display: { kind: 'product-evidence', props: {}, visibility: 'hidden' },
  };
}

export interface ReviewedProduct extends ProductReviewSummary {
  lines: ProductEvidenceLine[];
}

type ReviewFilters = Pick<
  ProductReviewSummary,
  'supplier' | 'category' | 'excludedSupplier' | 'refinedFrom'
>;

export function productReviewTools(
  client: ReturnType<typeof scopedAssistantClient>,
  history: Map<string, ReviewedProduct>
): AssistantClientTool[] {
  let pending:
    | {
        candidateLineCount: number;
        filters: ReviewFilters;
        lines: Map<string, ProductEvidenceLine>;
        query: string;
        reviewId: string;
        scope: Exclude<
          ReturnType<typeof client.startProductReview>,
          { status: string }
        >;
      }
    | undefined;
  return [
    {
      async execute(args) {
        const input = inspectArgs.safeParse(args);
        pending = undefined;
        const scope = client.startProductReview();
        if ('status' in scope) {
          return hidden(scope);
        }
        if (!input.success) {
          return hidden({
            status: 'Use 1 to 6 words per phrase and at most 7 alternatives.',
          });
        }
        let { query } = input.data;
        const { alternatives, excludeCurrentSupplier, mode } = input.data;
        const filters: ReviewFilters = {};
        let result;
        if (mode === 'refine') {
          const prior = scope.previous && history.get(scope.previous.reviewId);
          if (!prior) {
            return hidden({
              status: 'There is no active product review to narrow.',
            });
          }
          if (excludeCurrentSupplier || input.data.scope === 'current') {
            return hidden({
              status:
                'Refinement uses the same supplier and category scope as the previous review.',
            });
          }
          const effective = client.comparisonScope({ mode: 'refine', query });
          if ('status' in effective) {
            return hidden(effective);
          }
          query = effective.query;
          Object.assign(filters, {
            ...(prior.category && { category: prior.category }),
            ...(prior.supplier && { supplier: prior.supplier }),
            ...(prior.excludedSupplier && {
              excludedSupplier: prior.excludedSupplier,
            }),
            refinedFrom: prior.query,
          });
          result = {
            candidateLineCount: prior.lines.length,
            lines: prior.lines,
          };
        } else {
          const original = originalProductPhrase(
            query,
            scope.question,
            scope.previousQuery
          );
          if ('status' in original) {
            return hidden(original);
          }
          query = original.query;
          if (
            supplierAfterProduct(scope.question, query) &&
            !excludeCurrentSupplier
          ) {
            return hidden({
              status:
                'Call search_purchase_lines with the requested product and named supplier.',
            });
          }
          if (input.data.scope === 'current') {
            if (
              excludeCurrentSupplier ||
              (!scope.selection && !scope.category)
            ) {
              return hidden({
                status: 'Choose a current supplier or category to review.',
              });
            }
            if (scope.category) {
              const { categoryCode, categoryName } = scope.category;
              filters.category = { categoryCode, categoryName };
            }
            if (scope.selection) {
              filters.supplier = scope.selection.supplier;
            }
          }
          if (excludeCurrentSupplier) {
            if (!scope.selection) {
              return hidden({
                status: 'Choose the supplier to exclude first.',
              });
            }
            filters.excludedSupplier = scope.selection.supplier;
          }
          try {
            result = await readProductEvidence(
              [
                ...new Set([query, ...alternatives, ...original.suggested]),
              ].slice(0, 8),
              {
                category: filters.category,
                excludeSupplierNumber: filters.excludedSupplier?.supplierNumber,
                supplierNumber: filters.supplier?.supplierNumber,
              }
            );
          } catch {
            return hidden({
              status:
                'Evidence lookup failed. Retry or compare keyword matches.',
            });
          }
        }
        if (!scope.isCurrent()) {
          return hidden({ status: 'A newer search replaced this request.' });
        }
        const reviewId = crypto.randomUUID();
        const lines = new Map(
          result.lines.map((row, index) => [
            reviewId.slice(0, 8) + '-' + (index + 1),
            row,
          ])
        );
        pending = {
          candidateLineCount: result.candidateLineCount,
          filters,
          lines,
          query,
          reviewId,
          scope,
        };
        // Only item and commodity evidence leaves Walter. Source row IDs, amounts and suppliers stay local during review.
        return hidden({
          candidateLineCount: result.candidateLineCount,
          candidates: [...lines].map(([id, line]) => ({
            commodity:
              (line.categoryName ?? line.categoryCode)?.slice(0, 180) ?? null,
            id,
            itemDescription: line.itemEvidence?.slice(0, 180) ?? null,
          })),
          query,
          reviewId,
        });
      },
      name: 'inspect_product_evidence',
    },
    {
      async execute(args) {
        const input = showArgs.safeParse(args);
        const review = pending;
        if (
          !input.success ||
          !review ||
          review.reviewId !== input.data.reviewId ||
          !review.scope.isCurrent()
        ) {
          return hidden({
            status: 'Inspect the product again before showing a review.',
          });
        }
        const ids = new Set(input.data.ids);
        if (
          ids.size !== input.data.ids.length ||
          [...ids].some((id) => !review.lines.has(id))
        ) {
          return hidden({
            status: 'Select only distinct candidate IDs from this review.',
          });
        }
        const lines = [...review.lines]
          .filter(([id]) => ids.has(id))
          .map(([, line]) => line);
        if (
          lines.some(
            (line) =>
              !line.itemEvidence && !line.categoryName && !line.categoryCode
          )
        ) {
          return hidden({
            status: 'Omit candidates without item or commodity evidence.',
          });
        }
        const summary = {
          ...review.filters,
          candidateLineCount: review.candidateLineCount,
          matchedCount: lines.length,
          query: review.query,
          reviewedCount: review.lines.size,
          reviewId: review.reviewId,
        };
        if (!review.scope.complete(summary, lines)) {
          return hidden({
            status: 'The search changed. Inspect the product again.',
          });
        }
        pending = undefined;
        history.set(review.reviewId, { ...summary, lines });
        const suppliers = new Map<string, Supplier>();
        for (const { supplier, supplierNumber } of lines) {
          suppliers.set(supplierNumber, { supplier, supplierNumber });
        }
        return {
          data: {
            ...summary,
            suppliers: [...suppliers.values()],
          },
          display: {
            kind: 'reviewed-products',
            props: {},
            suppressAssistantText: true,
            visibility: 'inline',
          },
        };
      },
      name: 'show_reviewed_products',
    },
  ];
}
