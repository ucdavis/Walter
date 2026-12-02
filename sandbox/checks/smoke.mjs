import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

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

async function signIn(name, iamId) {
  await page.goto('/login');
  await page.getByRole('button', { name }).click();
  await page.waitForURL(url => url.pathname === '/');
  const response = await page.request.get('/api/user/me');
  assert.equal(response.status(), 200);
  assert.equal((await response.json()).iamId, iamId);
}

async function checkReportCell(rowName, columnName, expected) {
  const column = page.getByRole('columnheader', { name: columnName });
  const index = await column.evaluate(header => header.cellIndex);
  const row = page.getByRole('row').filter({ hasText: rowName });
  assert.equal(await row.locator('th, td').nth(index).innerText(), expected, rowName + ' ' + columnName);
}

async function checkProjection() {
  const name = 'Sandbox smoke ' + randomUUID();
  await page.goto('/projections/DEMO000001');
  await page.getByRole('button', { name: 'New plan' }).click();
  await page.getByRole('textbox', { name: 'Plan name' }).fill(name);
  await page.getByRole('checkbox', { name: /Include all sources for Sky Garden/ }).check();
  const next = page.getByRole('button', { name: 'Continue', exact: true });
  await next.click();
  await page.getByRole('button', { name: 'Add appointment', exact: true }).click();
  const lookups = await page.request.get('/api/projections/lookups');
  assert.equal(lookups.status(), 200);
  const category = '03 - Supplies / Services / Other Expenses';
  assert.ok((await lookups.json()).expenditureCategories.includes(category), 'Missing SQL expense category: ' + category);
  const appointment = page.getByRole('dialog', { name: 'Add appointment' });
  await appointment.getByLabel('Job code').selectOption({ label: 'DEMO-TECH · Fictional Laboratory Technician' });
  await appointment.getByRole('button', { name: 'Cancel' }).click();
  await next.click();
  await page.getByRole('button', { name: 'Add new expense' }).first().click();
  const expense = page.getByRole('dialog', { name: 'Add expense' });
  await expense.getByRole('combobox', { name: /^Category\b/ }).selectOption(category);
  await expense.getByRole('button', { name: 'Cancel' }).click();
  await next.click();
  const [response] = await Promise.all([
    page.waitForResponse(response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/projections/by-iam/DEMO000001'),
    page.getByRole('button', { name: /^Create plan/ }).click(),
  ]);
  assert.equal(response.status(), 200);
  const saved = await response.json();
  try {
    assert.equal(saved.name, name);
    await page.waitForURL(url => url.pathname === '/projections/DEMO000001/' + saved.id);
    const [reloaded] = await Promise.all([
      page.waitForResponse(response => response.request().method() === 'GET' &&
        new URL(response.url()).pathname === '/api/projections/' + saved.id),
      page.reload(),
    ]);
    assert.equal(reloaded.status(), 200);
    const plan = await reloaded.json();
    assert.deepEqual(plan.content.fundingSources.map(source => source.projectNumber), ['SP0DEMO101']);
    await page.getByRole('heading', { name, exact: true }).waitFor();
    await inspectPage('Ada’s saved projection');
  } finally {
    // Remove only this run's new plan, using Walter's normal concurrency check.
    const deleted = await page.request.delete('/api/projections/' + saved.id, {
      params: { expectedUpdatedAt: saved.updatedAt },
    });
    assert.equal(deleted.status(), 204);
  }
}

try {
  assert.equal((await page.request.get('/api/user/me', { maxRedirects: 0 })).status(), 401);
  await page.goto('/login');
  await page.getByRole('button', { name: /Ada Example/ }).waitFor();
  await inspectPage('Demo login');

  await signIn(/Ada Example/, 'DEMO000001');
  await page.goto('/projects/DEMO000001/SP0DEMO102');
  await page.getByRole('heading', { name: /Rainbow Soil/ }).waitFor();
  await inspectPage('Ada’s project');
  const denied = await page.request.post('/api/departmentbalances/query', {
    data: { dimensions: ['Dept'], periodName: 'Nov-26' },
  });
  assert.equal(denied.status(), 403);
  await checkProjection();

  await signIn(/Pat Demo/, 'DEMO000002');
  await page.goto('/principalInvestigators/DEMO000002');
  await page.getByRole('link', { name: /Ada Example/ }).first().waitFor();
  await page.getByRole('link', { name: /Robin Fiction/ }).first().waitFor();
  await inspectPage('Pat’s two principal investigators');

  await signIn(/Taylor Sample/, 'DEMO000101');
  await page.getByRole('navigation').first().waitFor();
  await page.keyboard.press('Control+k');
  await page.getByPlaceholder('Search projects, people, reports...').fill('Ada');
  await page.getByRole('option', { name: /Ada Example/ }).click();
  await page.waitForURL(url => url.pathname.replace(/\/$/, '') === '/projects/DEMO000001');

  await page.goto('/reports/department-balances?fields=Dept&depts=DEMO-COLLEGE&period=Nov-26');
  await checkReportCell('DEMO-DEPT', 'Ending Balance', '$70,000.00');
  await checkReportCell('DEMO-FIELD', 'Ending Balance', '$38,000.00');
  await inspectPage('Taylor’s department balances');

  await page.goto('/accruals/department/DEMO-DEPT');
  await checkReportCell('Taylor Sample', 'Status', 'At Cap');
  await inspectPage('Taylor’s vacation accruals');

  assert.deepEqual(serverErrors, []);
  progress('Sandbox smoke checks passed.');
} finally {
  if (runAxe) console.log(JSON.stringify(audits, null, 2));
  await browser.close();
}
