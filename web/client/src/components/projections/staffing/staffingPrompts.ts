import type {
  Answer,
  Guide,
} from '@/components/projections/staffing/staffingGuide.ts';
import type { Slot } from '@/components/projections/staffing/staffingTopics.ts';
import { clip } from '@/components/projections/staffing/directFunding.ts';
import { pieces } from '@/components/projections/staffing/teamFunding.ts';
import {
  periodLabel,
  type SourceId,
} from '@/components/projections/staffing/staffing.ts';
import { isPlanningDate } from '@/lib/date.ts';
import {
  fundingMonthLabel,
  fundingMonths,
} from '@/components/projections/fundingTimelineDates.ts';

const normalize = (s: string) =>
  ' ' +
  s
    .toLowerCase()
    .replaceAll(/start[\s-]*up/g, 'startup')
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim() +
  ' ';

// The local demo accepts a small vocabulary. Button replies and typed requests
// go through the same preview operations and never send a prompt off the page.
export function respond(guide: Guide, input: string, context: Answer): Answer {
  const { all, answer, members, sources, window } = guide;
  const text = normalize(input);
  const has = (s: string) => text.includes(normalize(s));
  const help = (
    message = 'I can show funding gaps, cover open time, move a share or split an appointment. Try a suggestion or select a row.'
  ) => answer(message, [], guide.welcome().choices);
  if (
    /\b(not|never|don t|except|cancel|undo|save|delete|remove|salary|raise|hire|fte)\b/.test(
      text
    )
  ) {
    return help(
      'This demo can preview funding changes only. Use the buttons to discard, undo or edit manually.'
    );
  }
  if (context.preview && /\b(why|explain|warning|warnings)\b/.test(text)) {
    return {
      ...context,
      text: context.caution
        ? 'A source can have money left and still run short in a category. The figures below include everyone on each source.'
        : 'The preview shows the changes for the selected dates. Other dates and appointments stay in place.',
    };
  }
  const matching = context.choices.find((c) => normalize(c.label) === text);
  if (matching) {
    return matching.run();
  }
  const named = members.filter(
    (m) =>
      has(m.item.name) ||
      has(m.item.name.split(' ')[0]) ||
      (m.item.positionNumber && has(m.item.positionNumber))
  );
  const targets: { id: SourceId; index: number }[] = sources.flatMap((s) => {
    const prefix = s.name.trim().split(/\s+/).slice(0, 2).join(' ');
    const name = [
      s.name,
      s.projectNumber,
      prefix,
      normalize(s.name).includes(' startup ') ? 'startup' : null,
    ].find((alias) => alias && has(alias));
    return name ? [{ id: s.id, index: text.indexOf(normalize(name)) }] : [];
  });
  if (has('outside')) {
    targets.push({ id: null, index: text.indexOf(' outside ') });
  }
  targets.sort((a, b) => a.index - b.index);
  if (targets.some((s, i) => i && targets[i - 1].index === s.index)) {
    return help(
      'More than one source matches. Select the specific funding line instead.'
    );
  }
  const [one, two] = targets.map((s) => s.id);
  const group = /\b(everyone|all|team|everybody)\b/.test(text);
  if (named.length > 1) {
    return answer(
      'Which appointment do you mean?',
      [],
      named.map((m) => ({
        label: m.name,
        run: () => choosePeriod(all.filter((s) => s.member === m)),
      }))
    );
  }
  const split = /\bsplit\b/.test(text) || /\d+\s*\/\s*\d+/.test(input);
  const move = /\b(move|switch|transfer|shift)\b/.test(text);
  const howLong = /\b(how long|how far|until when|last|run out)\b/.test(text);
  const cover = /\b(cover|fill|pay|put|assign|pick up|use|fund)\b/.test(text);
  if (targets.length > 2 || (!split && /%|\bhalf\b/.test(input))) {
    return help(
      'For a specific split, use two sources and a ratio like 60/40. For other percentages, choose Edit manually.'
    );
  }
  if (
    context.next &&
    one !== undefined &&
    !named.length &&
    !group &&
    !split &&
    !move &&
    !howLong &&
    two === undefined &&
    !/\d/.test(input)
  ) {
    return context.next(one);
  }
  if (
    !named.length &&
    !split &&
    !move &&
    !cover &&
    !howLong &&
    /\b(gaps?|unfunded|open|needs funding)\b/.test(text)
  ) {
    return guide.needs();
  }
  if (
    !named.length &&
    !cover &&
    !move &&
    /\b(help|issues?|warnings?|wrong|review|attention|errors?)\b/.test(text)
  ) {
    return answer(
      guide.topics.length
        ? 'Choose an issue to see the dates, people and possible next steps.'
        : 'No staffing issues to review.',
      [],
      guide.topics.map((t) => ({ label: t.title, run: () => guide.topic(t) }))
    );
  }
  const start = input.match(
    /\b(?:starting|from|beginning|on)\s+(?:in\s+)?(\d{4}-\d\d-\d\d|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+\d{4})?)\s*[!.?]?$/i
  );
  const ratio = input.match(/(\d+)\s*%?\s*\/\s*(\d+)\s*%?/);
  let scope = named.length
    ? all.filter((s) => s.member === named[0])
    : group
      ? all
      : context.slots;
  if (start) {
    const date = start[1];
    const months = fundingMonths({
      endMonth: window.endDate.slice(0, 7),
      startMonth: window.startDate.slice(0, 7),
    });
    const matches = months.filter(
      (m) =>
        fundingMonthLabel(m).slice(0, 3).toLowerCase() ===
          date.slice(0, 3).toLowerCase() &&
        (!/\d/.test(date) || date.endsWith(m.slice(0, 4)))
    );
    const startDate = isPlanningDate(date)
      ? date
      : matches.length === 1
        ? matches[0] + '-01'
        : '';
    if (startDate < window.startDate || startDate > window.endDate) {
      return help(
        'Use a date in this forecast, such as “starting ' +
          window.startDate +
          '”.'
      );
    }
    scope = scope
      .filter((s) => s.period.endDate >= startDate)
      .map((s) => ({
        ...s,
        period: { ...s.period, ...clip(s.period, { ...window, startDate }) },
      }));
    if (!scope.length) {
      return help(
        'I couldn’t find active dates in that range. Choose a period on the page.'
      );
    }
  }
  if (
    /\b(through|until|starting|beginning|january|february|march|april|may|june|july|august|september|october|november|december)\b|\d{4}-\d\d/.test(
      normalize(input.replace(start?.[0] ?? '', ''))
    ) &&
    !has('until when')
  ) {
    return help(
      'For a dated change, try “starting July” or a start date like ' +
        window.startDate +
        '. Use Edit manually for custom end dates.'
    );
  }
  function choosePeriod(slots: Slot[]): Answer {
    if (!slots.length) {
      return help('Choose a period in the forecast first.');
    }
    if (slots.length === 1) {
      return guide.person(slots[0]);
    }
    return answer(
      'Which period should we look at?',
      slots,
      guide.individual(slots)
    );
  }
  if (howLong || (cover && !split && !move)) {
    const open = scope.filter((s) =>
      pieces(s.period, sources).some((p) => p.fund === 'open')
    );
    if (!scope.length) {
      return answer('Whose open time?', [], guide.individual(guide.gaps));
    }
    if (!open.length) {
      return choosePeriod(scope);
    }
    if (howLong) {
      return open.length === 1
        ? guide.duration(open[0], one)
        : answer(
            'Which gap should I check?',
            open,
            open.map((s) => ({
              label: s.member.name + ' · ' + periodLabel(s.period),
              run: () => guide.duration(s, one),
            }))
          );
    }
    if (two === undefined) {
      return guide.cover(open, one);
    }
  }
  if (split) {
    if (!scope.length || group) {
      return help(
        'Choose one person for a split. You can start with a name or select a row.'
      );
    }
    if (!ratio && /\d+%/.test(input)) {
      return help('Use a pair like 60/40 or select Split 50/50.');
    }
    if (
      ratio &&
      (+ratio[1] + +ratio[2] !== 100 || +ratio[1] <= 0 || +ratio[2] <= 0)
    ) {
      return help('Both parts must be positive and add up to 100%.');
    }
    return guide.split(scope, one, two, ratio ? +ratio[1] / 100 : 0.5);
  }
  if (move && scope.length) {
    if (
      one !== undefined &&
      two === undefined &&
      text.indexOf(' to ') >= 0 &&
      text.indexOf(' to ') < targets[0].index
    ) {
      return guide.move(scope, undefined, one);
    }
    return guide.move(scope, one, two);
  }
  if (named.length || (scope.length && /\b(why|who|explain)\b/.test(text))) {
    return choosePeriod(scope);
  }
  return help();
}
