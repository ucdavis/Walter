import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { fetchJson, HttpError, postJson } from '@/lib/api.ts';

// Server JSON for /api/projections. DateOnly fields arrive as 'YYYY-MM-DD', DateTime as full ISO strings.

export type ProjectionExpenseKind = 'OneTime' | 'Monthly';

export interface ProjectionBudget {
  budget: number;
  committed: number;
  expenditureCategory: string;
  spentToDate: number;
}

export interface ProjectionActual {
  amount: number;
  expenditureCategory: string;
  month: string;
}

export interface ProjectionRunRate {
  expenditureCategory: string;
  historyMonths: number;
  monthlyAmount: number;
}

export interface ProjectionExpense {
  /** Per month for Monthly; total for OneTime. Signed amounts include planned credits. */
  amount: number;
  description: string;
  endMonth: string | null;
  expenditureCategory: string;
  /** Source-local editor identity; removed IDs need not be retained. */
  id: number;
  kind: ProjectionExpenseKind;
  startMonth: string;
}

export interface ProjectionHistoricalExpenseOverride {
  /** Explicit zero suppresses the captured estimate until restored. */
  amount: number;
  expenditureCategory: string;
}

export interface CategoryBudgetAdjustment {
  amount: number;
  expenditureCategory: string;
}

export interface ProjectionFundingSource {
  actuals: ProjectionActual[];
  awardName: string | null;
  awardNumber: string | null;
  /** Plan-only adjustment; captured budget, spending, and commitments stay intact. */
  balanceAdjustment: number;
  budgets: ProjectionBudget[];
  /** Exact UTC capture time of this source's financial inputs. */
  capturedAt: string;
  capturedEndDate: string | null;
  capturedStartDate: string | null;
  /** Net scenario changes; a zero entry explicitly establishes an absent category. */
  categoryAdjustments: CategoryBudgetAdjustment[];
  endDate: string | null;
  expenses: ProjectionExpense[];
  historicalExpenseOverrides: ProjectionHistoricalExpenseOverride[];
  id: number;
  /** Fixed initial definition for planned general-pool funding. */
  initialPlannedBalance: number;
  /** Editable label; captured project and task names remain unchanged. */
  name: string;
  plannedBudgetMode: 'GeneralPool' | 'Categories' | null;
  projectName: string | null;
  projectNumber: string | null;
  /** Null for planned funding and sources captured before the org was recorded. */
  projectOwningOrgCode?: string | null;
  projectType: string | null;
  runRates: ProjectionRunRate[];
  sourceKind: 'Task' | 'Planned';
  startDate: string | null;
  taskName: string | null;
  taskNumber: string | null;
}

export interface ProjectionFundingAllocation {
  endDate: string | null;
  /** Null means funded outside this plan's sources: counted as funded, not charged. */
  fundingSourceId: number | null;
  percent: number;
  startDate: string | null;
}

export interface ProjectionAppointment {
  allocations: ProjectionFundingAllocation[];
  /** Fraction of salary; a supplied zero remains an explicit rate. */
  cbrRate: number;
  colaMonth: number;
  colaRate: number;
  employeeId: string | null;
  endDate: string | null;
  /** Appointment's monthly cost, split by funding share without FTE or COLA scaling. */
  feeRemissionMonthly: number | null;
  fte: number;
  hasUnmatchedFunding: boolean;
  id: number;
  /** Imported appointments use snapshot-based pay; planned future hires use their entered starting rate. */
  isSeeded: boolean;
  jobCode: string | null;
  /** 1.0-FTE monthly rate at the snapshot, or at a planned future hire's start; null needs input. */
  monthlySalary: number | null;
  name: string;
  positionNumber: string | null;
  rateSet: string;
  startDate: string | null;
  title: string | null;
  vacationAccrualRate: number;
}

export type CapturedFundingSource = Pick<
  ProjectionFundingSource,
  'id' | 'name' | 'projectNumber' | 'projectOwningOrgCode' | 'taskNumber'
>;

export type CapturedAppointment = Omit<
  ProjectionAppointment,
  'allocations' | 'employeeId' | 'hasUnmatchedFunding' | 'isSeeded'
> & { allocations: ProjectionFundingAllocation[] | null };

export interface ProjectionComparison {
  appointments: CapturedAppointment[];
  fundingSources: CapturedFundingSource[];
}

export interface ProjectionContent {
  appointments: ProjectionAppointment[];
  comparison: ProjectionComparison;
  /** Inclusive plan duration anchored to the original snapshot month. */
  forecastMonths: number;
  fundingSources: ProjectionFundingSource[];
  historyMonths: number;
  /** High-water marks include identities retired during setup or after an ordinary save. */
  lastAppointmentId: number;
  lastFundingSourceId: number;
  /** Optional plain-text context for this scenario. */
  notes: string | null;
}

export interface ProjectionDraft {
  content: ProjectionContent;
  name: string;
  /** Original plan capture and salary base. */
  seededAt: string;
}

export interface Projection extends ProjectionDraft {
  createdAt: string;
  createdBy: string | null;
  id: number;
  piEmployeeId: string;
  updatedAt: string;
  updatedBy: string | null;
}

export interface ProjectionRosterEntry {
  appointmentId: number;
  fundingSourceIds: number[];
}

export interface ProjectionSeedResponse {
  draft: ProjectionDraft;
  roster: ProjectionRosterEntry[];
}

export interface ProjectionSummary {
  createdAt: string;
  createdBy: string | null;
  createdByName?: string | null;
  id: number;
  name: string;
  piName?: string | null;
  seededAt: string;
  updatedAt: string;
  updatedBy: string | null;
}

export interface RecentProjectionSummary extends ProjectionSummary {
  piIamId: string;
  piName: string;
}

export interface JobCode {
  cbr: number | null;
  jobCode: string;
  rateSet: string;
  title: string | null;
  vacationAccrual: number | null;
}

export interface ProjectionLookups {
  appointmentDefaults: ProjectionAppointmentDefaults;
  expenditureCategories: string[];
  jobCodes: JobCode[];
}

/** Server-owned planning assumptions for a new hypothetical appointment. */
export interface ProjectionAppointmentDefaults {
  cbrRate: number;
  colaMonth: number;
  colaRate: number;
  fte: number;
}

export const projectionListQueryOptions = (iamId: string) => ({
  queryFn: () =>
    fetchJson<ProjectionSummary[]>(
      `/api/projections/by-iam/${encodeURIComponent(iamId)}`
    ),
  queryKey: ['projections', 'by-iam', iamId] as const,
});

export const recentProjectionsQueryOptions = () => ({
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    fetchJson<RecentProjectionSummary[]>('/api/projections/recent', {}, signal),
  queryKey: ['projections', 'recent'] as const,
});

export const projectionQueryOptions = (id: number) => ({
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    fetchJson<Projection>(`/api/projections/${id}`, {}, signal),
  queryKey: ['projections', id] as const,
});

export const projectionLookupsQueryOptions = () => ({
  queryFn: () => fetchJson<ProjectionLookups>('/api/projections/lookups'),
  queryKey: ['projections', 'lookups'] as const,
  staleTime: 60 * 60 * 1000, // 1 hour; reference data
});

export type CreateProjectionDraftRequest = {
  creationKey: string;
  draft: ProjectionDraft;
};

export type DuplicateProjectionRequest = {
  creationKey: string;
  name: string;
};

/** A wizard owns this one capture; query refreshes must not replace its draft. */
export const fetchProjectionSeed = (iamId: string, historyMonths: number) =>
  fetchJson<ProjectionSeedResponse>(
    `/api/projections/by-iam/${encodeURIComponent(iamId)}/seed?historyMonths=${historyMonths}`
  );

export interface ProjectionSourceSummary {
  availableBalance: number;
  capturedAt: string;
  projectName: string | null;
  projectNickname?: string | null;
  projectNumber: string;
  projectType: string | null;
  taskName: string | null;
  taskNickname?: string | null;
  taskNumber: string | null;
}

export const projectionSourceCatalogQueryOptions = (iamId: string) => ({
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    fetchJson<ProjectionSourceSummary[]>(
      `/api/projections/by-iam/${encodeURIComponent(iamId)}/sources`,
      {},
      signal
    ),
  queryKey: ['projections', 'sources', iamId] as const,
});

/** Imports only selected financial inputs; existing employee assumptions stay in the draft. */
export const importProjectionSources = (
  iamId: string,
  sources: Pick<ProjectionSourceSummary, 'projectNumber' | 'taskNumber'>[]
) =>
  postJson<ProjectionFundingSource[]>(
    `/api/projections/by-iam/${encodeURIComponent(iamId)}/sources/import`,
    { sources }
  );

async function cacheCreatedProjection(
  queryClient: QueryClient,
  iamId: string,
  saved: Projection
) {
  const detailKey = projectionQueryOptions(saved.id).queryKey;
  const listKey = projectionListQueryOptions(iamId).queryKey;
  await Promise.all([
    queryClient.cancelQueries({ exact: true, queryKey: detailKey }),
    queryClient.cancelQueries({ exact: true, queryKey: listKey }),
  ]);
  // Retrying a lost create response can return a plan already edited elsewhere.
  queryClient.setQueryData<Projection>(detailKey, (current) =>
    current &&
    orderedTimestamp(current.updatedAt) > orderedTimestamp(saved.updatedAt)
      ? current
      : saved
  );
  queryClient.setQueryData<ProjectionSummary[]>(listKey, (current) => {
    const existing = current?.find(({ id }) => id === saved.id);
    const summary =
      existing &&
      orderedTimestamp(existing.updatedAt) > orderedTimestamp(saved.updatedAt)
        ? existing
        : {
            createdAt: saved.createdAt,
            createdBy: saved.createdBy,
            createdByName: existing?.createdByName,
            id: saved.id,
            name: saved.name,
            piName: existing?.piName,
            seededAt: saved.seededAt,
            updatedAt: saved.updatedAt,
            updatedBy: saved.updatedBy,
          };
    return [summary, ...(current ?? []).filter(({ id }) => id !== saved.id)];
  });
  await queryClient.invalidateQueries({
    queryKey: listKey,
    refetchType: 'none',
  });
  await queryClient.invalidateQueries(recentProjectionsQueryOptions());
}

export const useCreateProjectionDraft = (iamId: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CreateProjectionDraftRequest) =>
      postJson<Projection>(
        `/api/projections/by-iam/${encodeURIComponent(iamId)}`,
        request
      ),
    onSuccess: (saved) => cacheCreatedProjection(queryClient, iamId, saved),
    retry: false,
  });
};

export const useDuplicateProjection = (iamId: string, id: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: DuplicateProjectionRequest) =>
      postJson<Projection>(`/api/projections/${id}/duplicate`, request),
    onSuccess: (saved) => cacheCreatedProjection(queryClient, iamId, saved),
    retry: false,
  });
};

export type SaveProjectionRequest = Omit<ProjectionDraft, 'seededAt'> & {
  /** Opaque server strings. Parsing through Date would lose datetime2 precision. */
  expectedSeededAt: string;
  expectedUpdatedAt: string;
};

/** A reviewed merge of the saved plan with later source data. */
export type RefreshProjectionRequest = {
  content: ProjectionContent;
  expectedUpdatedAt: string;
  seededAt: string;
};

/** Compare UTC tokens only for cache ordering; transmit the original strings unchanged. */
export function orderedTimestamp(timestamp: string) {
  return timestamp.replace(
    /(?:\.(\d{1,7}))?Z$/,
    (_match, fraction = '') => `.${String(fraction).padEnd(7, '0')}Z`
  );
}

/** Save and Refresh both replace the saved plan, so they share its cache rules. */
const usePlanWrite = <Request>(
  id: number,
  operation: 'refresh' | 'save',
  send: (request: Request) => Promise<Projection>
) => {
  const queryClient = useQueryClient();
  const queryKey = projectionQueryOptions(id).queryKey;
  return useMutation({
    mutationFn: send,
    mutationKey: ['projections', id, operation],
    onMutate: () => queryClient.cancelQueries({ exact: true, queryKey }),
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({ exact: true, queryKey });
      // A response from a plan left open earlier must not replace a newer cached acknowledgement.
      queryClient.setQueryData<Projection>(queryKey, (current) =>
        current &&
        orderedTimestamp(current.updatedAt) > orderedTimestamp(saved.updatedAt)
          ? current
          : saved
      );
      await queryClient.invalidateQueries({
        queryKey: ['projections', 'by-iam'],
        refetchType: 'none',
      });
      await queryClient.invalidateQueries(recentProjectionsQueryOptions());
    },
    retry: false,
  });
};

export const useSaveProjection = (id: number) =>
  usePlanWrite(id, 'save', (request: SaveProjectionRequest) =>
    fetchJson<Projection>(`/api/projections/${id}`, {
      body: JSON.stringify(request),
      method: 'PUT',
    })
  );

export const useRefreshProjection = (id: number) =>
  usePlanWrite(id, 'refresh', (request: RefreshProjectionRequest) =>
    postJson<Projection>(`/api/projections/${id}/refresh`, request)
  );

export const useDeleteProjection = (iamId: string, id: number) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (expectedUpdatedAt: string) => {
      try {
        await fetchJson<void>(
          `/api/projections/${id}?expectedUpdatedAt=${encodeURIComponent(expectedUpdatedAt)}`,
          { method: 'DELETE' }
        );
      } catch (error) {
        // A lost success response can be retried: 404 confirms absence; 403 does not.
        if (!(error instanceof HttpError && error.status === 404)) {
          throw error;
        }
      }
    },
    onSuccess: async () => {
      const queryKey = projectionListQueryOptions(iamId).queryKey;
      await queryClient.cancelQueries({ exact: true, queryKey });
      queryClient.setQueryData<ProjectionSummary[]>(queryKey, (current) =>
        current?.filter((plan) => plan.id !== id)
      );
      await queryClient.invalidateQueries({
        exact: true,
        queryKey,
        refetchType: 'none',
      });
      await queryClient.invalidateQueries(recentProjectionsQueryOptions());
    },
    retry: false,
  });
};
