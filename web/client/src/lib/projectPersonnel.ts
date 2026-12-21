import { FUNDING_INFO_UNAVAILABLE } from '@/lib/fundingInfo.ts';
import type { PersonnelRecord } from '@/queries/personnel.ts';

function isEndingSoon(dateStr: string | null): boolean {
  if (!dateStr) {
    return false;
  }
  const endDate = new Date(dateStr);
  const now = new Date();
  const threeMonthsFromNow = new Date(
    now.getFullYear(),
    now.getMonth() + 3,
    now.getDate()
  );
  return endDate <= threeMonthsFromNow && endDate >= now;
}

function safeText(value: string | null | undefined): string {
  return value ?? '';
}

interface MonthlyCosts {
  monthlyFringe: number | null;
  monthlyRate: number | null;
  monthlyTotal: number | null;
}

/** One funding entry: a person's earn code lines on it, summed. */
export interface AggregatedDistribution extends MonthlyCosts {
  cbrRate: number | null;
  /** Share of the job charged here: sum of earn code share x distribution %. */
  distributionPercent: number | null;
  fundingEndingSoon: boolean;
  incomplete: boolean;
  /** First line of the entry; carries the project, task, and dates. */
  record: PersonnelRecord;
  salaryAtFte: number | null;
  task: string | null;
}

export interface AggregatedPosition extends MonthlyCosts {
  distributions: AggregatedDistribution[];
  employeeId: string;
  fte: number | null;
  /** Future-only positions contribute neither headcount nor cost to current totals. */
  isFutureOnly: boolean;
  jobCode: string;
  jobEffectiveDate: string | null;
  jobEndDate: string | null;
  jobEndingSoon: boolean;
  key: string; // employeeId + positionNumber
  name: string;
  positionDescription: string;
  positionNumber: string;
}

function attributable(record: PersonnelRecord) {
  return (
    record.earnCodeStatus !== 'Unsplit' &&
    !(record.earnCodeStatus === 'Split' && record.earnCodeShare == null)
  );
}

function salaryAtFte(line: PersonnelRecord) {
  return attributable(line) && line.monthlyRate != null && line.fte != null
    ? line.monthlyRate * line.fte
    : null;
}

function sumKnown(values: (number | null)[]) {
  let total: number | null = null;
  for (const value of values) {
    if (value !== null) {
      total = (total ?? 0) + value;
    }
  }
  return total;
}

function aggregateDistribution(
  lines: PersonnelRecord[]
): AggregatedDistribution {
  const [record] = lines;
  const amounts = lines.filter(attributable).map((line) => {
    const basis = salaryAtFte(line);
    const share =
      line.distributionPercent == null
        ? null
        : ((line.earnCodeShare ?? 1) * line.distributionPercent) / 100;
    const salary = basis === null || share === null ? null : basis * share;
    const cbr = line.compositeBenefitRate;
    const fringe = salary === null || cbr == null ? null : salary * cbr;
    return { basis, cbr, fringe, salary, share };
  });
  const share = sumKnown(amounts.map((line) => line.share));
  const monthlyRate = sumKnown(amounts.map((line) => line.salary));
  const monthlyFringe = sumKnown(amounts.map((line) => line.fringe));
  return {
    cbrRate: amounts.some((line) => line.cbr == null)
      ? null
      : monthlyRate && monthlyFringe !== null
        ? monthlyFringe / monthlyRate
        : (amounts[0]?.cbr ?? null),
    distributionPercent: share === null ? null : share * 100,
    fundingEndingSoon: isEndingSoon(record.fundingEndDate),
    incomplete:
      amounts.length !== lines.length ||
      amounts.some((line) => line.fringe === null),
    monthlyFringe,
    monthlyRate,
    monthlyTotal: sumKnown([monthlyRate, monthlyFringe]),
    record,
    salaryAtFte: amounts.some((line) => line.basis === null)
      ? null
      : share && monthlyRate !== null
        ? monthlyRate / share
        : (amounts[0]?.basis ?? null),
    task: record.projectType === 'Internal' ? record.task : null,
  };
}

/** Groups a position's lines by funding entry, so earn codes show as one total. */
function aggregateDistributions(
  records: PersonnelRecord[]
): AggregatedDistribution[] {
  const entries = new Map<string, PersonnelRecord[]>();
  for (const record of records) {
    const key = JSON.stringify([
      record.projectId,
      record.accountCode ?? '',
      record.task ?? '',
      record.fundingEffectiveDate ?? '',
      record.fundingEndDate ?? '',
      record.isFuture,
    ]);
    const lines = entries.get(key);
    if (lines) {
      lines.push(record);
    } else {
      entries.set(key, [record]);
    }
  }
  return Array.from(entries.values(), aggregateDistribution);
}

export function aggregateByPosition(
  data: PersonnelRecord[]
): AggregatedPosition[] {
  const positionLines = new Map<string, PersonnelRecord[]>();
  // Current entries first so position-level figures come from the entry in effect.
  const ordered = [
    ...data.filter((r) => !r.isFuture),
    ...data.filter((r) => r.isFuture),
  ];

  for (const record of ordered) {
    const key = `${record.employeeId}-${record.positionNumber}`;
    const lines = positionLines.get(key);

    if (lines) {
      lines.push(record);
    } else {
      positionLines.set(key, [record]);
    }
  }

  return Array.from(positionLines, ([key, lines]) => {
    const paid = lines.filter(
      (line) =>
        line.isFuture === lines[0].isFuture && salaryAtFte(line) !== null
    );
    const record =
      paid.find((line) => line.compositeBenefitRate != null) ??
      paid[0] ??
      lines[0];
    const monthlyRate = salaryAtFte(record);
    const monthlyFringe =
      monthlyRate === null || record.compositeBenefitRate == null
        ? null
        : monthlyRate * record.compositeBenefitRate;
    return {
      distributions: aggregateDistributions(lines),
      employeeId: record.employeeId,
      fte: record.fte,
      isFutureOnly: record.isFuture,
      jobCode: safeText(record.jobCode),
      jobEffectiveDate: record.jobEffectiveDate,
      jobEndDate: record.jobEndDate,
      jobEndingSoon: isEndingSoon(record.jobEndDate),
      key,
      monthlyFringe,
      monthlyRate,
      monthlyTotal:
        monthlyRate === null || monthlyFringe === null
          ? null
          : monthlyRate + monthlyFringe,
      name: safeText(record.name),
      positionDescription: safeText(record.positionDescription),
      positionNumber: safeText(record.positionNumber),
    };
  });
}

export function currentFundingTotals(
  positions: AggregatedPosition[]
): MonthlyCosts {
  const current = positions.flatMap((position) =>
    position.distributions.filter((entry) => !entry.record.isFuture)
  );
  const sum = (field: keyof MonthlyCosts) =>
    current.length ? sumKnown(current.map((entry) => entry[field])) : 0;
  return {
    monthlyFringe: sum('monthlyFringe'),
    monthlyRate: sum('monthlyRate'),
    monthlyTotal: sum('monthlyTotal'),
  };
}

export function fundingStatus(entry: AggregatedDistribution) {
  return entry.monthlyRate === null
    ? FUNDING_INFO_UNAVAILABLE
    : entry.incomplete
      ? 'Partial funding'
      : '';
}

export function countIncompletePeople(positions: AggregatedPosition[]) {
  return new Set(
    positions
      .filter((position) =>
        position.distributions.some(
          (entry) => entry.incomplete && !entry.record.isFuture
        )
      )
      .map((p) => p.employeeId)
  ).size;
}

export function incompleteFundingNote(people: number) {
  return `Funding information is incomplete for ${people} ${people === 1 ? 'person' : 'people'}. Totals include known current amounts only.`;
}

export function filledPositions(records: PersonnelRecord[]) {
  return records.filter((record) => record.name);
}
