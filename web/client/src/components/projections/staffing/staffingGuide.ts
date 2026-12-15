import type { LiveProps } from '@/components/projections/staffing/TimelinePaint.tsx';
import type { FundingPeriod } from '@/lib/projectionAllocations.ts';
import {
  assessment,
  describeSplit,
  pieces,
  previewTeam,
  team,
  transfer,
} from '@/components/projections/staffing/teamFunding.ts';
import {
  addTo,
  clip,
  type FundingEdit,
} from '@/components/projections/staffing/directFunding.ts';
import {
  covers,
  dayLabel,
  eligibleShares,
  pct,
  periodLabel,
  sourceName,
  totalShare,
  type SourceId,
} from '@/components/projections/staffing/staffing.ts';
import {
  staffingTopics,
  peopleLabel,
  type Slot,
  type Topic,
} from '@/components/projections/staffing/staffingTopics.ts';
import { fundingMonthLabel } from '@/components/projections/fundingTimelineDates.ts';
import { formatProjectionCurrency as money } from '@/components/projections/projectionFormatting.ts';

export type Suggestion = { label: string; run: () => Answer };
export type Answer = {
  caution?: string;
  choices: Suggestion[];
  next?: (fund: SourceId) => Answer;
  preview?: { after: LiveProps; edits: FundingEdit[] };
  slots: Slot[];
  text: string;
};

const choice = (label: string, run: () => Answer): Suggestion => ({
  label,
  run,
});
const day = 86_400_000;
const plusDays = (date: string, n: number) =>
  new Date(Date.parse(date) + n * day).toISOString().slice(0, 10);

const answer = (
  text: string,
  slots: Slot[] = [],
  choices: Suggestion[] = []
): Answer => ({ choices, slots, text });

// Every action describes a possible answer. Only the workspace's explicit Apply can change the draft.
export function staffingGuide(props: LiveProps) {
  const { plan, window } = props;
  const sources = plan.content.fundingSources;
  const members = team(plan, window);
  const { all, gaps, topics } = staffingTopics(members, props);
  const name = (id: SourceId) => sourceName(sources, id);
  const active = (s: Slot) => eligibleShares(s.period, sources);
  const open = (s: Slot) =>
    pieces(s.period, sources).find((p) => p.fund === 'open')?.amount ?? 0;
  const funds = [...sources.map((s) => s.id), null];
  const fits = (s: Slot, id: SourceId) =>
    id === null || sources.some((f) => f.id === id && covers(f, s.period));
  const available = (slots: Slot[]) =>
    funds.filter((id) => slots.every((s) => fits(s, id)));
  function pick(
    text: string,
    slots: Slot[],
    ids: SourceId[],
    next: (id: SourceId) => Answer
  ): Answer {
    return ids.length
      ? {
          ...answer(
            text,
            slots,
            ids.map((id) => choice(name(id), () => next(id)))
          ),
          next: (id) =>
            ids.includes(id)
              ? next(id)
              : answer(
                  'That source is unavailable for these dates. Choose a listed source.',
                  slots,
                  ids.map((i) => choice(name(i), () => next(i)))
                ),
        }
      : answer(
          'No other source covers all these dates. Select a shorter period or check Funding.',
          slots,
          individual(slots)
        );
  }
  function individual(slots: Slot[]) {
    return slots.map((s) =>
      choice(
        s.member.name +
          (slots.some((t) => t !== s && t.member === s.member)
            ? ' · ' + periodLabel(s.period)
            : ''),
        () => person(s)
      )
    );
  }
  function proposal(
    text: string,
    slots: Slot[],
    changes: FundingPeriod[],
    choices: Suggestion[] = []
  ): Answer {
    const edits: FundingEdit[] = [];
    const used: Slot[] = [];
    for (const [i, s] of slots.entries()) {
      const change = changes[i];
      if (
        !change ||
        change.shares.some(
          (p) => !fits({ ...s, period: change }, p.fundingSourceId)
        )
      ) {
        return answer(
          'A source does not cover these dates. Pick another payer or a shorter period.',
          slots,
          individual(slots)
        );
      }
      if (
        s.period.shares.length === active(s).length &&
        JSON.stringify(s.period.shares) === JSON.stringify(change.shares)
      ) {
        continue;
      }
      let edit = edits.find((e) => e.appointment.id === s.member.item.id);
      if (!edit) {
        edit = { appointment: s.member.item, changes: [] };
        edits.push(edit);
      }
      used.push({
        member: s.member,
        period: {
          ...s.period,
          endDate: change.endDate,
          startDate: change.startDate,
        },
      });
      edit.changes.push(change);
    }
    const trial = previewTeam(plan, edits);
    if (!trial?.draft) {
      return answer(
        trial?.error ?? 'That split is already in the draft.',
        slots,
        individual(slots)
      );
    }
    const after = {
      ...props,
      months: trial.months,
      plan: trial.draft,
      sourceBalances: trial.balances,
    };
    const concerns = sources.flatMap(({ id }) => {
      const balance = trial.balances.get(id);
      const before = props.sourceBalances.get(id);
      const end = balance && [...balance.months.values()].at(-1)?.remaining;
      const previous = before && [...before.months.values()].at(-1)?.remaining;
      if (
        !balance ||
        end === undefined ||
        previous === undefined ||
        end >= previous
      ) {
        return [];
      }
      const warning = assessment(balance);
      if (!warning) {
        return [];
      }
      const category =
        balance.basis === 'categories' &&
        [...balance.months].find(([, m]) => m.personnelDeficits.length);
      if (category) {
        const [month, budget] = category;
        const group = budget.personnelDeficits
          .map((d) => d.category)
          .join(' and ');
        if (budget.personnelDeficits.some((d) => d.missingBudget)) {
          return [
            name(id) +
              ' has no recorded budget for ' +
              budget.personnelDeficits
                .filter((d) => d.missingBudget)
                .map((d) => d.category)
                .join(' and ') +
              '. Check Funding before relying on the balance.',
          ];
        }
        return [
          name(id) +
            (end > 0
              ? ' would have ' + money(end) + ' left overall, but its '
              : '’s ') +
            group +
            ' budget would run short in ' +
            fundingMonthLabel(month) +
            '.',
        ];
      }
      if (balance.basis === 'unknown') {
        return ['Walter can’t verify the budget rules for ' + name(id) + '.'];
      }
      const first = [...balance.months].find(([, m]) => m.remaining < 0);
      return [
        first
          ? name(id) +
            ' would go below zero in ' +
            fundingMonthLabel(first[0]) +
            '.'
          : name(id) + ' · ' + warning,
      ];
    });
    const missing = edits.some((e) => e.appointment.monthlySalary === null);
    return {
      ...answer(
        text +
          (missing
            ? ' Salary is missing, so the cost estimate is incomplete.'
            : ''),
        used,
        choices
      ),
      caution: concerns.join(' '),
      preview: { after, edits },
    };
  }
  function fill(s: Slot, id: SourceId, range = s.period): FundingPeriod {
    return { ...range, shares: addTo(active(s), id, open(s)) };
  }
  function cover(scope: Slot[], id?: SourceId): Answer {
    const slots = scope.filter(open);
    if (!slots.length) {
      return answer(
        'There is no open time here. Outside funding already counts toward the appointment.',
        scope,
        individual(scope)
      );
    }
    if (id === undefined) {
      return pick(
        'Who will pay for the open time? Existing shares stay in place.',
        slots,
        available(slots),
        (f) => cover(slots, f)
      );
    }
    return proposal(
      id === null
        ? 'Another budget pays this time. It counts toward 100% and adds no cost to this plan.'
        : 'Use ' +
            name(id) +
            ' for the open time only. Keep the other shares in place.',
      slots,
      slots.map((s) => fill(s, id)),
      [
        ...(slots.length === 1 && id !== null
          ? [choice('How long can it cover?', () => duration(slots[0], id))]
          : []),
        choice('Try another payer', () => cover(slots)),
      ]
    );
  }

  function duration(slot: Slot, id?: SourceId): Answer {
    const { member, period } = slot;
    if (!open(slot)) {
      return answer(
        'Choose a period with open time to check how far a budget will go.',
        [slot],
        individual(gaps)
      );
    }
    if (id === undefined || id === null) {
      return pick(
        'Which budget should I check?',
        [slot],
        sources
          .filter(
            (s) =>
              (!s.startDate || s.startDate <= period.startDate) &&
              (!s.endDate || s.endDate >= period.startDate)
          )
          .map((s) => s.id),
        (f) => duration(slot, f)
      );
    }
    const fund = sources.find((f) => f.id === id)!;
    const range = clip(period, {
      endDate: fund.endDate ?? period.endDate,
      startDate: fund.startDate ?? period.startDate,
    });
    const other = [choice('Check another budget', () => duration(slot))];
    if (
      range.startDate !== period.startDate ||
      range.endDate < range.startDate
    ) {
      return answer(
        name(id) +
          ' is unavailable when this gap starts on ' +
          dayLabel(period.startDate) +
          '.',
        [slot],
        other
      );
    }
    if (member.item.monthlySalary === null) {
      return answer(
        'I need the salary for ' +
          member.name +
          ' to estimate this. Choose Edit manually to enter it.',
        [slot]
      );
    }
    const baseline = props.sourceBalances.get(id);
    if (!baseline || assessment(baseline)) {
      return answer(
        name(id) +
          ' already needs review. ' +
          ((baseline && assessment(baseline)) || 'No forecast available') +
          '. I can’t estimate a new end date from that budget.',
        [slot],
        other
      );
    }
    const until = (days: number) =>
      fill(slot, id, {
        ...period,
        endDate: plusDays(range.startDate, days - 1),
      });
    function balance(days: number) {
      const result = previewTeam(plan, [
        { appointment: member.item, changes: [until(days)] },
      ]);
      return result?.balances?.get(fund.id);
    }
    // Adding days of the same open share only adds cost. Recheck every forecast month
    // with Walter's calculator, including category limits and other appointments.
    const days =
      1 + (Date.parse(range.endDate) - Date.parse(range.startDate)) / day;
    let lo = 0;
    let hi = days;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const b = balance(mid);
      if (b && !assessment(b)) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    if (!lo) {
      const b = balance(1);
      return answer(
        'Even one day of this share would trigger a warning on ' +
          name(id) +
          '. ' +
          ((b && assessment(b)) || 'No estimate available') +
          '.',
        [slot],
        other
      );
    }
    const first = until(lo);
    const end = [...balance(lo)!.months.values()].at(-1)!;
    const text =
      name(id) +
      ' can cover ' +
      pct(open(slot)) +
      ' of ' +
      member.name +
      '’s appointment through ' +
      dayLabel(first.endDate) +
      ', leaving ' +
      money(end.remaining) +
      ' at the end of the forecast.';
    if (first.endDate === period.endDate) {
      return proposal(
        text + ' That covers this whole gap.',
        [slot],
        [first],
        other
      );
    }
    const rest = {
      ...slot,
      period: { ...period, startDate: plusDays(first.endDate, 1) },
    };
    const next = (to: SourceId) =>
      proposal(
        'Keep ' +
          name(id) +
          ' through ' +
          dayLabel(first.endDate) +
          '. Use ' +
          name(to) +
          ' for the remaining ' +
          pct(open(slot)) +
          ' starting ' +
          dayLabel(rest.period.startDate) +
          '.',
        [slot, rest],
        [first, fill(rest, to)],
        [choice('Back to the first part', () => duration(slot, id))]
      );
    const options = available([rest]).filter((f) => f !== id);
    const result = proposal(
      text +
        ' ' +
        pct(open(slot)) +
        ' still needs a payer from ' +
        dayLabel(rest.period.startDate) +
        '.',
      [slot],
      [first],
      [
        ...options
          .slice(0, 2)
          .map((f) =>
            choice('Use ' + name(f) + ' for the rest', () => next(f))
          ),
        choice('See all options for the rest', () =>
          pick(
            'Who pays starting ' + dayLabel(rest.period.startDate) + '?',
            [rest],
            options,
            next
          )
        ),
      ]
    );
    return { ...result, next };
  }

  function split(
    slots: Slot[],
    first?: SourceId,
    second?: SourceId,
    portion = 0.5
  ): Answer {
    if (!slots.length) {
      return answer(
        'Select an appointment and a period to split.',
        [],
        individual(all)
      );
    }
    if (first === undefined) {
      return pick(
        'Who should pay the first ' + pct(portion) + ' of the appointment?',
        slots,
        available(slots),
        (f) => split(slots, f, undefined, portion)
      );
    }
    if (second === undefined || first === second) {
      return pick(
        name(first) +
          ' would cover ' +
          pct(portion) +
          '. Who should pay the other ' +
          pct(1 - portion) +
          '?',
        slots,
        available(slots).filter((id) => id !== first),
        (f) => split(slots, first, f, portion)
      );
    }
    return proposal(
      'Replace the full funding split for these dates. The appointment size stays the same.',
      slots,
      slots.map(({ period }) => ({
        ...period,
        shares: [
          { fundingSourceId: first, percent: portion },
          { fundingSourceId: second, percent: 1 - portion },
        ],
      })),
      [0.5, 0.6, 0.75]
        .filter((n) => n !== portion)
        .map((n) =>
          choice(pct(n) + ' to ' + name(first), () =>
            split(slots, first, second, n)
          )
        )
    );
  }
  function move(scope: Slot[], from?: SourceId, to?: SourceId): Answer {
    const ids = funds.filter((id) =>
      scope.some((s) => active(s).some((a) => a.fundingSourceId === id))
    );
    if (from === undefined) {
      return pick('Which share do you want to move?', scope, ids, (f) =>
        move(scope, f, to)
      );
    }
    const slots = scope.filter((s) =>
      active(s).some((p) => p.fundingSourceId === from)
    );
    if (!slots.length) {
      return answer(
        'No active share from ' + name(from) + ' in these dates.',
        scope,
        individual(scope)
      );
    }
    if (to === undefined || from === to) {
      return pick(
        'Where should the ' + name(from) + ' share go?',
        slots,
        available(slots).filter((f) => f !== from),
        (f) => move(slots, from, f)
      );
    }
    return proposal(
      'Move only the ' +
        name(from) +
        ' share to ' +
        name(to) +
        '. Other shares stay in place.',
      slots,
      slots.map((s) => {
        const shares = active(s).filter((p) => p.fundingSourceId !== from);
        return {
          ...s.period,
          shares: active(s)
            .filter((p) => p.fundingSourceId === from)
            .reduce((acc, p) => addTo(acc, to, p.percent), shares),
        };
      }),
      [choice('Choose another destination', () => move(slots, from))]
    );
  }
  function person(slot: Slot): Answer {
    const { member, period } = slot;
    const amount = open(slot);
    const total = totalShare(active(slot));
    const details =
      member.name +
      ' · ' +
      periodLabel(period) +
      '. ' +
      describeSplit(period, sources) +
      '. ';
    const extra = total - 1;
    const messages = topics
      .filter(
        (t) =>
          t.slots.some(
            (s) =>
              s.member.item.id === member.item.id &&
              s.period.startDate === period.startDate
          ) &&
          t.kind !== 'gap' &&
          t.kind !== 'overlap'
      )
      .map((t) => t.title + '.');
    const options: Suggestion[] = [];
    if (amount) {
      options.push(
        choice('Cover the gap', () => cover([slot])),
        choice('How long can a fund cover it?', () => duration(slot))
      );
    }
    if (extra > 1e-9) {
      const parts = pieces(period, sources);
      parts.forEach((p, i) => {
        if (p.fund === 'open') {
          return;
        }
        const reduce = Math.min(extra, p.amount);
        options.push(
          choice('Remove ' + pct(reduce) + ' from ' + name(p.fund), () =>
            proposal(
              'Reduce the overlap. ' +
                (reduce < extra
                  ? 'Some time will still be counted twice.'
                  : 'The shares now total 100%.'),
              [slot],
              [{ ...period, shares: transfer(parts, i, reduce, 'open') }]
            )
          )
        );
      });
    }
    if (active(slot).length) {
      options.push(choice('Move a share', () => move([slot])));
    }
    options.push(choice('Split 50/50', () => split([slot])));
    return answer(
      details +
        (extra > 1e-9
          ? 'This counts some time twice. '
          : amount
            ? 'The forecast leaves out the open share. '
            : active(slot).some((s) => s.fundingSourceId === null)
              ? 'Outside pay counts as covered and adds no cost here. '
              : '') +
        messages.join(' '),
      [slot],
      options
    );
  }
  function topic(t: Topic): Answer {
    const { slots } = t;
    const choices: Suggestion[] = [];
    if (t.kind === 'gap') {
      choices.push(
        choice(
          slots.length > 1 ? 'Cover these gaps together' : 'Choose a payer',
          () => cover(slots)
        )
      );
      if (slots.length === 1) {
        choices.push(
          choice('Check how long a fund lasts', () => duration(slots[0]))
        );
      }
    }
    if (t.kind === 'budget') {
      choices.push(
        choice('Try moving these shares', () => move(slots, t.sourceId))
      );
    }
    if (slots.length === 1) {
      choices.push(
        choice('Review ' + slots[0].member.name, () => person(slots[0]))
      );
    } else {
      choices.push(
        choice('Choose one appointment', () =>
          answer('Which appointment and dates? ', slots, individual(slots))
        )
      );
    }
    return answer(t.title + '. ' + t.description, slots, choices);
  }
  function needs(): Answer {
    return answer(
      gaps.length
        ? peopleLabel(gaps) +
            ' with open time. Costs for these shares are missing from the forecast.'
        : 'No open time in the forecast. Outside pay counts as covered.',
      gaps,
      [
        ...(gaps.length
          ? [choice('Cover all open time', () => cover(gaps))]
          : []),
        ...individual(gaps),
      ]
    );
  }
  function welcome(): Answer {
    const first = gaps[0];
    const example = first && sources.find((s) => fits(first, s.id));
    const actions = [choice('Who needs funding?', needs)];
    if (first && example) {
      actions.push(
        choice(
          'How long can ' +
            name(example.id) +
            ' cover ' +
            first.member.name +
            '?',
          () => duration(first, example.id)
        )
      );
    }
    if (all.length) {
      actions.push(
        choice('Split an appointment', () =>
          answer(
            'Whose appointment would you like to split?',
            [],
            members
              .filter((m) => m.periods.length)
              .map((m) =>
                choice(m.name, () => {
                  const slots = all.filter((s) => s.member === m);
                  return slots.length === 1
                    ? split(slots)
                    : answer(
                        'Which dates for ' + m.name + '?',
                        slots,
                        slots.map((s) =>
                          choice(periodLabel(s.period), () => split([s]))
                        )
                      );
                })
              )
          )
        )
      );
    }
    return answer(
      'Select a row or ask about a funding change. You can review the effect before applying it.',
      [],
      actions
    );
  }
  return {
    all,
    answer,
    cover,
    duration,
    gaps,
    individual,
    members,
    move,
    needs,
    person,
    sources,
    split,
    topic,
    topics,
    welcome,
    window,
  };
}
export type Guide = ReturnType<typeof staffingGuide>;
