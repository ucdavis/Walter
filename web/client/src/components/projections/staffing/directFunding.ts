import { useState } from 'react';
import {
  type ProjectionAppointment,
  type ProjectionDraft,
} from '@/queries/projections.ts';
import type {
  AllocationShare,
  FundingPeriod,
} from '@/lib/projectionAllocations.ts';
import type { AppointmentOperation } from '@/lib/projectionAppointments.ts';
import type { ChangeProps } from '@/components/projections/staffing/ChangeDialog.tsx';
import {
  changeFunding,
  covers,
  dayLabel,
  eligibleShares,
  isBalanced,
  shareOf,
  sourceName,
  totalShare,
  type Dates,
  type SourceId,
  type Sources,
} from '@/components/projections/staffing/staffing.ts';

export type DirectProps = Pick<ChangeProps, 'plan' | 'onApply'> & {
  onEdit: (id: number) => void;
  onViewSource?: (id: number) => void;
  window: Dates;
};
export type Brush = 'gaps' | 'clear' | number;

export const clip = (a: Dates, b: Dates) => ({
  endDate: a.endDate < b.endDate ? a.endDate : b.endDate,
  startDate: a.startDate > b.startDate ? a.startDate : b.startDate,
});

export function addTo(shares: AllocationShare[], id: SourceId, amount: number) {
  const row = shares.find(
    (s) => s.fundingSourceId === id && s.percent + amount <= 1
  );
  return row
    ? shares.map((s) => (s === row ? { ...s, percent: s.percent + amount } : s))
    : [...shares, { fundingSourceId: id, percent: amount }];
}

/** Work on each constant interval independently. Filling a gap must never overwrite an existing split. */
export function paintPeriods(
  periods: FundingPeriod[],
  dates: Dates,
  sources: Sources,
  id: SourceId,
  brush: Brush
) {
  const changes: FundingPeriod[] = [];
  const source = sources.find((s) => s.id === id);
  for (const period of periods) {
    const segment = clip(dates, period);
    if (segment.startDate > segment.endDate) {
      continue;
    }
    const active = eligibleShares(period, sources);
    const total = totalShare(active);
    if (brush === 'gaps' && (total >= 1 || isBalanced(total))) {
      continue;
    }
    if (brush !== 'clear' && source && !covers(source, segment)) {
      return {
        changes: [],
        error:
          sourceName(sources, id) +
          (source.startDate && source.startDate > segment.startDate
            ? ' starts ' + dayLabel(source.startDate)
            : ' ends ' + dayLabel(source.endDate!)) +
          '. Shorten the date range or choose another source.',
      };
    }
    let shares: AllocationShare[];
    if (brush === 'clear') {
      if (!period.shares.length) {
        continue;
      }
      shares = [];
    } else if (brush === 'gaps') {
      shares = addTo(active, id, 1 - total);
    } else {
      const others = active.filter((s) => s.fundingSourceId !== id);
      const otherTotal = totalShare(others);
      if (
        shareOf(active, id) === brush &&
        (isBalanced(total) || !others.length) &&
        active.length === period.shares.length
      ) {
        continue;
      }
      shares = [{ fundingSourceId: id, percent: brush }];
      if (brush < 1 && otherTotal > 0) {
        shares.push(
          ...others.map((s) => ({
            ...s,
            percent: (s.percent / otherTotal) * (1 - brush),
          }))
        );
      }
    }
    changes.push({ ...segment, shares });
  }
  return {
    changes,
    error: changes.length
      ? null
      : brush === 'gaps'
        ? 'There are no gaps here. Choose a percentage to change the split.'
        : 'These dates already have that split.',
  };
}

export function appointmentName(
  plan: ProjectionDraft,
  appointment: ProjectionAppointment
) {
  return plan.content.appointments.some(
    (a) => a.id !== appointment.id && a.name === appointment.name
  )
    ? appointment.name +
        ' · ' +
        (appointment.positionNumber ||
          appointment.title ||
          'Appointment ' + appointment.id)
    : appointment.name;
}

type Snapshot = Pick<
  ProjectionAppointment,
  'allocations' | 'hasUnmatchedFunding'
>;
const capture = ({ allocations, hasUnmatchedFunding }: Snapshot) => ({
  allocations,
  hasUnmatchedFunding,
});

export type FundingEdit = {
  appointment: ProjectionAppointment;
  changes: FundingPeriod[];
};

// Commit a team change as a unit so an invalid share can’t leave earlier people edited.
export function changeTeam(edits: FundingEdit[]): AppointmentOperation {
  return (session) => {
    let next = session;
    for (const { appointment, changes } of edits) {
      const result = changeFunding(appointment.id, changes)(next);
      if (!result.ok) {
        return result;
      }
      next = result.session;
    }
    return { ok: true, session: next };
  };
}

type HistoryEntry = { after: Snapshot; before: Snapshot; id: number };

export function useFundingHistory({ onApply }: DirectProps) {
  const [history, setHistory] = useState<HistoryEntry[][]>([]);
  const [cursor, setCursor] = useState(0);
  const [notice, setNotice] = useState('');

  function applyAll(edits: FundingEdit[], message: string) {
    if (!edits.length || edits.some((e) => !e.changes.length)) {
      return false;
    }
    const result = onApply(changeTeam(edits));
    if (!result.ok) {
      return false;
    }
    const entries = edits.map(({ appointment }) => ({
      after: capture(
        result.session.draft.content.appointments.find(
          (a) => a.id === appointment.id
        )!
      ),
      before: capture(appointment),
      id: appointment.id,
    }));
    const next = [...history.slice(0, cursor), entries];
    setHistory(next);
    setCursor(next.length);
    setNotice(message);
    return true;
  }
  function apply(
    appointment: ProjectionAppointment,
    changes: FundingPeriod[],
    message: string
  ) {
    return applyAll([{ appointment, changes }], message);
  }
  function step(redo: boolean) {
    const entries = history[redo ? cursor : cursor - 1];
    if (!entries) {
      return;
    }
    // A save can refresh the plan and its audit tokens. Restore only the affected funding,
    // and only while every split still matches the version the user is undoing.
    const result = onApply((session) => {
      const appointments = [...session.draft.content.appointments];
      for (const entry of entries) {
        const index = appointments.findIndex((a) => a.id === entry.id);
        const current = appointments[index];
        if (
          !current ||
          JSON.stringify(capture(current)) !==
            JSON.stringify(redo ? entry.before : entry.after)
        ) {
          return {
            error:
              'This split has changed. Reopen Staffing to see its latest dates.',
            ok: false,
          };
        }
        appointments[index] = {
          ...current,
          ...(redo ? entry.after : entry.before),
        };
      }
      return {
        ok: true,
        session: {
          ...session,
          draft: {
            ...session.draft,
            content: { ...session.draft.content, appointments },
          },
          revision: session.revision + 1,
        },
      };
    });
    if (result.ok) {
      setCursor(cursor + (redo ? 1 : -1));
      const who =
        entries.length === 1
          ? result.session.draft.content.appointments.find(
              (a) => a.id === entries[0].id
            )?.name
          : entries.length + ' appointments';
      setNotice((redo ? 'Redid' : 'Undid') + ' the change for ' + who + '.');
    }
  }
  return {
    apply,
    applyAll,
    notice,
    redo: cursor < history.length ? () => step(true) : undefined,
    undo: cursor > 0 ? () => step(false) : undefined,
  };
}
