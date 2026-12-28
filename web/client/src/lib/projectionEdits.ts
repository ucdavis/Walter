import { getProjectionForecastWindow } from '@/lib/piProjection.ts';
import {
  replaceAppointmentFunding,
  type AllocationShare,
} from '@/lib/projectionAllocations.ts';
import {
  addProjectionAppointment,
  editProjectionAppointment,
  removeProjectionAppointment,
  type AppointmentOperationResult,
} from '@/lib/projectionAppointments.ts';
import {
  updateSourceBudget,
  type SourceBudgetChange,
} from '@/lib/projectionBudgets.ts';
import {
  addProjectionExpense,
  editProjectionExpense,
  manualExpenseCategories,
  removeProjectionExpense,
  validateExpenseInputs,
  type ExpenseInputs,
  type ExpenseOperationResult,
} from '@/lib/projectionExpenses.ts';
import type { ProjectionSession } from '@/lib/projectionWorkspace.ts';
import type {
  ProjectionDraft,
  ProjectionLookups,
} from '@/queries/projections.ts';

export interface MoveBudgetEdit {
  amount: number;
  from: string;
  fundingSourceId: number;
  to: string;
  type: 'moveBudget';
}
export interface AdjustBudgetEdit {
  amount: number;
  expenditureCategory: string;
  fundingSourceId: number;
  type: 'adjustBudget';
}
/** Full-time pay as the user said it; Walter does the conversion. */
export interface EditSalary {
  amount: number;
  period: 'Annual' | 'Monthly';
}
/** A null rate, month or FTE takes the lookup default for new appointments. */
export interface AddAppointmentEdit {
  cbrRate: number | null;
  colaMonth: number | null;
  colaRate: number | null;
  endDate: string | null;
  feeRemissionMonthly: number | null;
  fte: number | null;
  /** Applied from startDate to endDate. */
  funding: AllocationShare[];
  name: string;
  salary: EditSalary;
  startDate: string;
  title: string | null;
  type: 'addAppointment';
}
/** Null keeps the current value. */
export interface ChangeAppointmentEdit {
  appointmentId: number;
  cbrRate: number | null;
  /** True makes the appointment open ended. */
  clearEndDate: boolean;
  colaMonth: number | null;
  colaRate: number | null;
  endDate: string | null;
  feeRemissionMonthly: number | null;
  fte: number | null;
  salary: EditSalary | null;
  startDate: string | null;
  type: 'changeAppointment';
}
export interface RemoveAppointmentEdit {
  appointmentId: number;
  type: 'removeAppointment';
}
export interface ReplaceFundingEdit {
  appointmentId: number;
  endDate: string | null;
  shares: AllocationShare[];
  startDate: string | null;
  type: 'replaceFunding';
}
export interface AddExpenseEdit {
  amount: number;
  description: string;
  endMonth: string | null;
  expenditureCategory: string;
  fundingSourceId: number;
  kind: 'Monthly' | 'OneTime';
  /** YYYY-MM-01 */
  startMonth: string;
  type: 'addExpense';
}
/** Null keeps the current value. */
export interface ChangeExpenseEdit {
  amount: number | null;
  clearEndMonth: boolean;
  description: string | null;
  endMonth: string | null;
  expenditureCategory: string | null;
  expenseId: number;
  fundingSourceId: number;
  kind: 'Monthly' | 'OneTime' | null;
  startMonth: string | null;
  type: 'changeExpense';
}
export interface RemoveExpenseEdit {
  expenseId: number;
  fundingSourceId: number;
  type: 'removeExpense';
}
export type ProjectionEdit =
  | AddAppointmentEdit
  | AddExpenseEdit
  | AdjustBudgetEdit
  | ChangeAppointmentEdit
  | ChangeExpenseEdit
  | MoveBudgetEdit
  | RemoveAppointmentEdit
  | RemoveExpenseEdit
  | ReplaceFundingEdit;

/** IDs created by the edit at the same index; empty for edits that create nothing. */
export interface ProjectionEditOutcome {
  appointmentId?: number;
  expenseId?: number;
}
export interface ProjectionEditError {
  index: number;
  message: string;
}
export type ProjectionEditResult<T extends ProjectionDraft> =
  | {
      /** The draft after the edit at the same index. */
      drafts: T[];
      ok: true;
      outcomes: ProjectionEditOutcome[];
      session: ProjectionSession<T>;
    }
  | { errors: ProjectionEditError[]; ok: false };

type EditStep<T extends ProjectionDraft> =
  | { error: string; ok: false }
  | { ok: true; outcome: ProjectionEditOutcome; session: ProjectionSession<T> };

const missingSource = {
  error: 'This funding source is no longer in the plan.',
  ok: false,
} as const;

function toStep<T extends ProjectionDraft>(
  result: AppointmentOperationResult<T> | ExpenseOperationResult<T>,
  outcome: ProjectionEditOutcome = {}
): EditStep<T> {
  return result.ok ? { ok: true, outcome, session: result.session } : result;
}

function changeBudget<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  fundingSourceId: number,
  change: SourceBudgetChange,
  lookups: ProjectionLookups
): EditStep<T> {
  const source = session.draft.content.fundingSources.find(
    ({ id }) => id === fundingSourceId
  );
  if (!source) {
    return missingSource;
  }
  const result = updateSourceBudget(
    source,
    change,
    lookups.expenditureCategories
  );
  if (!result.ok) {
    return result;
  }
  return {
    ok: true,
    outcome: {},
    session: {
      ...session,
      draft: {
        ...session.draft,
        content: {
          ...session.draft.content,
          fundingSources: session.draft.content.fundingSources.map(
            (candidate) =>
              candidate.id === fundingSourceId ? result.source : candidate
          ),
        },
      },
      revision: session.revision + 1,
    },
  };
}

const toMonthlySalary = ({ amount, period }: EditSalary) =>
  period === 'Annual' ? amount / 12 : amount;

function addAppointment<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edit: AddAppointmentEdit,
  lookups: ProjectionLookups
): EditStep<T> {
  const defaults = lookups.appointmentDefaults;
  const added = addProjectionAppointment(session, {
    cbrRate: edit.cbrRate ?? defaults.cbrRate,
    colaMonth: edit.colaMonth ?? defaults.colaMonth,
    colaRate: edit.colaRate ?? defaults.colaRate,
    endDate: edit.endDate,
    feeRemissionMonthly: edit.feeRemissionMonthly,
    fte: edit.fte ?? defaults.fte,
    jobCode: null,
    monthlySalary: toMonthlySalary(edit.salary),
    name: edit.name,
    rateSet: '',
    startDate: edit.startDate,
    title: edit.title,
  });
  if (!added.ok) {
    return added;
  }
  const appointmentId = added.appointmentId!;
  const funded = edit.funding.length
    ? replaceAppointmentFunding(
        added.session,
        appointmentId,
        { endDate: edit.endDate, startDate: edit.startDate },
        edit.funding
      )
    : added;
  return toStep(funded, { appointmentId });
}

function changeAppointment<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edit: ChangeAppointmentEdit
): EditStep<T> {
  const appointment = session.draft.content.appointments.find(
    ({ id }) => id === edit.appointmentId
  );
  if (!appointment) {
    return { error: 'This appointment is no longer in the plan.', ok: false };
  }
  return toStep(
    editProjectionAppointment(session, edit.appointmentId, {
      cbrRate: edit.cbrRate ?? appointment.cbrRate,
      colaMonth: edit.colaMonth ?? appointment.colaMonth,
      colaRate: edit.colaRate ?? appointment.colaRate,
      endDate: edit.clearEndDate ? null : (edit.endDate ?? appointment.endDate),
      feeRemissionMonthly:
        edit.feeRemissionMonthly ?? appointment.feeRemissionMonthly,
      fte: edit.fte ?? appointment.fte,
      jobCode: appointment.jobCode,
      monthlySalary: edit.salary
        ? toMonthlySalary(edit.salary)
        : appointment.monthlySalary,
      name: appointment.name,
      rateSet: appointment.rateSet,
      startDate: edit.startDate ?? appointment.startDate,
      title: appointment.title,
    })
  );
}

/** The checks the expense editor makes itself before it applies an expense. */
function expenseError(
  draft: ProjectionDraft,
  inputs: ExpenseInputs,
  lookups: ProjectionLookups
) {
  return (
    validateExpenseInputs(
      inputs,
      getProjectionForecastWindow(draft).endMonth
    ) ??
    (manualExpenseCategories(
      lookups.expenditureCategories,
      draft.content.fundingSources
    ).includes(inputs.expenditureCategory.trim())
      ? null
      : 'Choose a known financial category.')
  );
}

function addExpense<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edit: AddExpenseEdit,
  lookups: ProjectionLookups
): EditStep<T> {
  const inputs: ExpenseInputs = {
    amount: edit.amount,
    description: edit.description,
    endMonth: edit.endMonth,
    expenditureCategory: edit.expenditureCategory,
    kind: edit.kind,
    startMonth: edit.startMonth,
  };
  const error = expenseError(session.draft, inputs, lookups);
  if (error) {
    return { error, ok: false };
  }
  const added = addProjectionExpense(session, edit.fundingSourceId, inputs);
  return toStep(added, added.ok ? { expenseId: added.expenseId } : {});
}

function changeExpense<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edit: ChangeExpenseEdit,
  lookups: ProjectionLookups
): EditStep<T> {
  const source = session.draft.content.fundingSources.find(
    ({ id }) => id === edit.fundingSourceId
  );
  if (!source) {
    return missingSource;
  }
  const expense = source.expenses.find(({ id }) => id === edit.expenseId);
  if (!expense) {
    return {
      error: 'This expense is no longer in the funding source.',
      ok: false,
    };
  }
  const inputs: ExpenseInputs = {
    amount: edit.amount ?? expense.amount,
    description: edit.description ?? expense.description,
    endMonth: edit.clearEndMonth ? null : (edit.endMonth ?? expense.endMonth),
    expenditureCategory:
      edit.expenditureCategory ?? expense.expenditureCategory,
    kind: edit.kind ?? expense.kind,
    startMonth: edit.startMonth ?? expense.startMonth,
  };
  const error = expenseError(session.draft, inputs, lookups);
  if (error) {
    return { error, ok: false };
  }
  return toStep(
    editProjectionExpense(session, edit.fundingSourceId, edit.expenseId, inputs)
  );
}

function applyEdit<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edit: ProjectionEdit,
  lookups: ProjectionLookups
): EditStep<T> {
  switch (edit.type) {
    case 'moveBudget':
      return changeBudget(
        session,
        edit.fundingSourceId,
        { amount: edit.amount, from: edit.from, kind: 'move', to: edit.to },
        lookups
      );
    case 'adjustBudget':
      return changeBudget(
        session,
        edit.fundingSourceId,
        {
          amount: edit.amount,
          expenditureCategory: edit.expenditureCategory,
          kind: 'adjust',
        },
        lookups
      );
    case 'addAppointment':
      return addAppointment(session, edit, lookups);
    case 'changeAppointment':
      return changeAppointment(session, edit);
    case 'removeAppointment':
      return toStep(removeProjectionAppointment(session, edit.appointmentId));
    case 'replaceFunding':
      return toStep(
        replaceAppointmentFunding(
          session,
          edit.appointmentId,
          { endDate: edit.endDate, startDate: edit.startDate },
          edit.shares
        )
      );
    case 'addExpense':
      return addExpense(session, edit, lookups);
    case 'changeExpense':
      return changeExpense(session, edit, lookups);
    case 'removeExpense':
      return toStep(
        removeProjectionExpense(session, edit.fundingSourceId, edit.expenseId)
      );
  }
}

/** All or nothing: if any edit is rejected, every rejection is reported and no session is returned. */
export function applyProjectionEdits<T extends ProjectionDraft>(
  session: ProjectionSession<T>,
  edits: ProjectionEdit[],
  lookups: ProjectionLookups
): ProjectionEditResult<T> {
  const drafts: T[] = [];
  const errors: ProjectionEditError[] = [];
  const outcomes: ProjectionEditOutcome[] = [];
  let current = session;
  edits.forEach((edit, index) => {
    const step = applyEdit(current, edit, lookups);
    if (step.ok) {
      current = step.session;
      drafts.push(current.draft);
      outcomes.push(step.outcome);
    } else {
      errors.push({ index, message: step.error });
    }
  });
  return errors.length
    ? { errors, ok: false }
    : { drafts, ok: true, outcomes, session: current };
}
