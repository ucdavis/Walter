import { projectExpenditureCategoryTextColor } from '@/components/project/projectChartColors.ts';

export function ExpenditureCategoryLabel({ category }: { category: string }) {
  const prefix = category.match(/^(\d+)(\s*-\s*)/);

  if (!prefix) {
    return <>{category}</>;
  }

  return (
    <span>
      <span
        className="font-semibold tabular-nums"
        style={{ color: projectExpenditureCategoryTextColor(category) }}
      >
        {prefix[1]}
      </span>
      {category.slice(prefix[1].length)}
    </span>
  );
}
