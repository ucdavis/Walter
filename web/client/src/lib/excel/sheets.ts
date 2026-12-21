import type { CellValue, Row, Workbook, Worksheet } from 'exceljs';
import { parseProjectDate } from '@/lib/date.ts';

export const colors = {
  blue: 'FF00558C',
  cream: 'FFFFF1C1',
  gold: 'FFFFBF00',
  ice: 'FFEAF3F9',
  light: 'FFF4F7FA',
  mint: 'FFE1F3EE',
  navy: 'FF002855',
  teal: 'FF006B66',
  white: 'FFFFFFFF',
};
export const money = '"$"#,##0.00;("$"#,##0.00);"$0.00"';
export const percent = '0.00%';
export const dateFormat = 'mmm d, yyyy';
export const firstDataRow = 4;

// Excel date serials are UTC-based. Preserve the calendar day shown on the project page.
export function calendarDate(value: string | null) {
  const date = parseProjectDate(value);
  return date && date.getFullYear() >= 1900
    ? new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))
    : null;
}

export function sheetLink(name: string) {
  // Absolute references avoid ExcelJS writing a second, duplicate link location.
  return { hyperlink: `#'${name}'!$A$1`, text: name };
}

export function fill(argb: string) {
  return { fgColor: { argb }, pattern: 'solid', type: 'pattern' } as const;
}

export function addSheet(
  book: Workbook,
  name: string,
  color: string,
  singlePage = false
) {
  return book.addWorksheet(name, {
    headerFooter: { oddFooter: '&LWalter   /   &A&R&P of &N' },
    pageSetup: {
      fitToHeight: singlePage ? 1 : 0,
      fitToPage: true,
      fitToWidth: 1,
      horizontalCentered: true,
      margins: {
        bottom: 0.45,
        footer: 0.2,
        header: 0.2,
        left: 0.35,
        right: 0.35,
        top: 0.35,
      },
      orientation: 'landscape',
    },
    properties: { tabColor: { argb: color } },
    views: [{ showGridLines: false }],
  });
}

interface CellStyle {
  background?: string;
  bold?: boolean;
  color?: string;
  format?: string;
  size?: number;
}

export function block(
  sheet: Worksheet,
  range: string,
  value: CellValue,
  style: CellStyle = {}
) {
  if (range.includes(':')) {
    sheet.mergeCells(range);
  }
  const cell = sheet.getCell(range.split(':')[0]);
  const link = value && typeof value === 'object' && 'hyperlink' in value;
  cell.value = value;
  cell.fill = fill(style.background ?? colors.white);
  cell.font = {
    bold: style.bold ?? !!link,
    color: { argb: style.color ?? (link ? colors.blue : colors.navy) },
    name: 'Calibri',
    size: style.size ?? 11,
    underline: !!link,
  };
  cell.alignment = {
    horizontal: 'left',
    indent: 1,
    vertical: 'middle',
    wrapText: true,
  };
  if (style.format) {
    cell.numFmt = style.format;
  }
  return cell;
}

export const band = {
  background: colors.navy,
  bold: true,
  color: colors.white,
};
export const label = { background: colors.ice, bold: true, size: 10 };

export interface Column {
  editable?: (row: Row) => boolean;
  format?: string;
  name: string;
  sum?: boolean;
  width: number;
}

export const amount = (name: string, sum = true): Column => ({
  format: money,
  name,
  sum,
  width: 21,
});

interface Detail {
  columns: Column[];
  name: string;
  note: string;
  project: string;
  rows: CellValue[][];
  tabColor?: string;
  table: string;
}

function numberValue(value: CellValue) {
  if (typeof value === 'number') {
    return value;
  }
  if (
    value &&
    typeof value === 'object' &&
    'result' in value &&
    typeof value.result === 'number'
  ) {
    return value.result;
  }
  return 0;
}

/** Filtered subtotals belong to the table. Overview formulas always use the full data columns. */
export function addDetail(
  book: Workbook,
  { columns, name, note, project, rows, tabColor, table }: Detail
) {
  const sheet = addSheet(book, name, tabColor ?? colors.blue);
  sheet.views = [
    {
      showGridLines: false,
      state: 'frozen',
      xSplit: 1,
      ySplit: firstDataRow - 1,
    },
  ];
  sheet.pageSetup.printTitlesRow = '1:3';
  sheet.getRow(1).height = 30;
  sheet.getRow(2).height = 40;
  sheet.getRow(3).height = 32;
  sheet.getRow(firstDataRow + rows.length).height = 24;

  const last = sheet.getColumn(columns.length).letter;
  block(sheet, 'A1', sheetLink('Overview'), {
    background: colors.gold,
    color: colors.navy,
  });
  block(sheet, `B1:${last}1`, name, { ...band, size: 15 });
  block(sheet, 'A2', project, label);
  block(sheet, `B2:${last}2`, note, { background: colors.light, size: 10 });

  sheet.addTable({
    columns: columns.map(({ name, sum }, index) => {
      // An entirely unavailable pay column has no meaningful subtotal.
      const subtotal = sum && rows.some((row) => row[index] != null);
      const hasBlanks = subtotal && rows.some((row) => row[index] == null);
      const range = `${table}[${name}]`;
      return {
        filterButton: true,
        name,
        totalsRowFormula: hasBlanks
          ? `IF(SUBTOTAL(102,${range}),SUBTOTAL(109,${range}),"")`
          : undefined,
        totalsRowFunction: hasBlanks
          ? ('custom' as const)
          : subtotal
            ? ('sum' as const)
            : undefined,
        totalsRowLabel: index === 0 ? 'Visible total' : undefined,
        totalsRowResult: subtotal
          ? rows.reduce((total, row) => total + numberValue(row[index]), 0)
          : undefined,
      };
    }),
    name: table,
    ref: 'A3',
    rows,
    style: { showRowStripes: true, theme: 'TableStyleMedium2' },
    totalsRow: true,
  });

  columns.forEach(({ editable, format, width }, index) => {
    const column = sheet.getColumn(index + 1);
    column.width = width;
    const header = sheet.getCell(3, index + 1);
    header.fill = fill(colors.navy);
    header.font = { bold: true, color: { argb: colors.white }, size: 10 };
    header.alignment = { vertical: 'middle', wrapText: true };
    for (let r = firstDataRow; r <= firstDataRow + rows.length; r++) {
      const cell = sheet.getCell(r, index + 1);
      if (format) {
        cell.numFmt = format;
      }
      cell.alignment = { vertical: 'middle', wrapText: !format };
      if (typeof cell.value === 'number' && editable?.(sheet.getRow(r))) {
        cell.fill = fill(colors.cream);
        cell.font = { bold: true, color: { argb: colors.blue } };
        cell.dataValidation = {
          allowBlank: false,
          error: 'Enter a percentage between 0% and 100%.',
          formulae: [0, 1],
          operator: 'between',
          showErrorMessage: true,
          type: 'decimal',
        };
      } else if (cell.formula) {
        cell.font = {
          bold: r === firstDataRow + rows.length,
          color: { argb: colors.teal },
        };
      }
    }
  });
  return sheet;
}
