import { useMemo } from 'react';
import type { ManagedPiRecord } from '@/queries/project.ts';
import { DataTable } from '@/shared/DataTable.tsx';
import { Link } from '@tanstack/react-router';
import { createColumnHelper } from '@tanstack/react-table';
import {
  ClipboardDocumentListIcon,
  ArrowTrendingUpIcon,
} from '@heroicons/react/24/outline';
import { useFeatureFlagsQuery } from '@/queries/featureFlags.ts';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';
import { tooltipDefinitions } from '@/shared/tooltips.ts';

const columnHelper = createColumnHelper<ManagedPiRecord>();

type PortfolioDestination = '/projects/$iamId/' | '/projections/$iamId';

const createColumns = (
  to: PortfolioDestination,
  projectionsEnabled: boolean,
  showActions: boolean
) => [
  columnHelper.accessor('name', {
    cell: (info) => {
      const iamId = info.row.original.iamId;
      if (!iamId) {
        return (
          <div
            aria-disabled="true"
            className="flex min-h-20 flex-col justify-center gap-1 rounded border border-main-border bg-base-200 p-3 text-base-content/70"
          >
            <span className="truncate">{info.getValue()}</span>
            <span className="text-xs">Campus identity unavailable</span>
          </div>
        );
      }

      return (
        <div className="relative flex min-h-20 items-center gap-3 rounded border border-main-border p-3">
          <Link
            className={`link link-hover line-clamp-2 min-w-0 flex-1 font-semibold ${showActions ? '' : 'after:absolute after:inset-0 after:rounded focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-primary'}`}
            params={{ iamId }}
            to={to}
          >
            {info.getValue()}
          </Link>
          {showActions && (
            <div className="flex shrink-0 items-center gap-1">
              <TooltipLabel
                asChild
                label={
                  <Link
                    aria-label={`View projects for ${info.getValue()}`}
                    className="btn btn-ghost btn-sm btn-square"
                    params={{ iamId }}
                    to="/projects/$iamId/"
                  >
                    <ClipboardDocumentListIcon
                      aria-hidden="true"
                      className="size-5"
                    />
                  </Link>
                }
                tooltip={tooltipDefinitions.viewPiProjects}
              />
              {projectionsEnabled && (
                <TooltipLabel
                  asChild
                  label={
                    <Link
                      aria-label={`View projections for ${info.getValue()}`}
                      className="btn btn-ghost btn-sm btn-square"
                      params={{ iamId }}
                      to="/projections/$iamId"
                    >
                      <ArrowTrendingUpIcon
                        aria-hidden="true"
                        className="size-5"
                      />
                    </Link>
                  }
                  tooltip={tooltipDefinitions.viewPiProjections}
                />
              )}
            </div>
          )}
        </div>
      );
    },
    enableSorting: false,
    header: 'PI Name',
  }),
];

interface PrincipalInvestigatorsTableProps {
  pis: ManagedPiRecord[];
  showActions?: boolean;
  to?: PortfolioDestination;
}

export function PrincipalInvestigatorsTable({
  pis,
  showActions = true,
  to = '/projects/$iamId/',
}: PrincipalInvestigatorsTableProps) {
  const { data: featureFlags } = useFeatureFlagsQuery();
  const projectionsEnabled = Boolean(featureFlags?.projectionsEnabled);
  const columns = useMemo(
    () => createColumns(to, projectionsEnabled, showActions),
    [to, projectionsEnabled, showActions]
  );
  if (pis.length === 0) {
    return (
      <p className="text-base-content/70 mt-8">
        No principal investigators found.
      </p>
    );
  }

  return (
    <div className="mt-4">
      <DataTable
        columns={columns}
        data={pis}
        filterPlaceholder="Search PIs..."
        globalFilter="left"
        initialState={{ pagination: { pageSize: 25 } }}
        tableClassName="pi-cardgrid"
      />
    </div>
  );
}
