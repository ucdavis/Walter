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

async function checkProjection() {
  const name = 'Sandbox smoke ' + randomUUID();
  await page.goto('/projections/DEMO000001');
  await page.getByRole('button', { name: 'New plan' }).click();
  await page.getByRole('textbox', { name: 'Plan name' }).fill(name);
  await page.getByRole('checkbox', { name: /Include all sources for Sky Garden/ }).check();
  for (const step of ['Funding sources', 'Staffing', 'Other expenses']) {
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    progress('Completed projection step: ' + step);
  }
  const [response] = await Promise.all([
    page.waitForResponse(response =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/api/projections/by-iam/DEMO000001'),
    page.getByRole('button', { name: /^Create plan/ }).click(),
  ]);
  assert.equal(response.status(), 200);
  const saved = await response.json();
  assert.equal(saved.name, name);
  try {
    await page.waitForURL(url => url.pathname === '/projections/DEMO000001/' + saved.id);
    await page.reload();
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
  await page.getByRole('row').filter({ hasText: 'DEMO-DEPT' }).first().waitFor();
  await page.getByRole('row').filter({ hasText: 'DEMO-FIELD' }).first().waitFor();
  await inspectPage('Taylor’s department balances');

  await page.goto('/accruals/department/DEMO-DEPT');
  await page.getByRole('row').filter({ hasText: 'Taylor Sample' }).first().waitFor();
  await inspectPage('Taylor’s vacation accruals');

  assert.deepEqual(serverErrors, []);
  progress('Sandbox smoke checks passed.');
  if (runAxe) console.log(JSON.stringify(audits, null, 2));
} finally {
  await browser.close();
}
