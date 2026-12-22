import { format, isDate } from 'date-fns';
import ExcelJS, { type CellValue, type Worksheet } from 'exceljs';
import { formatCurrency } from '@/lib/currency.ts';
import { addAwards } from '@/lib/excel/awards.ts';
import { addFinances } from '@/lib/excel/finances.ts';
import { addPersonnel } from '@/lib/excel/personnel.ts';
import {
  addSheet,
  band,
  block,
  calendarDate,
  colors,
  dateFormat,
  label,
  money,
  percent,
  sheetLink,
} from '@/lib/excel/sheets.ts';
import type { ProjectSummary } from '@/lib/projectSummary.ts';
import { getSummaryBudgetProgress } from '@/lib/projectProgress.ts';
import type { PersonnelRecord } from '@/queries/personnel.ts';
import type { ProjectRecord } from '@/queries/project.ts';

interface ProjectSnapshot {
  iamId: string;
  personnel: PersonnelRecord[];
  records: ProjectRecord[];
  summary: ProjectSummary;
}

const metric = {
  background: colors.light,
  bold: true,
  format: money,
  size: 16,
};
const highlighted = { ...metric, background: colors.mint, color: colors.teal };
const note = { background: colors.light, size: 10 };

const categoryTotal = (name: string, result: number) => ({
  formula: `SUM(ProjectCategories[${name}])`,
  result,
});

// Row 8 has a fixed print height. Award Information keeps the full sponsor name.
function awardPreview(text: string) {
  const value = text.replaceAll(/\s+/g, ' ');
  return value.length > 62 ? `${value.slice(0, 61)}…` : value;
}

function overview(
  sheet: Worksheet,
  summary: ProjectSummary,
  project: ProjectRecord,
  awards: ProjectRecord[],
  staff: ReturnType<typeof addPersonnel>,
  runDate: string,
  url: string
) {
  for (let i = 1; i <= 12; i++) {
    sheet.getColumn(i).width = 12;
  }
  sheet.pageSetup.printArea = 'A1:L22';
  const heights = [
    24, 44, 35, 24, 24, 30, 34, 34, 7, 22, 20, 30, 23, 7, 22, 20, 30, 25, 7, 22,
    24, 24,
  ];
  heights.forEach((height, i) => {
    sheet.getRow(i + 1).height = height;
  });
  block(sheet, 'A1:I1', 'WALTER    /    PROJECT OVERVIEW', {
    ...band,
    color: colors.gold,
  });
  block(
    sheet,
    'J1:L1',
    { hyperlink: url, text: 'Open project in Walter' },
    { background: colors.gold, color: colors.navy }
  );
  const official = summary.displayName || project.projectName;
  block(
    sheet,
    summary.projectNickname ? 'A2:L2' : 'A2:L3',
    summary.projectNickname || official,
    {
      ...band,
      size: 18,
    }
  );
  if (summary.projectNickname) {
    block(sheet, 'A3:L3', official, { ...band, size: 11 });
  }

  function facts(
    row: number,
    left: string,
    value: CellValue,
    right: string,
    other: CellValue
  ) {
    block(sheet, `A${row}:B${row}`, left, label);
    block(sheet, `C${row}:F${row}`, value ?? '—', {
      format: isDate(value) ? dateFormat : undefined,
    });
    block(sheet, `G${row}:H${row}`, right, label);
    block(sheet, `I${row}:L${row}`, other ?? '—', {
      format: isDate(other) ? dateFormat : undefined,
    });
  }
  facts(
    4,
    'Project number',
    summary.projectNumber,
    'Generated',
    calendarDate(runDate)
  );
  facts(
    5,
    'Project start',
    calendarDate(summary.projectStartDate),
    'Project end',
    calendarDate(summary.projectEndDate)
  );
  facts(6, 'Principal investigator', summary.pi, 'Project manager', summary.pm);
  facts(
    7,
    'Department',
    [project.projectOwningOrgCode, project.projectOwningOrg]
      .filter(Boolean)
      .join(' · '),
    'Type and status',
    [project.projectType, summary.projectStatusCode].filter(Boolean).join(' · ')
  );
  if (awards.length === 1) {
    facts(
      8,
      'Award',
      awards[0].awardNumber,
      'Primary sponsor',
      awardPreview(awards[0].primarySponsorName || '—')
    );
  } else if (awards.length > 1) {
    const pairs = awards
      .slice(0, 2)
      .map((award) =>
        awardPreview(
          `${award.awardNumber} · ${award.primarySponsorName || '—'}`
        )
      );
    block(
      sheet,
      'A8:B8',
      awards.length > pairs.length
        ? `Awards (${pairs.length} of ${awards.length})`
        : 'Awards',
      label
    );
    block(sheet, 'C8:I8', pairs.join('\n'), { size: 10 });
    block(sheet, 'J8:L8', sheetLink('Award Information'));
  }

  const { balance, budget, encumbrance, expense } = summary.totals;
  block(
    sheet,
    'A10:L10',
    'Project finances    /    Faculty & Department Portfolio Report (PPM)',
    band
  );
  const segments = [
    ['A', 'C'],
    ['D', 'F'],
    ['G', 'I'],
    ['J', 'L'],
  ];
  function metrics(row: number, titles: string[], values: CellValue[]) {
    segments.forEach(([from, to], i) => {
      block(sheet, `${from}${row}:${to}${row}`, titles[i], label);
      const style = i === 3 ? highlighted : metric;
      block(
        sheet,
        `${from}${row + 1}:${to}${row + 1}`,
        values[i],
        typeof values[i] === 'number' && i === 0
          ? { ...style, format: '0' }
          : style
      );
    });
  }
  metrics(
    11,
    ['Budget', 'Expenses', 'Commitments', 'Available balance'],
    [
      categoryTotal('Budget', budget),
      categoryTotal('Expenses', expense),
      categoryTotal('Commitments', encumbrance),
      categoryTotal('Balance', balance),
    ]
  );
  const progress = getSummaryBudgetProgress(summary.totals);
  block(
    sheet,
    'A13:C13',
    progress.budget
      ? 'Share of budget'
      : progress.basis === null
        ? 'No basis for shares'
        : `Share of ${formatCurrency(progress.basis)}`,
    note
  );
  block(sheet, 'D13:F13', progress.spentShare, { ...note, format: percent });
  block(sheet, 'G13:I13', progress.committedShare, {
    ...note,
    format: percent,
  });
  block(sheet, 'J13:L13', progress.balanceShare, {
    ...note,
    format: progress.overrun ? `${percent} "over"` : percent,
  });

  block(
    sheet,
    'A15:L15',
    'Personnel    /    Current monthly costs charged to this project',
    band
  );
  metrics(
    16,
    ['People', 'Salary', 'Benefits (CBR)', 'Total monthly cost'],
    [staff.people, staff.salary, staff.fringe, staff.total]
  );
  block(sheet, 'A18:L18', staff.note, {
    ...note,
    background: staff.missing ? colors.cream : colors.light,
  });
  block(
    sheet,
    'A20:L20',
    summary.isInternal
      ? 'Workbook detail    /    Internal budgets may sit in one category. Check Tasks for balances across categories.'
      : 'Workbook detail    /    Filters on individual sheets leave overview totals unchanged',
    band
  );
  const links = [
    'A21:D21',
    'E21:H21',
    'I21:L21',
    'A22:D22',
    'E22:H22',
    'I22:L22',
  ];
  sheet.workbook.worksheets.slice(1).forEach((detail, i) => {
    block(sheet, links[i], sheetLink(detail.name), { background: colors.ice });
  });
}

export function buildProjectWorkbook(
  snapshot: ProjectSnapshot,
  runDate: string,
  origin: string
) {
  const { iamId, summary } = snapshot;
  const { projectNumber } = summary;
  // The details query can contain the entire portfolio. Scope both inputs before writing any cells.
  const records = snapshot.records.filter(
    (record) => record.projectNumber === projectNumber
  );
  if (!records.length) {
    throw new Error('Project data is unavailable');
  }
  const personnel = snapshot.personnel.filter(
    (entry) => entry.projectId === projectNumber
  );
  const url = `${origin}/projects/${encodeURIComponent(iamId)}/${encodeURIComponent(projectNumber)}`;

  const book = new ExcelJS.Workbook();
  book.creator = 'Walter';
  book.calcProperties.fullCalcOnLoad = true;
  const cover = addSheet(book, 'Overview', colors.navy, true);
  addFinances(book, summary, records);
  const staff = addPersonnel(book, projectNumber, personnel);
  const awards = addAwards(book, records);
  overview(cover, summary, records[0], awards, staff, runDate, url);
  return book;
}

export async function createProjectWorkbookFile(snapshot: ProjectSnapshot) {
  const date = format(new Date(), 'yyyy-MM-dd');
  const book = buildProjectWorkbook(snapshot, date, window.location.origin);
  const buffer = await book.xlsx.writeBuffer();
  return new File(
    [buffer],
    `Walter_${snapshot.summary.projectNumber}_${date}.xlsx`,
    {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }
  );
}
