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

/** One funding entry: a person's earn code lines on it, summed. */
export interface AggregatedDistribution {
  /** Share of the job charged here: sum of earn code share x distribution %. */
  distributionPercent: number;
  fundingEndingSoon: boolean;
  monthlyFringe: number;
  monthlyRate: number;
  monthlyTotal: number;
  /** First line of the entry; carries the project, task, and dates. */
  record: PersonnelRecord;
  /** Unsplit entry: amounts are 0 and must not be shown. */
  salaryUnknown: boolean;
}

export interface AggregatedPosition {
  distributions: AggregatedDistribution[];
  employeeId: string;
  fte: number;
  /** No current entry; shown only with future entries and excluded from totals. */
  isFutureOnly: boolean;
  jobCode: string;
  jobEffectiveDate: string | null;
  jobEndDate: string | null;
  jobEndingSoon: boolean;
  key: string; // employeeId + positionNumber
  monthlyFringe: number;
  monthlyRate: number;
  monthlyTotal: number;
  name: string;
  positionDescription: string;
  positionNumber: string;
  /**
   * Pay is split across earn codes but there is no UCP-310 data to split it,
   * so no salary can be attributed to the project: amounts are 0, hidden, and
   * left out of totals.
   */
  salaryUnknown: boolean;
}

function isSalaryUnknown(record: PersonnelRecord): boolean {
  return record.earnCodeStatus === 'Unsplit';
}

function sum<T>(items: T[], pick: (item: T) => number): number {
  return items.reduce((total, item) => total + pick(item), 0);
}

function aggregateDistribution(
  lines: PersonnelRecord[]
): AggregatedDistribution {
  const [record] = lines;
  const salaryUnknown = lines.some(isSalaryUnknown);
  // Cognos lines carry their earn code's share of pay; other sources have none.
  const share = (line: PersonnelRecord) =>
    (line.earnCodeShare ?? 1) * (line.distributionPercent / 100);
  const salary = (line: PersonnelRecord) =>
    line.monthlyRate * line.fte * share(line);
  const monthlyRate = salaryUnknown ? 0 : sum(lines, salary);
  const monthlyFringe = salaryUnknown
    ? 0
    : sum(lines, (line) => salary(line) * line.compositeBenefitRate);
  return {
    distributionPercent: salaryUnknown ? 0 : sum(lines, share) * 100,
    fundingEndingSoon: isEndingSoon(record.fundingEndDate),
    monthlyFringe,
    monthlyRate,
    monthlyTotal: monthlyRate + monthlyFringe,
    record,
    salaryUnknown,
  };
}

/** Groups a position's lines by funding entry, so earn codes show as one total. */
function aggregateDistributions(
  records: PersonnelRecord[]
): AggregatedDistribution[] {
  const entries = new Map<string, PersonnelRecord[]>();
  for (const record of records) {
    const key = [
      record.projectId,
      record.task ?? '',
      record.fundingEffectiveDate ?? '',
      record.fundingEndDate ?? '',
      record.isFuture,
    ].join('|');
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
  const positionMap = new Map<string, AggregatedPosition>();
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
      const salaryUnknown = isSalaryUnknown(record);
      const monthlyRate = salaryUnknown ? 0 : record.monthlyRate * record.fte;
      const monthlyFringe = monthlyRate * record.compositeBenefitRate;
      positionMap.set(key, {
        distributions: [],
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
        monthlyTotal: monthlyRate + monthlyFringe,
        name: safeText(record.name),
        positionDescription: safeText(record.positionDescription),
        positionNumber: safeText(record.positionNumber),
        salaryUnknown,
      });
    }
  }

  for (const [key, position] of positionMap) {
    position.distributions = aggregateDistributions(
      positionLines.get(key) ?? []
    );
  }

  return Array.from(positionMap.values());
}

export function sumCurrentDistributions(
  positions: AggregatedPosition[],
  pick: (distribution: AggregatedDistribution) => number
): number {
  return sum(positions, (position) =>
    sum(
      position.distributions.filter(
        (distribution) =>
          !distribution.record.isFuture && !distribution.salaryUnknown
      ),
      pick
    )
  );
}

/** Distinct people whose current salary can't be attributed (Unsplit). */
export function countSalaryUnknownPeople(
  positions: AggregatedPosition[]
): number {
  return new Set(
    positions
      .filter((position) =>
        position.distributions.some(
          (distribution) =>
            distribution.salaryUnknown && !distribution.record.isFuture
        )
      )
      .map((p) => p.employeeId)
  ).size;
}

export function filledPositions(records: PersonnelRecord[]) {
  return records.filter((record) => record.name);
}
