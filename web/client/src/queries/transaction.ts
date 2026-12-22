import { useQuery } from '@tanstack/react-query';
import {
  financialViewerKey,
  type User,
  viewerQueryFn,
} from '@/queries/user.ts';
import { useUser } from '@/shared/auth/UserContext.tsx';

export interface Transaction {
  accountingPeriod: string;
  burdenedCostInReceiverLedgerCurrency: number;
  contractNumber: string;
  creationDate: string;
  expenditureCategory: string;
  expenditureItemDate: string;
  expenditureType: string;
  fundingSources: string;
  projectNumber: string;
  rawCostInReceiverLedgerCurrency: number;
  taskNumber: string;
}

export const transactionsForProjectQueryOptions = (
  projectCodes: string[],
  user: User
) => ({
  queryFn: viewerQueryFn<Transaction[]>(
    `/api/project/transactions?projectCodes=${encodeURIComponent(projectCodes.join(','))}`,
    user.viewerScope
  ),
  queryKey: [
    'transactions',
    'projects',
    projectCodes,
    financialViewerKey(user),
  ] as const,
  staleTime: 60 * 60 * 1000, // 1 hour
});

export const useTransactionsForProjectQuery = (projectCodes: string[]) => {
  return useQuery(transactionsForProjectQueryOptions(projectCodes, useUser()));
};
