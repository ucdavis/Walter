import { formatCurrency } from '@/lib/currency.ts';
import {
  getAlertsForProject,
  getAwardEndedAlert,
  type Alert,
} from '@/lib/projectAlerts.ts';
import type { ProjectSummary } from '@/lib/projectSummary.ts';
import {
  CalendarIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import { Link } from '@tanstack/react-router';

function AlertIcon({ type }: { type: Alert['type'] }) {
  if (type === 'reconciliation-balanced') {
    return <CheckCircleIcon className="h-5 w-5" />;
  }
  if (type === 'award-ended' || type === 'ending-soon') {
    return <CalendarIcon className="h-5 w-5" />;
  }
  if (type === 'negative-balance' || type === 'reconciliation-issue') {
    return <ExclamationCircleIcon className="h-5 w-5" />;
  }
  return <ExclamationTriangleIcon className="h-5 w-5" />;
}

function isReconciliationAlert(type: Alert['type']) {
  return type === 'reconciliation-issue' || type === 'reconciliation-balanced';
}

interface AlertCardProps {
  alert: Alert;
  balance: number;
  linkParams?: { iamId: string; projectNumber: string };
}

export function AlertCard({ alert, balance, linkParams }: AlertCardProps) {
  const showBalance =
    alert.type === 'negative-balance' || alert.type === 'low-budget';

  const content = (
    <>
      <AlertIcon type={alert.type} />
      <span className="text-base-content">
        {alert.message}
        {showBalance && ` (${formatCurrency(balance)})`}
      </span>
    </>
  );

  if (linkParams) {
    if (isReconciliationAlert(alert.type)) {
      return (
        <div role="alert">
          <Link
            className={`alert alert-${alert.severity} alert-soft`}
            params={{ projectNumber: linkParams.projectNumber }}
            to="/reports/reconciliation/$projectNumber/"
          >
            {content}
          </Link>
        </div>
      );
    }

    return (
      <div role="alert">
        <Link
          className={`alert alert-${alert.severity} alert-soft`}
          params={linkParams}
          to="/projects/$iamId/$projectNumber/"
        >
          {content}
        </Link>
      </div>
    );
  }

  return (
    <div className={`alert alert-${alert.severity} alert-soft`} role="alert">
      {content}
    </div>
  );
}

interface ProjectAlertsProps {
  iamId?: string;
  prefix?: string;
  reconciliationStatus?: 'balanced' | 'discrepancy';
  summary: ProjectSummary;
}

export function ProjectAlerts({
  iamId,
  prefix,
  reconciliationStatus,
  summary,
}: ProjectAlertsProps) {
  const alerts = getAlertsForProject(summary, prefix);
  const awardEndedAlert = getAwardEndedAlert(summary);
  const showReconciliationStatus = summary.isInternal || summary.isCapital;

  if (awardEndedAlert) {
    alerts.unshift(awardEndedAlert);
  }

  if (showReconciliationStatus && reconciliationStatus === 'discrepancy') {
    alerts.push({
      id: `reconciliation-issue-${summary.projectNumber}`,
      message: `${prefix ?? 'This project '}has a GL/PPM reconciliation discrepancy. Click here to view details.`,
      severity: 'warning',
      type: 'reconciliation-issue',
    });
  }

  if (showReconciliationStatus && reconciliationStatus === 'balanced') {
    alerts.push({
      id: `reconciliation-balanced-${summary.projectNumber}`,
      message: `${prefix ?? ''}GL/PPM is Balanced. Click here to view.`,
      severity: 'success',
      type: 'reconciliation-balanced',
    });
  }

  if (alerts.length === 0) {
    return null;
  }

  const linkParams = iamId
    ? { iamId, projectNumber: summary.projectNumber }
    : undefined;

  return (
    <div className="mt-6 flex flex-col gap-3">
      {alerts.map((alert) => (
        <AlertCard
          alert={alert}
          balance={summary.totals.balance}
          key={alert.id}
          linkParams={linkParams}
        />
      ))}
    </div>
  );
}
