import { getAppointmentFundingShortfalls } from '@/lib/projectionFundingBalances.ts';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import type { LiveProps } from '@/components/projections/staffing/TimelinePaint.tsx';
import {
  assessment,
  pieces,
  type Member,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  dayLabel,
  eligibleShares,
  isBalanced,
  sourceName,
  totalShare,
} from '@/components/projections/staffing/staffing.ts';

export interface Slot {
  member: Member;
  period: FundingPeriod;
}

export interface Topic {
  description: string;
  ended?: boolean;
  kind: 'gap' | 'overlap' | 'budget' | 'data';
  slots: Slot[];
  sourceId?: number;
  title: string;
}

export function staffingTopics(members: Member[], props: LiveProps) {
  const sources = props.plan.content.fundingSources;
  const topics = new Map<string, Topic>();
  const all: Slot[] = [];
  const gaps: Slot[] = [];
  function add(key: string, slot: Slot, topic: Omit<Topic, 'slots'>) {
    if (!topics.has(key)) {
      topics.set(key, { ...topic, slots: [] });
    }
    topics.get(key)!.slots.push(slot);
  }
  for (const member of members) {
    const { item, periods } = member;
    periods.forEach((period, index) => {
      const slot = { member, period };
      all.push(slot);
      const active = eligibleShares(period, sources);
      const total = totalShare(active);
      const previous = periods[index - 1];
      const expired = sources.find(
        (s) =>
          s.endDate &&
          s.endDate < period.startDate &&
          (period.shares.some(
            (p) => p.fundingSourceId === s.id && p.percent > 0
          ) ||
            (previous &&
              previous.endDate === s.endDate &&
              eligibleShares(previous, sources).some(
                (p) => p.fundingSourceId === s.id
              )))
      );
      if (!isBalanced(total) && total < 1) {
        gaps.push(slot);
        add('gap' + expired?.id, slot, {
          description: expired
            ? 'Part of each appointment needs a new source after this grant ends. The forecast leaves those costs out.'
            : 'These dates have no payer for part or all of the appointment. The forecast leaves that cost out. Time already paid outside the plan is covered.',
          ended: !!expired,
          kind: 'gap',
          title: expired
            ? sourceName(sources, expired.id) +
              ' ends ' +
              dayLabel(expired.endDate!)
            : 'Time without a payer',
        });
      }
      if (!isBalanced(total) && total > 1) {
        add('overlap', slot, {
          description:
            'These shares add up to more than 100%. Choose which share should be smaller.',
          kind: 'overlap',
          title: 'Time counted twice',
        });
      }
      if (active.length < period.shares.length) {
        add('inactive', slot, {
          description:
            'An assignment runs past a source’s dates or refers to a missing source. Only active shares count here. Review the affected dates before choosing another payer.',
          kind: 'data',
          title: 'Funding outside its dates',
        });
      }
      if (item.monthlySalary === null) {
        add('salary', slot, {
          description:
            'Salary costs are missing. Choose Edit manually and open the appointment to enter the salary before saving.',
          kind: 'data',
          title: 'Salary needed',
        });
      }
      if (item.hasUnmatchedFunding) {
        add('unmatched', slot, {
          description:
            'Walter could not match an imported task. Check whether its source is in Funding before assigning any open time.',
          kind: 'data',
          title: 'Imported funding needs a match',
        });
      }
    });
  }
  // An appointment that left a shared grant before its shortfall shouldn't inherit the warning.
  const deficits = new Map(
    members.map((m) => [
      m.item.id,
      getAppointmentFundingShortfalls(
        props.months.filter((month) => month.appointmentId === m.item.id),
        props.sourceBalances
      ),
    ])
  );
  for (const s of sources) {
    const balance = props.sourceBalances.get(s.id);
    const warning = balance && assessment(balance);
    if (!warning) {
      continue;
    }
    for (const slot of all) {
      if (!pieces(slot.period, sources).some((p) => p.fund === s.id)) {
        continue;
      }
      if (
        balance.basis !== 'unknown' &&
        !deficits
          .get(slot.member.item.id)
          ?.some(
            (d) =>
              d.fundingSourceId === s.id &&
              d.month >= slot.period.startDate.slice(0, 7) &&
              d.month <= slot.period.endDate.slice(0, 7)
          )
      ) {
        continue;
      }
      const description = warning.startsWith('Missing')
        ? 'A positive balance can include money set aside for other expenses. Confirm the salary and fringe budgets under Funding before moving people.'
        : balance.basis === 'unknown'
          ? 'Walter cannot tell whether this source uses separate salary and fringe budgets. Confirm its budget rules before relying on the total.'
          : 'This is a shared budget. Changing one person’s funding can affect others on the same source. Review who uses it below or compare another payer.';
      add('source' + s.id, slot, {
        description,
        kind: 'budget',
        sourceId: s.id,
        title: sourceName(sources, s.id) + ' · ' + warning,
      });
    }
  }
  return {
    all,
    gaps,
    topics: [...topics.entries()]
      .map(([key, t]) => ({ ...t, key }))
      .sort((a, b) => Number(b.kind === 'gap') - Number(a.kind === 'gap')),
  };
}

export const countPeople = (slots: Slot[]) =>
  new Set(slots.map((s) => s.member.item.id)).size;
export const peopleLabel = (slots: Slot[]) =>
  countPeople(slots) === 1
    ? '1 appointment'
    : countPeople(slots) + ' appointments';
