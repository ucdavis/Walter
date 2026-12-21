import type { CellValue, Workbook } from 'exceljs';
import {
  addSheet,
  band,
  block,
  calendarDate,
  colors,
  dateFormat,
  label,
  money,
  sheetLink,
} from '@/lib/excel/sheets.ts';
import type { ProjectRecord } from '@/queries/project.ts';

function numeric(value: string | null) {
  if (!value?.trim()) {
    return null;
  }
  const parsed = Number(value.replaceAll(',', ''));
  return Number.isFinite(parsed) ? parsed : value;
}

export function addAwards(book: Workbook, records: ProjectRecord[]) {
  const awards = new Map<string, ProjectRecord>();
  for (const record of records) {
    if (record.awardNumber && !awards.has(record.awardNumber)) {
      awards.set(record.awardNumber, record);
    }
  }
  if (!awards.size) {
    return [];
  }

  const sheet = addSheet(
    book,
    'Award Information',
    colors.gold,
    awards.size === 1
  );
  sheet.pageSetup.orientation = 'portrait';
  if (awards.size > 1) {
    // Excel ignores manual page breaks in Fit to Page mode.
    sheet.pageSetup.fitToPage = false;
    sheet.pageSetup.scale = 80;
  }
  sheet.getColumn(1).width = 35;
  sheet.getColumn(2).width = 76;
  let row = 1;
  function section(title: string) {
    sheet.getRow(row).height = 24;
    block(sheet, `A${row}:B${row}`, title, band);
    row++;
  }
  function field(name: string, value: CellValue, format?: string) {
    sheet.getRow(row).height =
      typeof value === 'string'
        ? Math.max(22, 15 * Math.ceil(value.length / 62))
        : 22;
    block(sheet, `A${row}`, name, label);
    block(sheet, `B${row}`, value ?? '—', {
      background: row % 2 ? colors.light : colors.white,
      format,
    });
    row++;
  }
  for (const award of awards.values()) {
    if (row > 1) {
      sheet.getRow(row - 1).addPageBreak();
    }
    sheet.getRow(row).height = 32;
    block(sheet, `A${row}`, sheetLink('Overview'), { background: colors.gold });
    block(
      sheet,
      `B${row}`,
      `Award ${award.awardNumber}    /    ${award.projectNumber}`,
      { ...band, size: 14 }
    );
    row++;
    field('Award number', award.awardNumber);
    field('Award name', award.awardName);
    field('Primary sponsor', award.primarySponsorName);
    field('Sponsor award number', award.sponsorAwardNumber);
    field('Award PI', award.awardPi);
    field('Award type', award.awardType);
    field('Award status', award.awardStatus);
    field('Start date', calendarDate(award.awardStartDate), dateFormat);
    field('End date', calendarDate(award.awardEndDate), dateFormat);
    field('Close date', calendarDate(award.awardCloseDate), dateFormat);

    section('Terms and administration');
    field(
      'Indirect cost rate',
      numeric(award.projectBurdenCostRate),
      '0.00##%'
    );
    field('Burden structure', award.projectBurdenScheduleBase);
    field('Sponsor requires cost share', award.costShareRequiredBySponsor);
    field('Billing cycle', award.billingCycle);
    field('Post reporting period', award.postReportingPeriod);
    field('Grant administrator', award.grantAdministrator);
    field('Contract administrator', award.contractAdministrator);

    if (
      award.flowThroughFundsPrimarySponsor ||
      award.flowThroughFundsReferenceAwardName ||
      award.flowThroughFundsAmount ||
      award.flowThroughFundsStartDate ||
      award.flowThroughFundsEndDate
    ) {
      section('Flow-through funding');
      field('Primary sponsor', award.flowThroughFundsPrimarySponsor);
      field('Reference award', award.flowThroughFundsReferenceAwardName);
      field(
        'Start date',
        calendarDate(award.flowThroughFundsStartDate),
        dateFormat
      );
      field(
        'End date',
        calendarDate(award.flowThroughFundsEndDate),
        dateFormat
      );
      field('Amount', numeric(award.flowThroughFundsAmount), money);
    }
  }
  return Array.from(awards.values());
}
