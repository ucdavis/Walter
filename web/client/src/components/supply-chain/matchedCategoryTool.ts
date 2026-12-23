import type { AssistantClientTool } from '@ucdavis/caes-ai-assistant-react';
import { readMatchedCategories, type Category } from '@/queries/supplyChain.ts';
import type { ReviewedProduct } from './productReview.ts';
import type {
  CategorySearchScope,
  scopedAssistantClient,
} from './scopedAssistantClient.ts';
import { categoryLabel } from './selection.ts';

const categoryList = new Intl.ListFormat('en', { type: 'conjunction' });

function categoryRecommendation(categories: Category[], matched: number) {
  const recorded = categories.filter(
    (row) => row.categoryCode || row.categoryName
  );
  if (!recorded.length) {
    return matched
      ? 'The matching purchases have no recorded category.'
      : 'No matching purchases were found to suggest a category.';
  }
  const highest = Math.max(...recorded.map((row) => row.lineCount));
  const leaders = recorded.filter((row) => row.lineCount === highest);
  const label = (row: Category) =>
    categoryLabel(row) + (row.categoryCode ? '' : ' (no recorded code)');
  if (leaders.length > 1) {
    const labels = categoryList.format(leaders.map(label));
    return `${labels} tied for most common. Each appeared on ${highest} matching ${highest === 1 ? 'line' : 'lines'}.`;
  }
  return `The most common recorded category was ${label(leaders[0])}, used on ${highest} of ${matched} matching ${matched === 1 ? 'line' : 'lines'}.`;
}

function groupReview(review: ReviewedProduct) {
  const groups = new Map<string | null, Category>();
  let cents = 0;
  for (const line of review.lines) {
    const { categoryCode, categoryName } = line;
    const group = groups.get(categoryCode) ?? {
      amount: 0,
      categoryCode,
      categoryName,
      lineCount: 0,
    };
    group.lineCount++;
    const lineCents = Math.round(line.amount * 100);
    group.amount += lineCents;
    cents += lineCents;
    groups.set(categoryCode, group);
  }
  const categories = [...groups.values()].map((group) => ({
    ...group,
    amount: group.amount / 100,
  }));
  categories.sort(
    (a, b) =>
      b.lineCount - a.lineCount ||
      b.amount - a.amount ||
      (a.categoryCode ?? '').localeCompare(b.categoryCode ?? '')
  );
  return { amount: cents / 100, categories, lineCount: review.lines.length };
}

export interface CategoryResult extends CategorySearchScope {
  amount: number;
  categories: Category[];
  lineCount: number;
  recommendation?: string;
  resultId?: string;
}

export function matchedCategoriesTool(
  client: ReturnType<typeof scopedAssistantClient>,
  reviews: Map<string, ReviewedProduct>
): AssistantClientTool {
  return {
    async execute(args) {
      const request = client.startMatchedCategories(args);
      if ('status' in request) {
        return request;
      }
      const { filters } = request;
      let result;
      if (filters.reviewId) {
        const review = reviews.get(filters.reviewId);
        if (!review) {
          return {
            status:
              'The reviewed purchase lines are no longer available. Repeat the product review.',
          };
        }
        result = groupReview(review);
      } else {
        try {
          result = await readMatchedCategories(filters.query, {
            baseQuery: filters.baseQuery,
            category: filters.category,
            supplierNumber: filters.supplier?.supplierNumber,
          });
        } catch {
          return {
            status:
              'Couldn’t load categories for the matching lines. Retry this search.',
          };
        }
      }
      if (!request.isCurrent()) {
        return { status: 'Another search replaced these matches.' };
      }
      // The assistant transports the raw result as JSON and rejects even optional keys set to undefined.
      const {
        baseQuery,
        category,
        excludedSupplier,
        query,
        reviewId,
        supplier,
      } = filters;
      const { amount, categories, lineCount } = result;
      const input = args as { query?: string; recommend?: boolean } | undefined;
      const recommendation =
        request.recommend || input?.query || input?.recommend
          ? categoryRecommendation(categories, lineCount)
          : undefined;
      request.complete({ amount, lineCount }, recommendation);
      const resultId = client.resultScope('current')?.id;
      const data: CategoryResult = {
        ...(resultId && { resultId }),
        ...(recommendation && { recommendation }),
        amount,
        categories,
        lineCount,
        query,
        ...(baseQuery && { baseQuery }),
        ...(category && { category }),
        ...(excludedSupplier && { excludedSupplier }),
        ...(reviewId && { reviewId }),
        ...(supplier && { supplier }),
      };
      return {
        data,
        display: {
          kind: 'matched-categories',
          props: {},
          suppressAssistantText: true,
          visibility: 'inline',
        },
      };
    },
    name: 'show_matched_categories',
  };
}
