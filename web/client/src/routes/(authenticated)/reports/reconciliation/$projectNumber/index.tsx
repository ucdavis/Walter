import { useUser } from '@/shared/auth/UserContext.tsx';
import { useMemo } from 'react';
import {
  ArrowsRightLeftIcon,
  ClipboardDocumentListIcon,
  InformationCircleIcon,
} from '@heroicons/react/24/outline';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import {
  glPpmReconciliationQueryOptions,
  type GLPPMReconciliationRecord,
} from '@/queries/project.ts';
import { ExportDataButton } from '@/components/ExportDataButton.tsx';
import { AggieEnterpriseLink } from '@/components/project/AggieEnterpriseLink.tsx';
import {
  buildAeFinancialPlanUrl,
  buildAeProjectBudgetUrl,
} from '@/lib/aggieEnterprise.ts';
import { formatCurrency } from '@/lib/currency.ts';
import { DataTable } from '@/shared/DataTable.tsx';
import { TooltipLabel } from '@/shared/TooltipLabel.tsx';

export const Route = createFileRoute(
  '/(authenticated)/reports/reconciliation/$projectNumber/'
)({
  component: RouteComponent,
});

function hasDiscrepancy(r: GLPPMReconciliationRecord): boolean {
  return Math.abs(r.glActualAmount + r.ppmBudBal) > 0.005;
}

const csvColumns = [
  { header: 'Dept', key: 'financialDepartment' as const },
  { header: 'Project', key: 'project' as const },
  { header: 'Project Description', key: 'projectDescription' as const },
  { header: 'GL Fund', key: 'fundCode' as const },
  { header: 'Fund Description', key: 'fundDescription' as const },
  { header: 'PPM Fund', key: 'ppmFundCode' as const },
  { header: 'PPM Fund Description', key: 'ppmFundDescription' as const },
  { header: 'Program', key: 'programCode' as const },
  { header: 'Program Description', key: 'programDescription' as const },
  { header: 'Activity', key: 'activityCode' as const },
  { header: 'Activity Description', key: 'activityDescription' as const },
  {
    format: 'currency' as const,
    header: 'GL Balance',
    key: 'glActualAmount' as const,
  },
  {
    format: 'currency' as const,
    header: 'PPM Balance',
    key: 'ppmBudBal' as const,
  },
  {
    format: 'currency' as const,
    header: 'Remaining Balance',
    key: 'remainingBalance' as const,
  },
];

const columnHelper = createColumnHelper<GLPPMReconciliationRecord>();

function RouteComponent() {
  const { projectNumber } = Route.useParams();
  const user = useUser();

  const {
    data: records,
    isError: isReconciliationError,
    isPending: isReconciliationPending,
  } = useQuery(glPpmReconciliationQueryOptions([projectNumber], user));

  // Sort by fund, then program, then activity
  const sorted = useMemo(
    () =>
      [...(records ?? [])].sort((a, b) => {
        const fundCmp = (a.fundCode ?? '').localeCompare(b.fundCode ?? '');
        if (fundCmp !== 0) {
          return fundCmp;
        }
        const progCmp = (a.programCode ?? '').localeCompare(
          b.programCode ?? ''
        );
        if (progCmp !== 0) {
          return progCmp;
        }
        return (a.activityCode ?? '').localeCompare(b.activityCode ?? '');
      }),
    [records]
  );

  const oracleProjectId = records?.find(
    (r) => r.oracleProjectId != null
  )?.oracleProjectId;
  const budgetUrl = buildAeProjectBudgetUrl(oracleProjectId);
  const financialPlanUrl = buildAeFinancialPlanUrl(oracleProjectId);
  const projectName =
    records
      ?.find((record) => record.projectDescription?.trim())
      ?.projectDescription?.trim() || projectNumber;

  const discrepancyCount = useMemo(
    () => sorted.filter(hasDiscrepancy).length,
    [sorted]
  );

  const columns = useMemo(
    () => [
      columnHelper.accessor('financialDepartment', {
        cell: (info) => <span>{info.getValue() ?? '-'}</span>,
        header: 'Dept',
      }),
      columnHelper.accessor('project', {
        cell: (info) => (
          <TooltipLabel
            focusable={false}
            label={info.getValue()}
            placement="bottom"
            screenReaderLabel={
              info.row.original.projectDescription ?? undefined
            }
            tooltip={info.row.original.projectDescription ?? undefined}
          />
        ),
        header: 'Project',
      }),
      columnHelper.accessor('fundCode', {
        cell: (info) => (
          <TooltipLabel
            focusable={false}
            label={info.getValue() ?? '-'}
            placement="bottom"
            screenReaderLabel={info.row.original.fundDescription ?? undefined}
            tooltip={info.row.original.fundDescription ?? undefined}
          />
        ),
        header: 'GL Fund',
      }),
      columnHelper.accessor('ppmFundCode', {
        cell: (info) => (
          <TooltipLabel
            focusable={false}
            label={info.getValue()}
            placement="bottom"
            screenReaderLabel={
              info.row.original.ppmFundDescription ?? undefined
            }
            tooltip={info.row.original.ppmFundDescription ?? undefined}
          />
        ),
        header: 'PPM Fund',
      }),
      columnHelper.accessor('programCode', {
        cell: (info) => (
          <TooltipLabel
            focusable={false}
            label={info.getValue() ?? '-'}
            placement="bottom"
            screenReaderLabel={
              info.row.original.programDescription ?? undefined
            }
            tooltip={info.row.original.programDescription ?? undefined}
          />
        ),
        header: 'Program',
      }),
      columnHelper.accessor('activityCode', {
        cell: (info) => (
          <TooltipLabel
            focusable={false}
            label={info.getValue() ?? '-'}
            placement="bottom"
            screenReaderLabel={
              info.row.original.activityDescription ?? undefined
            }
            tooltip={info.row.original.activityDescription ?? undefined}
          />
        ),
        header: 'Activity',
      }),
      columnHelper.accessor('glActualAmount', {
        cell: (info) => (
          <span className="flex justify-end">
            {formatCurrency(info.getValue())}
          </span>
        ),
        header: () => <span className="flex justify-end">GL Balance</span>,
      }),
      columnHelper.accessor('ppmBudBal', {
        cell: (info) => (
          <span className="flex justify-end">
            {formatCurrency(info.getValue())}
          </span>
        ),
        header: () => <span className="flex justify-end">PPM Balance</span>,
      }),
      columnHelper.display({
        cell: (info) => {
          const row = info.row.original;
          const diff = row.glActualAmount + row.ppmBudBal;
          const isDisc = hasDiscrepancy(row);
          return (
            <span
              className={`flex font-sans font-bold justify-end ${
                isDisc ? (diff < 0 ? 'text-error' : 'text-warning') : ''
              }`}
            >
              {formatCurrency(diff)}
            </span>
          );
        },
        header: () => <span className="flex justify-end">Difference</span>,
        id: 'difference',
      }),
      columnHelper.display({
        cell: (info) => {
          const row = info.row.original;
          return (
            <Link
              className="btn btn-xs ms-2 -mt-1"
              params={{ projectNumber }}
              search={{
                activity: row.activityCode ?? '',
                dept: row.financialDepartment ?? '',
                fund: row.fundCode ?? '',
                program: row.programCode ?? '',
              }}
              to="/reports/reconciliation/$projectNumber/detail"
            >
              Details
            </Link>
          );
        },
        enableSorting: false,
        header: '',
        id: 'actions',
        size: 60,
      }),
    ],
    [projectNumber]
  );

  return (
    <main className="container min-w-0 pb-8">
      <section className="mt-8 mb-8">
        <div className="mb-12 flex flex-wrap gap-2">
          <Link
            className="btn btn-sm"
            params={{ projectNumber }}
            to="/projects/by-number/$projectNumber"
          >
            <ClipboardDocumentListIcon aria-hidden="true" className="h-4 w-4" />
            Project Details
          </Link>
        </div>
        <p className="mb-2 flex items-center gap-2 font-semibold uppercase text-base-content/70">
          <ArrowsRightLeftIcon aria-hidden="true" className="size-4 shrink-0" />
          GL/PPM Reconciliation
        </p>
        <h1 className="h1 max-w-5xl">{projectName}</h1>
        <p className="mt-2 font-semibold text-base-content/80">
          Project {projectNumber}
        </p>
        {budgetUrl ? (
          <p className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <AggieEnterpriseLink href={budgetUrl}>
              Manage Project Budget
            </AggieEnterpriseLink>
            <AggieEnterpriseLink href={financialPlanUrl}>
              Manage Financial Project Plan
            </AggieEnterpriseLink>
          </p>
        ) : null}
        <p className="mt-4 max-w-3xl">
          Comparing General Ledger balances to PPM balances
        </p>
      </section>

      <aside
        aria-label="Known reconciliation issue"
        className="alert alert-info alert-soft mb-8 max-w-3xl items-start text-left"
      >
        <InformationCircleIcon
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0"
        />
        <div className="min-w-0 space-y-2 text-sm text-base-content">
          <p className="font-semibold">Known issue</p>
          <p className="font-normal">
            GL and PPM balances below can differ from the UCD PPM to GL
            Non-Sponsored Projects Reconciliation Report because:
          </p>
          <ol className="list-decimal space-y-1 pl-4 font-normal">
            <li>
              The timing of the WALTER and Datamart daily data refreshes is
              different.
            </li>
            <li>
              Certain transactions involving natural account 300001 are excluded
              in WALTER.
            </li>
          </ol>
          <p className="font-normal">
            We are actively researching these discrepancies to correct them.
          </p>
        </div>
      </aside>

      {isReconciliationPending ? (
        <p className="text-base-content/85 mt-4">
          Loading reconciliation data…
        </p>
      ) : isReconciliationError ? (
        <p className="text-error mt-4">Error loading reconciliation data.</p>
      ) : (
        <>
          {discrepancyCount === 0 && (
            <section className="bg-success/10 border border-success/30 rounded-lg p-6 mb-6">
              <p className="text-success font-medium">
                No discrepancies found. GL and PPM totals are in sync.
              </p>
            </section>
          )}

          <DataTable
            columns={columns}
            data={sorted}
            expandable={false}
            getRowProps={(row) => {
              if (!hasDiscrepancy(row.original)) {
                return {};
              }
              return { className: 'bg-warning/10' };
            }}
            globalFilter="none"
            pagination="off"
            tableActions={
              <ExportDataButton
                columns={csvColumns}
                data={sorted}
                filename={`reconciliation-${projectNumber}.csv`}
              />
            }
          />
        </>
      )}
    </main>
  );
}
