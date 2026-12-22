import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { checkProjection, signIn } from './journeys.mjs';

const baseURL = process.env.SANDBOX_URL || 'http://localhost:5280';
const runAxe = process.argv.includes('--axe');
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const browser = await chromium.launch();
const page = await browser.newPage({ baseURL });
page.setDefaultTimeout(15_000);
const serverErrors = [];
const audits = [];
const progress = runAxe ? console.error : console.log;
page.on('response', response => {
  if (response.status() >= 500 && new URL(response.url()).origin === new URL(baseURL).origin) {
    serverErrors.push(response.status() + ' ' + response.url());
  }
});

async function inspectPage(label) {
  progress('OK ' + label);
  if (!runAxe) return;

  await page.addScriptTag({ path: axePath });
  const violations = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'] },
    });
    return violations.map(({ id, impact, nodes, helpUrl }) => ({
      id, impact, elements: nodes.map(node => node.target), helpUrl,
    }));
  });
  audits.push({ page: label, violations });
  if (violations.length) process.exitCode = 1;
}

async function checkReportCell(rowName, columnName, expected) {
  const column = page.getByRole('columnheader', { name: columnName });
  const index = await column.evaluate(header => header.cellIndex);
  const row = page.getByRole('row').filter({ hasText: rowName });
  assert.equal(await row.locator('th, td').nth(index).innerText(), expected, rowName + ' ' + columnName);
}

try {
  assert.equal((await page.request.get('/api/user/me', { maxRedirects: 0 })).status(), 401);
  await page.goto('/login');
  await page.getByRole('button', { name: /Ada Example/ }).waitFor();
  await inspectPage('Demo login');

  await signIn(page, /Ada Example/, 'DEMO000001');
  await page.goto('/projects/DEMO000001/SP0DEMO102');
  await page.getByRole('heading', { name: /Rainbow Soil/ }).waitFor();
  await inspectPage('Ada’s project');
  const denied = await page.request.post('/api/departmentbalances/query', {
    data: { dimensions: ['Dept'], periodName: 'Nov-26' },
  });
  assert.equal(denied.status(), 403);
  await checkProjection(page, { inspectSaved: () => inspectPage('Ada’s saved projection') });

  await page.goto('/login');
  await signIn(page, /Pat Demo/, 'DEMO000002');
  await page.goto('/principalInvestigators/DEMO000002');
  await page.getByRole('link', { name: /Ada Example/ }).first().waitFor();
  await page.getByRole('link', { name: /Robin Fiction/ }).first().waitFor();
  await inspectPage('Pat’s two principal investigators');

  await page.goto('/login');
  await signIn(page, /Taylor Sample/, 'DEMO000101');
  await page.getByRole('navigation').first().waitFor();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search projects, people, reports...').fill('Ada');
  await page.getByRole('option', { name: /Ada Example/ }).click();
  await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/projects/DEMO000001');

  await page.goto('/reports/department-balances?fields=Dept&depts=DEMO-COLLEGE&period=Nov-26');
  await checkReportCell('DEMO-DEPT', 'Ending Balance', '$70,000.00');
  await checkReportCell('DEMO-FIELD', 'Ending Balance', '$38,000.00');
  await inspectPage('Taylor’s department balances');

  await page.goto('/reports/staffing-list');
  const staffingDepartments = page.getByRole('combobox', { name: 'Search financial departments', exact: true });
  const staffingFilters = page.getByRole('group', { name: 'Filter funding lines', exact: true });
  await staffingFilters.waitFor({ state: 'hidden' });
  await staffingDepartments.fill('DEMO-DEPT');
  await page.getByRole('option', { name: /^DEMO-DEPT/ }).waitFor();
  await inspectPage('Staffing: department search');
  await page.getByRole('option', { name: /^DEMO-DEPT/ }).click();
  await page.getByRole('list', { name: 'Selected financial departments', exact: true }).waitFor();
  await staffingFilters.waitFor();
  await page.getByText('Loading staffing list…', { exact: true }).waitFor({ state: 'hidden' });
  await inspectPage('Staffing: selected department');
  await page.getByRole('radio', { name: 'Employees', exact: true }).check();
  await staffingFilters.waitFor({ state: 'hidden' });
  const staffingEmployees = page.getByRole('combobox', { name: 'Search employees', exact: true });
  await staffingEmployees.fill('Taylor');
  await page.getByRole('option', { name: /Taylor Sample/ }).waitFor();
  await inspectPage('Staffing: employee search');
  await page.keyboard.press('Escape');
  await staffingEmployees.press('Tab');

  await page.goto('/accruals/department/DEMO-DEPT');
  await checkReportCell('Taylor Sample', 'Status', 'At Cap');
  await inspectPage('Taylor’s vacation accruals');

  assert.deepEqual(serverErrors, []);
  progress('Sandbox smoke checks passed.');
} finally {
  if (runAxe) console.log(JSON.stringify(audits, null, 2));
  await browser.close();
}
