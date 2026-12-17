import { useImperativeHandle, useMemo, useState, type Ref } from 'react';
import type { AllocationEditorHandle } from '@/components/projections/AllocationEditor.tsx';
import { AppointmentDistributionEditor } from '@/components/projections/staffing/AppointmentDistributionEditor.tsx';
import {
  distributionRow,
  readDistribution,
  type DistributionRow,
} from '@/lib/projectionDistribution.ts';
import type { ProjectionFundingAllocation } from '@/queries/projections.ts';
import { computePiProjection } from '@/lib/piProjection.ts';
import { buildSourceFundingBalances } from '@/lib/projectionFundingBalances.ts';
import { EyeIcon, PencilSquareIcon } from '@heroicons/react/24/outline';
import { fundingMonths } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';
import { appointmentName } from '@/components/projections/staffing/staffing.ts';
import type { StaffingProps } from '@/components/projections/staffing/staffing.ts';
import {
  AppointmentAlerts,
  getAppointmentAlerts,
} from '@/components/projections/staffing/AppointmentAlerts.tsx';
import {
  coverageText,
  eligibleShares,
  isBalanced,
  pct,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';
import {
  replaceAppointmentAllocations,
  staffingPeriods,
} from '@/lib/projectionAllocations.ts';
import { getAppointmentFundingShortfalls } from '@/lib/projectionFundingBalances.ts';
import { formatDate } from '@/lib/date.ts';
import {
  AppointmentsSidebar,
  type AppointmentSelection,
} from '@/components/projections/staffing/AppointmentsSidebar.tsx';
import { AppointmentFundingCharts } from '@/components/projections/staffing/AppointmentFundingCharts.tsx';
import { AllAppointmentsFunding } from '@/components/projections/staffing/AllAppointmentsFunding.tsx';

export function AppointmentWorkspace({
  editorRef,
  months: draftMonths,
  onAdd,
  onApply,
  onEdit,
  onSelect: select,
  onViewSource,
  plan: draftPlan,
  selectedId,
  sourceBalances: draftBalances,
  window,
}: Pick<
  StaffingProps,
  | 'months'
  | 'onApply'
  | 'onEdit'
  | 'onViewSource'
  | 'plan'
  | 'sourceBalances'
  | 'window'
> & {
  editorRef: Ref<AllocationEditorHandle>;
  onAdd: () => void;
  onSelect: (id: AppointmentSelection) => void;
  selectedId?: AppointmentSelection;
}) {
  const [edits, setEdits] = useState<
    Record<
      number,
      {
        allocations: ProjectionFundingAllocation[];
        rows: DistributionRow[];
        visible: boolean;
      }
    >
  >({});
  const [applyError, setApplyError] = useState<string | null>(null);
  const plan = useMemo(
    () =>
      Object.keys(edits).length
        ? {
            ...draftPlan,
            content: {
              ...draftPlan.content,
              appointments: draftPlan.content.appointments.map((appointment) =>
                edits[appointment.id]
                  ? {
                      ...appointment,
                      allocations: edits[appointment.id].allocations,
                      hasUnmatchedFunding:
                        appointment.hasUnmatchedFunding &&
                        JSON.stringify(appointment.allocations) ===
                          JSON.stringify(edits[appointment.id].allocations),
                    }
                  : appointment
              ),
            },
          }
        : draftPlan,
    [draftPlan, edits]
  );
  const preview = useMemo(
    () => (plan === draftPlan ? null : computePiProjection(plan)),
    [draftPlan, plan]
  );
  const months = preview?.appointmentFunding ?? draftMonths;
  const sourceBalances = useMemo(
    () =>
      preview
        ? buildSourceFundingBalances(plan.content.fundingSources, preview.rows)
        : draftBalances,
    [draftBalances, plan.content.fundingSources, preview]
  );
  const { appointments, fundingSources: sources } = plan.content;
  useImperativeHandle(editorRef, () => ({
    read: () => {
      const entries = Object.entries(edits).filter(([id]) =>
        draftPlan.content.appointments.some(
          (appointment) => appointment.id === Number(id)
        )
      );
      if (!entries.length) {
        return null;
      }
      const changed = entries.filter(([id, edit]) => {
        const original = draftPlan.content.appointments.find(
          (a) => a.id === Number(id)
        );
        const { allocations, error } = readDistribution(
          edit.rows,
          draftPlan,
          Number(id)
        );
        return (
          error ||
          JSON.stringify(original?.allocations) !== JSON.stringify(allocations)
        );
      });
      return {
        appointmentId: Number(changed[0]?.[0] ?? entries[0]?.[0] ?? selectedId),
        hasChanges: changed.length > 0,
        kind: 'allocation',
        validationMessage:
          changed
            .map(
              ([id, edit]) =>
                readDistribution(edit.rows, draftPlan, Number(id)).error
            )
            .find(Boolean) ?? null,
      };
    },
  }));
  function closeEditor(id: number) {
    setEdits((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
    setApplyError(null);
    document.getElementById('edit-funding-' + id)?.focus();
  }
  function openEditor(id: number) {
    const item = appointments.find((appointment) => appointment.id === id);
    if (!item) {
      return;
    }
    select(id);
    setEdits((current) =>
      current[id]
        ? { ...current, [id]: { ...current[id], visible: true } }
        : {
            ...current,
            [id]: {
              allocations: item.allocations,
              rows: item.allocations.map(distributionRow),
              visible: true,
            },
          }
    );
  }
  const forecastWindow = {
    endMonth: window.endDate.slice(0, 7),
    startMonth: window.startDate.slice(0, 7),
  };
  const people = appointments.map((item) => {
    const periods = staffingPeriods(item, sources, window);
    const alertCount = getAppointmentAlerts({
      appointment: item,
      months,
      periods,
      sourceBalances,
      sources,
      window,
    }).length;
    const issue = periods.find(
      (p) => !isBalanced(totalShare(eligibleShares(p, sources)))
    );
    const funding = months.filter((m) => m.appointmentId === item.id);
    const shortfalls = getAppointmentFundingShortfalls(funding, sourceBalances);
    const unknown = funding.some((month) =>
      month.shares.some(
        (share) =>
          share.percent > 0 &&
          share.fundingSourceId !== null &&
          sourceBalances.get(share.fundingSourceId)?.basis === 'unknown'
      )
    );
    const warning =
      !!issue ||
      !!shortfalls.length ||
      unknown ||
      item.monthlySalary === null ||
      item.hasUnmatchedFunding;
    const label =
      item.monthlySalary === null
        ? 'Salary needed'
        : item.hasUnmatchedFunding
          ? 'Unmatched funding'
          : issue
            ? coverageText(totalShare(eligibleShares(issue, sources)))
            : shortfalls.length
              ? 'Budget shortfall'
              : unknown
                ? 'Check budget'
                : periods.length
                  ? null
                  : 'Outside forecast';
    return {
      alertCount,
      item,
      label,
      name: appointmentName(plan, item),
      periods,
      warning,
    };
  });
  const selected = people.find((p) => p.item.id === selectedId) ?? people[0];
  const chartMonths = fundingMonths(forecastWindow);
  if (selectedId === 'all' && people.length) {
    return (
      <div className="flex min-w-0 flex-col overflow-clip rounded-xl border border-main-border bg-base-100 @3xl:flex-row">
        <AppointmentsSidebar
          onAdd={onAdd}
          onSelect={select}
          people={people}
          selectedId="all"
        />
        <AllAppointmentsFunding
          chartMonths={chartMonths}
          endDate={window.endDate}
          onEditDistribution={openEditor}
          people={people}
          sourceBalances={sourceBalances}
          sources={sources}
        />
      </div>
    );
  }
  if (!selected) {
    return (
      <div className="flex min-w-0 flex-col overflow-clip rounded-xl border border-main-border bg-base-100 @3xl:flex-row">
        <AppointmentsSidebar
          onAdd={onAdd}
          onSelect={select}
          people={people}
          selectedId={selectedId}
        />
        <p className="min-w-0 flex-1 p-4 text-sm sm:p-5">
          Add an appointment to start planning its funding.
        </p>
      </div>
    );
  }
  const { item, periods } = selected;
  const name = appointmentName(plan, item);
  const edit = edits[item.id];
  const editingDistribution = !!edit?.visible;
  const distribution = edit
    ? readDistribution(edit.rows, draftPlan, item.id)
    : null;
  return (
    <div className="flex min-w-0 flex-col overflow-clip rounded-xl border border-main-border bg-base-100 @3xl:flex-row">
      <AppointmentsSidebar
        onAdd={onAdd}
        onSelect={select}
        people={people}
        selectedId={item.id}
      />
      <section
        aria-label={name + ' funding details'}
        className="min-w-0 flex-1 space-y-5 p-4 sm:p-5"
      >
        <div>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-lg font-semibold wrap-anywhere">{name}</h3>
              {item.title && (
                <p className="mt-1 text-sm text-base-content/70">
                  {item.title}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                aria-haspopup="dialog"
                aria-label={'Edit appointment for ' + name}
                className="btn btn-sm"
                id={'edit-appointment-' + item.id}
                onClick={() => onEdit(item.id)}
                type="button"
              >
                <PencilSquareIcon aria-hidden="true" className="size-4" />
                Edit appointment
              </button>
              <button
                aria-controls={
                  editingDistribution
                    ? 'distribution-editor-' + item.id
                    : undefined
                }
                aria-expanded={editingDistribution}
                aria-label={
                  (editingDistribution ? 'View' : 'Edit') +
                  ' distribution for ' +
                  name
                }
                className="btn btn-sm"
                id={'edit-funding-' + item.id}
                onClick={() => {
                  if (editingDistribution) {
                    setEdits((current) => ({
                      ...current,
                      [item.id]: { ...current[item.id], visible: false },
                    }));
                    return;
                  }
                  openEditor(item.id);
                }}
                type="button"
              >
                {editingDistribution ? (
                  <EyeIcon aria-hidden="true" className="size-4" />
                ) : (
                  <PencilSquareIcon aria-hidden="true" className="size-4" />
                )}
                {editingDistribution
                  ? 'View distribution'
                  : 'Edit distribution'}
              </button>
            </div>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            {[
              [
                'Annual salary',
                item.monthlySalary === null
                  ? 'Needs input'
                  : money(item.monthlySalary * 12),
              ],
              ['CBR', pct(item.cbrRate)],
              ['FTE', item.fte],
              ['Appointment end', formatDate(item.endDate, 'Not set')],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-base-content/70">{label}</dt>
                <dd className="font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <AppointmentAlerts
          appointment={item}
          months={months}
          name={name}
          onViewSource={onViewSource}
          periods={periods}
          sourceBalances={sourceBalances}
          sources={sources}
          window={window}
        />
        <AppointmentFundingCharts
          appointment={item}
          chartMonths={chartMonths}
          distributionEditor={
            editingDistribution && edit && distribution ? (
              <AppointmentDistributionEditor
                appointment={item}
                error={distribution.error ?? applyError}
                name={name}
                onCancel={() => closeEditor(item.id)}
                onChange={(rows) => {
                  const next = readDistribution(rows, draftPlan, item.id);
                  setApplyError(null);
                  setEdits((current) => ({
                    ...current,
                    [item.id]: {
                      ...current[item.id],
                      allocations: next.error
                        ? current[item.id].allocations
                        : next.allocations,
                      rows,
                    },
                  }));
                }}
                onSave={() => {
                  if (distribution.error) {
                    return;
                  }
                  const result = onApply((session) =>
                    replaceAppointmentAllocations(
                      session,
                      item.id,
                      distribution.allocations
                    )
                  );
                  if (result.ok) {
                    closeEditor(item.id);
                  } else {
                    setApplyError(result.error);
                  }
                }}
                rows={edit.rows}
                sources={sources}
                window={window}
              />
            ) : undefined
          }
          endDate={window.endDate}
          name={name}
          onViewSource={onViewSource}
          periods={periods}
          sourceBalances={sourceBalances}
          sources={sources}
        />
      </section>
    </div>
  );
}
