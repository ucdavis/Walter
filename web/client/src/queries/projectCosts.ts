import { projectReportOptions } from '@/queries/project.ts';
import { financialViewerKey, type User } from '@/queries/user.ts';

/** One PPM expenditure item; expenditure category and type are 'CODE - Name'. */
export interface ProjectCostRecord {
  accountingDate: string;
  /** 'Mon-YY', e.g. 'Sep-26'. */
  accountingPeriod: string;
  adjustingItem: string | null;
  awardEndDate: string | null;
  awardName: string | null;
  /** Null for internal (non-sponsored) projects, as are the other award fields. */
  awardNumber: string | null;
  awardStartDate: string | null;
  awardStatus: string | null;
  awardType: string | null;
  billable: string;
  burdenedCost: number;
  comment: string | null;
  document: string;
  documentEntry: string;
  expenditureBatch: string;
  expenditureBusinessUnit: string;
  expenditureCategory: string;
  expenditureItemDate: string;
  expenditureOrgCode: string;
  expenditureOrgName: string;
  expenditureType: string;
  invoicedStatus: string;
  projectBusinessUnit: string;
  projectEndDate: string | null;
  projectName: string;
  /** Shared nickname attached by the server; absent when none is set. */
  projectNickname?: string | null;
  projectNumber: string;
  projectOwningOrgCode: string;
  projectOwningOrgName: string;
  projectStartDate: string;
  projectStatus: string;
  projectType: string;
  rawCost: number;
  revenueStatus: string;
  sourceTransactionNumber: number | null;
  /** Null on sponsored rows, as are the other task chart fields. */
  taskActivityCode: string | null;
  taskActivityName: string | null;
  taskFundCode: string | null;
  taskFundName: string | null;
  taskName: string;
  /** Shared nickname for this row's task; absent when none is set. */
  taskNickname?: string | null;
  taskNumber: string;
  taskProgramCode: string | null;
  taskProgramName: string | null;
  taskPurposeCode: string | null;
  taskPurposeName: string | null;
  taskStatus: string;
  transactionNumber: number;
  transferredFromTransactionNumber: number | null;
}

export const projectCostsQueryOptions = (
  projectNumber: string,
  user: User
) => ({
  ...projectReportOptions<ProjectCostRecord[]>(
    projectNumber,
    user,
    `/api/project/costs/${encodeURIComponent(projectNumber)}`
  ),
  queryKey: ['project-costs', projectNumber, financialViewerKey(user)] as const,
});
