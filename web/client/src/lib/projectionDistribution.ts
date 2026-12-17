import {
  allocationPercentText,
  validateFundingReplacement,
} from '@/lib/projectionAllocations.ts';
import type {
  ProjectionDraft,
  ProjectionFundingAllocation,
} from '@/queries/projections.ts';

export interface DistributionRow {
  endDate: string | null;
  key: string;
  originalPercent: number | null;
  percent: string;
  source: string;
  startDate: string | null;
}

export function distributionRow(
  allocation?: ProjectionFundingAllocation
): DistributionRow {
  return {
    endDate: allocation?.endDate ?? null,
    key: crypto.randomUUID(),
    originalPercent: allocation?.percent ?? null,
    percent: allocation ? allocationPercentText(allocation.percent) : '',
    source: allocation ? String(allocation.fundingSourceId ?? 'outside') : '',
    startDate: allocation?.startDate ?? null,
  };
}

export function readDistribution(
  rows: DistributionRow[],
  plan: ProjectionDraft,
  appointmentId: number
) {
  const allocations: ProjectionFundingAllocation[] = rows.map((row) => ({
    endDate: row.endDate,
    fundingSourceId: row.source === 'outside' ? null : Number(row.source),
    // Leaving displayed shares untouched must retain the imported precision.
    percent:
      row.originalPercent !== null &&
      row.percent === allocationPercentText(row.originalPercent)
        ? row.originalPercent
        : Number(row.percent) / 100,
    startDate: row.startDate,
  }));
  const error = rows.some((row) => !row.source || !row.percent.trim())
    ? 'Choose a funding source and enter a percentage for every allocation.'
    : (allocations
        .map((allocation) =>
          validateFundingReplacement(plan, appointmentId, allocation, [
            allocation,
          ])
        )
        .find(Boolean) ?? null);
  return { allocations, error };
}
