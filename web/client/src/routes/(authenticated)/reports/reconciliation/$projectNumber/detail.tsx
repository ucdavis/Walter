import { useUser } from '@/shared/auth/UserContext.tsx';
import { Nickname } from '@/components/project/Nickname.tsx';
import { useState } from 'react';
import {
  ArrowLeftIcon,
  ArrowsRightLeftIcon,
} from '@heroicons/react/24/outline';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import { ExportDataButton } from '@/components/ExportDataButton.tsx';
import { AggieEnterpriseLink } from '@/components/project/AggieEnterpriseLink.tsx';
import {
  buildAeFinancialPlanUrl,
  buildAeProjectBudgetUrl,
} from '@/lib/aggieEnterprise.ts';
import {
  glPpmReconciliationQueryOptions,
  glTransactionsQueryOptions,
  projectsByNumberQueryOptions,
  type GLPPMReconciliationRecord,
  type GLTransactionRecord,
} from '@/queries/project.ts';
import { formatCurrency } from '@/lib/currency.ts';
import { DataTable } from '@/shared/DataTable.tsx';

interface SearchParams {
  activity: string;
  dept: string;
  fund: string;
  program: string;
}

export const Route = createFileRoute(
  '/(authenticated)/reports/reconciliation/$projectNumber/detail'
)({
  component: RouteComponent,
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    activity: (search.activity as string) ?? '',
    dept: (search.dept as string) ?? '',
    fund: (search.fund as string) ?? '',
    program: (search.program as string) ?? '',
  }),
});

const strip = (v: string | null | undefined): string =>
  (v ?? '').replaceAll(/^"|"$/g, '');

function matchesPPM(
  r: GLPPMReconciliationRecord,
  search: SearchParams
): boolean {
  return (
    (r.financialDepartment ?? '') === search.dept &&
    (r.fundCode ?? '') === search.fund &&
    (r.programCode ?? '') === search.program &&
    (r.activityCode ?? '') === search.activity
  );
}

function matchesGL(t: GLTransactionRecord, search: SearchParams): boolean {
  return (
    (t.financialDepartment ?? '') === search.dept &&
    (t.fund ?? '') === search.fund &&
    (t.program ?? '') === search.program &&
    (t.activity ?? '') === search.activity
  );
}

interface PpmTaskRow {
  activityCode: string | null;
  activityDesc: string;
  balance: number;
  budget: number;
  expenses: number;
  fundCode: string | null;
  fundDesc: string;
  programCode: string | null;
  programDesc: string;
  projectNumber: string;
  projectOwningOrg: string | null;
  taskName: string | null;
  /** Empty when the task has no nickname. */
  taskNickname: string;
  taskNum: string;
}

const ppmTaskColumnHelper = createColumnHelper<PpmTaskRow>();

const ppmTaskColumns = [
  ppmTaskColumnHelper.accessor('projectOwningOrg', {
    cell: (info) => <span className="text-sm">{info.getValue() ?? '-'}</span>,
    header: 'Dept',
  }),
  ppmTaskColumnHelper.accessor('projectNumber', {
    cell: (info) => <span className="text-sm">{info.getValue()}</span>,
    header: 'Project',
  }),
  ppmTaskColumnHelper.accessor(
    (row) => [row.taskNum, row.taskNickname, row.taskName].join(' '),
    {
      cell: (info) => (
        <div className="text-sm">
          <div>{info.row.original.taskNum}</div>
          {(info.row.original.taskName || info.row.original.taskNickname) && (
            <div className="text-xs text-base-content/70">
              <Nickname
                name={info.row.original.taskName}
                nickname={info.row.original.taskNickname}
                secondary="tooltip"
              />
            </div>
          )}
        </div>
      ),
      header: 'Task',
      id: 'taskNum',
    }
  ),
  ppmTaskColumnHelper.accessor('fundCode', {
    cell: (info) => (
      <div className="text-sm">
        <div>{info.getValue() ?? '-'}</div>
        {info.row.original.fundDesc && (
          <div className="text-xs text-base-content/70">
            {info.row.original.fundDesc}
          </div>
        )}
      </div>
    ),
    header: 'Fund',
  }),
  ppmTaskColumnHelper.accessor('activityCode', {
    cell: (info) => (
      <div className="text-sm">
        <div>{info.getValue() ?? '-'}</div>
        {info.row.original.activityDesc && (
          <div className="text-xs text-base-content/70">
            {info.row.original.activityDesc}
          </div>
        )}
      </div>
    ),
    header: 'Activity',
  }),
  ppmTaskColumnHelper.accessor('budget', {
    cell: (info) => (
      <span className="flex justify-end text-sm">
        {formatCurrency(info.getValue())}
      </span>
    ),
    header: () => <span className="flex justify-end">Budget</span>,
  }),
  ppmTaskColumnHelper.accessor('expenses', {
    cell: (info) => (
      <span className="flex justify-end text-sm">
        {formatCurrency(info.getValue())}
      </span>
    ),
    header: () => <span className="flex justify-end">Expenses</span>,
  }),
  ppmTaskColumnHelper.accessor('balance', {
    cell: (info) => (
      <span className="flex justify-end text-sm">
        {formatCurrency(info.getValue())}
      </span>
    ),
    header: () => <span className="flex justify-end">Balance</span>,
  }),
];

const glColumnHelper = createColumnHelper<GLTransactionRecord>();

const glColumns = [
  glColumnHelper.accessor('journalAcctDate', {
    cell: (info) => (
      <span className="text-sm whitespace-nowrap">
        {info.getValue()
          ? new Date(info.getValue()!).toLocaleDateString()
          : '-'}
      </span>
    ),
    header: 'Date',
    size: 80,
  }),
  glColumnHelper.display({
    cell: (info) => (
      <span className="text-sm break-all">
        {buildChartString(info.row.original)}
      </span>
    ),
    header: 'Chart String',
    id: 'chartString',
    size: 220,
  }),
  glColumnHelper.accessor('journalName', {
    cell: (info) => <span className="text-sm">{info.getValue() ?? '-'}</span>,
    header: 'Journal',
  }),
  glColumnHelper.accessor('journalBatchName', {
    cell: (info) => <span className="text-sm">{info.getValue() ?? '-'}</span>,
    header: 'Batch',
  }),
  glColumnHelper.accessor('journalCategory', {
    cell: (info) => <span className="text-sm">{info.getValue() ?? '-'}</span>,
    header: 'Category',
  }),
  glColumnHelper.accessor('journalLineDescription', {
    cell: (info) => (
      <span className="text-sm max-w-xs truncate block">
        {info.getValue() ?? '-'}
      </span>
    ),
    header: 'Description',
  }),
  glColumnHelper.accessor('actualAmount', {
    cell: (info) => (
      <span className="flex justify-end text-sm">
        {formatCurrency(info.getValue())}
      </span>
    ),
    header: () => <span className="flex justify-end">Amount</span>,
    size: 90,
  }),
];

const ppmTaskCsvColumns = [
  { header: 'Dept', key: 'projectOwningOrg' as const },
  { header: 'Project', key: 'projectNumber' as const },
  { header: 'Task', key: 'taskNum' as const },
  { header: 'Task Name', key: 'taskName' as const },
  { header: 'Task Nickname', key: 'taskNickname' as const },
  { header: 'Fund', key: 'fundCode' as const },
  { header: 'Fund Description', key: 'fundDesc' as const },
  { header: 'Program', key: 'programCode' as const },
  { header: 'Program Description', key: 'programDesc' as const },
  { header: 'Activity', key: 'activityCode' as const },
  { header: 'Activity Description', key: 'activityDesc' as const },
  { format: 'currency' as const, header: 'Budget', key: 'budget' as const },
  { format: 'currency' as const, header: 'Expenses', key: 'expenses' as const },
  { format: 'currency' as const, header: 'Balance', key: 'balance' as const },
];

const glCsvColumns = [
  { header: 'Fund', key: 'fund' as const },
  { header: 'Fund Description', key: 'fundDescription' as const },
  { header: 'Financial Dept', key: 'financialDepartment' as const },
  {
    header: 'Financial Dept Description',
    key: 'financialDepartmentDescription' as const,
  },
  { header: 'Account', key: 'account' as const },
  { header: 'Account Description', key: 'accountDescription' as const },
  { header: 'Purpose', key: 'purpose' as const },
  { header: 'Purpose Description', key: 'purposeDescription' as const },
  { header: 'Program', key: 'program' as const },
  { header: 'Program Description', key: 'programDescription' as const },
  { header: 'Project', key: 'project' as const },
  { header: 'Project Description', key: 'projectDescription' as const },
  { header: 'Activity', key: 'activity' as const },
  { header: 'Activity Description', key: 'activityDescription' as const },
  { header: 'Document Type', key: 'documentType' as const },
  { header: 'Document Number', key: 'accountingSequenceNumber' as const },
  { header: 'Tracking Number', key: 'trackingNo' as const },
  { header: 'Reference', key: 'reference' as const },
  { header: 'JE Source', key: 'journalSource' as const },
  { header: 'JE Category', key: 'journalCategory' as const },
  { header: 'JE Batch Name', key: 'journalBatchName' as const },
  { header: 'JE Name', key: 'journalName' as const },
  { header: 'JE Accounting Period', key: 'periodName' as const },
  {
    format: 'date' as const,
    header: 'JE Accounting Date',
    key: 'journalAcctDate' as const,
  },
  {
    format: 'currency' as const,
    header: 'Amount',
    key: 'actualAmount' as const,
  },
  { header: 'JE Line Description', key: 'journalLineDescription' as const },
];

function buildChartString(t: GLTransactionRecord): string {
  return [
    t.entity,
    t.fund,
    t.financialDepartment,
    t.account,
    t.purpose,
    t.program,
    t.project,
    t.activity,
  ]
    .filter(Boolean)
    .join('-');
}

function RouteComponent() {
  const { projectNumber } = Route.useParams();
  const user = useUser();
  const search = Route.useSearch();

  const { data: projects } = useQuery(
    projectsByNumberQueryOptions([projectNumber], user)
  );
  const {
    data: reconciliation,
    isError: isReconciliationError,
    isPending: isReconciliationPending,
  } = useQuery(glPpmReconciliationQueryOptions([projectNumber], user));

  const {
    data: transactions,
    isError: isTransactionsError,
    isPending: isTransactionsPending,
  } = useQuery(glTransactionsQueryOptions([projectNumber], user));

  const isPending = isReconciliationPending || isTransactionsPending;
  const isError = isReconciliationError || isTransactionsError;

  // Find the specific reconciliation record
  const ppmRecord = reconciliation?.find((r) => matchesPPM(r, search));

  // Aggregate PPM records at the task level, filtered by chart string
  const ppmTasks = Object.values(
    (projects ?? [])
      .filter(
        (p) =>
          p.projectNumber === projectNumber &&
          strip(p.fundCode) === strip(search.fund) &&
          strip(p.programCode) === strip(search.program) &&
          strip(p.activityCode) === strip(search.activity)
      )
      .reduce<Record<string, PpmTaskRow>>((acc, p) => {
        const key = p.taskNum ?? '';
        if (!acc[key]) {
          acc[key] = {
            activityCode: p.activityCode ?? null,
            activityDesc: p.activityDesc ?? '',
            balance: 0,
            budget: 0,
            expenses: 0,
            fundCode: p.fundCode ?? null,
            fundDesc: p.fundDesc ?? '',
            programCode: p.programCode ?? null,
            programDesc: p.programDesc ?? '',
            projectNumber: p.projectNumber,
            projectOwningOrg: p.projectOwningOrg ?? null,
            taskName: p.taskName ?? null,
            taskNickname: p.taskNickname ?? '',
            taskNum: p.taskNum ?? '',
          };
        }
        acc[key].budget += p.ppmBudget;
        acc[key].expenses += p.ppmExpenses;
        acc[key].balance += p.ppmBudget - p.ppmExpenses;
        return acc;
      }, {})
  );

  const [accountFilter, setAccountFilter] = useState<
    'all' | 'revenue' | 'expense'
  >('all');

  const glTransactions = (transactions ?? []).filter((t) =>
    matchesGL(t, search)
  );

  const filteredGlTransactions = glTransactions.filter((t) => {
    if (accountFilter === 'revenue') {
      return t.naturalAccountType?.startsWith('4');
    }
    if (accountFilter === 'expense') {
      return t.naturalAccountType?.startsWith('5');
    }
    return true;
  });

  const oracleProjectId = reconciliation?.find(
    (r) => r.oracleProjectId != null
  )?.oracleProjectId;
  const budgetUrl = buildAeProjectBudgetUrl(oracleProjectId);
  const financialPlanUrl = buildAeFinancialPlanUrl(oracleProjectId);

  const projectName =
    reconciliation
      ?.find((record) => record.projectDescription?.trim())
      ?.projectDescription?.trim() ||
    projects
      ?.find((project) => project.displayName?.trim())
      ?.displayName.trim() ||
    projectNumber;
  const chartSegments = [
    { label: 'Department', value: search.dept },
    { label: 'GL Fund', value: search.fund },
    { label: 'Program', value: search.program },
    { label: 'Activity', value: search.activity },
  ];

  return (
    <main className="container min-w-0 pb-8">
      <section className="mt-8 mb-8">
        <div className="mb-12 flex flex-wrap gap-2">
          <Link
            className="btn btn-sm"
            params={{ projectNumber }}
            to="/reports/reconciliation/$projectNumber/"
          >
            <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
            Back to Reconciliation
          </Link>
        </div>
        <p className="mb-2 flex items-center gap-2 font-semibold uppercase text-base-content/70">
          <ArrowsRightLeftIcon aria-hidden="true" className="size-4 shrink-0" />
          Reconciliation Detail
        </p>
        <h1 className="h1 max-w-5xl">{projectName}</h1>
        <p className="mt-2 font-semibold text-base-content/80">
          Project {projectNumber}
        </p>
        <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {chartSegments.map(({ label, value }) => (
            <div className="flex min-w-0 items-baseline gap-2" key={label}>
              <dt className="text-base-content/70">{label}</dt>
              <dd className="break-all font-medium">{value || '-'}</dd>
            </div>
          ))}
        </dl>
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
      </section>

      {isPending ? (
        <p className="text-base-content/70 mt-4">
          Loading reconciliation data…
        </p>
      ) : isError ? (
        <p className="text-error mt-4">Error loading reconciliation data.</p>
      ) : (
        <>
          {/* Summary Comparison */}
          <section className="mb-8">
            <h2 className="h2 mb-4">Summary</h2>
            {ppmRecord ? (
              <div className="stats shadow stats-vertical bg-base-200 lg:stats-horizontal w-full">
                <div className="stat">
                  <div className="uppercase font-sans font-bold">GL</div>
                  <div className="text-2xl">
                    {formatCurrency(ppmRecord.glActualAmount)}
                  </div>
                </div>
                <div className="stat">
                  <div className="uppercase font-sans font-bold">PPM</div>
                  <div className="text-2xl">
                    {formatCurrency(ppmRecord.ppmBudBal)}
                  </div>
                </div>
                <div className="stat">
                  <div className="uppercase font-sans font-bold text-base-content/70">
                    Difference
                  </div>
                  <div className="text-2xl font-sans font-bold">
                    {formatCurrency(
                      ppmRecord.glActualAmount + ppmRecord.ppmBudBal
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-base-content/85">No record found.</p>
            )}
          </section>

          {/* PPM Task Breakdown */}
          <section className="mb-8">
            <h2 className="h2 mb-4">PPM Tasks ({ppmTasks.length})</h2>
            <DataTable
              columns={ppmTaskColumns}
              data={ppmTasks}
              expandable={true}
              pagination="auto"
              tableActions={
                <ExportDataButton
                  columns={ppmTaskCsvColumns}
                  data={ppmTasks}
                  filename="ppm-tasks.csv"
                />
              }
            />
          </section>

          {/* GL Transaction Listings */}
          <section className="mb-8">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="h2">
                GL Transactions ({filteredGlTransactions.length})
              </h2>
              <div className="join">
                <button
                  className={`btn btn-sm join-item${accountFilter === 'all' ? ' btn-active' : ''}`}
                  onClick={() => setAccountFilter('all')}
                  type="button"
                >
                  All
                </button>
                <button
                  className={`btn btn-sm join-item${accountFilter === 'revenue' ? ' btn-active' : ''}`}
                  onClick={() => setAccountFilter('revenue')}
                  type="button"
                >
                  Revenue
                </button>
                <button
                  className={`btn btn-sm join-item${accountFilter === 'expense' ? ' btn-active' : ''}`}
                  onClick={() => setAccountFilter('expense')}
                  type="button"
                >
                  Expenses
                </button>
              </div>
            </div>
            {filteredGlTransactions.length === 0 ? (
              <p className="text-base-content/85">No GL transactions found.</p>
            ) : (
              <DataTable
                columns={glColumns}
                data={filteredGlTransactions}
                expandable={true}
                initialState={{
                  sorting: [{ desc: true, id: 'journalAcctDate' }],
                }}
                pagination="auto"
                tableActions={
                  <ExportDataButton
                    columns={glCsvColumns}
                    data={filteredGlTransactions}
                    filename="gl-transactions.csv"
                  />
                }
              />
            )}
          </section>
        </>
      )}
    </main>
  );
}
