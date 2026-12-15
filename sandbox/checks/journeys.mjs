import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

export async function inspectDatePicker(page, label, checkpoint, state) {
  await page.getByRole('button', { name: new RegExp('^' + label + '\\b') }).click();
  const calendar = page.getByRole('dialog', {
    name: 'Choose ' + label.toLowerCase() + (/\bdate\b/i.test(label) ? '' : ' date'),
    exact: true,
  });
  await calendar.getByRole('grid').waitFor();
  await calendar.locator(':focus').waitFor();
  await checkpoint(state);
  await page.keyboard.press('Escape');
  await calendar.waitFor({ state: 'hidden' });
}

export async function pickMonth(page, label, value, beforeSelect = async () => {}) {
  await page.getByRole('button', { name: new RegExp('^' + label + '\\b') }).click();
  const picker = page.getByRole('dialog', { name: 'Choose ' + label.toLowerCase(), exact: true });
  await page.waitForFunction(() => document.activeElement?.matches('[role="dialog"] [role="grid"] button[tabindex="0"]'));
  const year = picker.getByRole('spinbutton', { name: 'Calendar year' });
  await year.fill(value.slice(0, 4));
  await year.press('Tab');
  const month = new Date(value + '-01T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short', timeZone: 'UTC', year: 'numeric',
  });
  const choice = picker.getByRole('button', { name: month, exact: true });
  await choice.waitFor();
  await beforeSelect();
  await choice.click();
}

export async function signIn(page, name, iamId) {
  await page.getByRole('button', { name }).click();
  await page.waitForURL(url => url.pathname === '/');
  const response = await page.request.get('/api/user/me');
  assert.equal(response.status(), 200);
  const user = await response.json();
  assert.equal(user.iamId, iamId);
  return user;
}

export async function checkProjection(page, { checkpoint = async () => {}, inspectSaved }) {
  const name = 'Sandbox smoke ' + randomUUID();
  await page.goto('/projections/DEMO000001');
  await page.getByRole('button', { name: 'New plan' }).click();
  await page.getByRole('textbox', { name: 'Plan name' }).fill(name);
  await page.getByRole('checkbox', { name: /Include all sources for Sky Garden/ }).check();
  await page.getByLabel(/^1 person tied to Sky Garden/).waitFor();
  const forecastThrough = page.getByRole('button', { name: /^Forecast through\b/ });
  await pickMonth(page, 'Forecast through', await forecastThrough.getAttribute('data-max-month'),
    () => checkpoint('Plan setup: forecast month picker'));
  await page.getByText(/^Choose an end month from /).waitFor();
  await checkpoint('Plan setup: 36-month forecast');
  const next = page.getByRole('button', { name: 'Continue', exact: true });
  await checkpoint('Plan setup: funding sources');
  await next.click();
  await page.getByRole('button', { name: 'Add a planned hire', exact: true }).waitFor();
  await checkpoint('Plan setup: staffing');
  await page.getByRole('button', { name: 'Add a planned hire', exact: true }).click();
  const appointment = page.getByRole('dialog', { name: 'Add appointment' });
  await appointment.getByRole('textbox', { name: 'Full-time annual salary', exact: true }).waitFor();
  await checkpoint('Plan setup: appointment editor');
  await inspectDatePicker(page, 'Start date', checkpoint, 'Plan setup: appointment start date picker');
  await inspectDatePicker(page, 'End date', checkpoint, 'Plan setup: appointment end date picker');
  await appointment.getByRole('button', { name: 'Cancel' }).click();
  await next.click();
  await page.getByRole('button', { name: 'Add a large expense', exact: true }).waitFor();
  await checkpoint('Plan setup: expenses');
  await page.getByRole('button', { name: 'Add a large expense', exact: true }).click();
  const expense = page.getByRole('dialog', { name: 'Add expense' });
  await expense.getByRole('combobox', { name: /^Category\b/ }).selectOption('07 - Travel');
  const expenseMonth = expense.getByRole('button', { name: /^Expense month\b/ });
  await pickMonth(page, 'Expense month', await expenseMonth.getAttribute('value'),
    () => checkpoint('Plan setup: expense month picker'));
  await checkpoint('Plan setup: expense editor');
  await expense.getByRole('button', { name: 'Cancel' }).click();
  await next.click();
  await page.getByRole('button', { name: /^Create plan/ }).waitFor();
  await checkpoint('Plan setup: review');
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
    assert.equal(saved.content.forecastMonths, 36);
    await page.waitForURL(url => url.pathname === '/projections/DEMO000001/' + saved.id);
    await page.reload();
    await page.getByRole('heading', { name, exact: true }).waitFor();
    const reloaded = await page.request.get('/api/projections/' + saved.id);
    assert.equal(reloaded.status(), 200);
    const plan = await reloaded.json();
    assert.deepEqual(plan.content.fundingSources.map(source => source.projectNumber), ['SP0DEMO101']);
    await inspectSaved(saved);
  } finally {
    // Remove only this run's new plan, using Walter's normal concurrency check.
    const deleted = await page.request.delete('/api/projections/' + saved.id, {
      params: { expectedUpdatedAt: saved.updatedAt },
    });
    assert.equal(deleted.status(), 204);
  }
}
