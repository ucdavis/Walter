import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const catalog = process.env.CHAT_REPLAY_FILE || new URL('./supply-chain-chat.json', import.meta.url);
const cases = JSON.parse(await readFile(catalog, 'utf8'));
const ids = process.argv.slice(2);
const scenarios = ids.length ? ids.map(id => {
  const scenario = cases.find(item => item.id === id);
  if (!scenario) throw new Error('Unknown scenario ' + id + '. Choose from ' + cases.map(item => item.id).join(', '));
  return scenario;
}) : cases.filter(item => item.mode === 'gate');
const baseURL = process.env.SANDBOX_URL || 'http://localhost:5286';
const expectedEffort = process.env.CHAT_EXPECT_EFFORT;
const timeout = 120_000;

function expectAnswer(answer, expectation = {}) {
  const problems = [];
  // Ignore number grouping, casing and whitespace differences between tables and prose.
  const normalized = answer.replace(/(?<=\d),(?=\d{3}\b)/g, '').replace(/\s+/g, ' ');
  function matches(pattern) {
    // Numeric expectations match a whole value. Allow currency to omit a trailing zero.
    if (/^\d+(\.\d+)?$/.test(pattern)) {
      for (const match of normalized.matchAll(/(?<![\d.])-?\d+(?:\.\d+)?/g)) {
        if (Number(match[0]) === Number(pattern)) return match;
      }
      return null;
    }
    return new RegExp(pattern, 'iu').exec(normalized);
  }
  for (const pattern of expectation.all || []) {
    if (!matches(pattern)) problems.push('missing ' + pattern);
  }
  for (const pattern of expectation.none || []) {
    if (matches(pattern)) problems.push('unexpected ' + pattern);
  }
  let position = -1;
  for (const pattern of expectation.order || []) {
    const match = matches(pattern);
    if (!match || match.index <= position) problems.push('missing or out of order ' + pattern);
    if (match) position = match.index;
  }
  return problems;
}

class ReplayFailure extends Error {}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const endpoints = new Set(['session', 'suppliers', 'summary', 'lines', 'lines/search', 'matched-categories',
  'item-suppliers', 'calculate', 'product-supplier', 'supplier-analysis', 'supplier-evidence', 'product-evidence']);

const failureKinds = new Set(['timeout', 'network', 'upstream_http', 'invalid_protocol']);

function sessionDetails(problem) {
  // Copy only Walter's diagnostic fields. Other ProblemDetails fields can contain request data.
  const details = [];
  const { traceId, failureKind, upstreamStatus } = problem ?? {};
  if (typeof traceId === 'string' && /^(?:[0-9a-f]{2}-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}|[0-9a-f]{32})$/i.test(traceId)) {
    details.push('traceId=' + traceId);
  }
  if (failureKinds.has(failureKind)) details.push('failureKind=' + failureKind);
  if (Number.isInteger(upstreamStatus) && upstreamStatus >= 100 && upstreamStatus <= 599) {
    details.push('upstreamStatus=' + upstreamStatus);
  }
  return details;
}

function trackTraffic(page) {
  const pending = new Map();
  let events = [];
  let failures = [];
  let sessionId;
  let runId;
  let sessionProblem;
  let changed = Date.now();
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    const chat = /\/v1\/sessions\/([^/]+)\/chat$/.exec(pathname);
    const endpoint = pathname.replace(/^\/api\/supply-chain\//, '');
    const label = chat ? 'chat' : endpoints.has(endpoint) ? endpoint : undefined;
    if (!label || request.method() === 'OPTIONS') return;
    if (chat) {
      sessionId = uuid.test(chat[1]) ? chat[1] : undefined;
      runId = undefined;
      try {
        // The TanStack RunAgentInput places runId at the top level with the messages.
        const id = request.postDataJSON()?.runId;
        if (typeof id === 'string' && (/^run-\d{13}-[a-z0-9]{1,6}$/.test(id) || uuid.test(id))) runId = id;
      } catch { /* A malformed request still contributes network timing and status. */ }
    }
    pending.set(request, { label });
    changed = Date.now();
  });
  page.on('response', response => {
    const event = pending.get(response.request());
    if (!event) return;
    event.status = response.status();
    if (event.label === 'session' && event.status >= 400) {
      sessionProblem = response.json().then(sessionDetails).catch(() => []);
    }
  });
  function finish(request, failed) {
    const event = pending.get(request);
    if (!event) return;
    const { label, status } = event;
    const http = status ? ' HTTP ' + status : '';
    let description = label + http;
    let failure = status >= 400;
    if (failed) {
      const reason = request.failure()?.errorText;
      if (reason === 'net::ERR_ABORTED') {
        // Chromium also reports aborts when a consumer intentionally closes an SSE response.
        description += ' canceled';
      } else {
        description += status ? ' stream/body read failed' : ' network request failed before headers';
        failure = true;
      }
    }
    events.push(description);
    if (failure) failures.push(description);
    pending.delete(request);
    changed = Date.now();
  }
  page.on('requestfinished', request => finish(request, false));
  page.on('requestfailed', request => finish(request, true));
  return {
    reset() { events = []; failures = []; sessionProblem = undefined; runId = undefined; changed = Date.now(); },
    failures() { return failures; },
    lastActivity() { return changed; },
    quiet() { return !pending.size && Date.now() - changed >= 1500; },
    async diagnostics() {
      const utc = new Date().toISOString();
      const details = sessionProblem ? await Promise.race([sessionProblem, delay(1000, [])]) : [];
      const requests = [...events, ...[...pending.values()].map(({label, status}) =>
        label + (status ? ' HTTP ' + status : '') + ' pending')];
      return [utc, sessionId && 'sessionId=' + sessionId, runId && 'runId=' + runId, ...details,
        'Requests: ' + (requests.join(', ') || 'no chat or supply-chain requests')].filter(Boolean).join(' | ');
    },
  };
}

async function settle(page, traffic, minimumAnswers) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const state = await page.evaluate(() => ({
      alert: [...document.querySelectorAll('[role="alert"]')].filter(node => node.checkVisibility())
        .map(node => node.innerText.trim()).filter(Boolean).join(' | '),
      busy: Boolean(document.querySelector('[data-caes-ai-slot="stop"]'))
        || document.querySelector('[data-caes-ai-slot="composer-input"]')?.disabled,
      answers: document.querySelectorAll('[data-role="assistant"]').length,
    }));
    if (traffic.failures().length) throw new ReplayFailure('Delivery failure: ' + traffic.failures().join(', '));
    if (state.alert) {
      const stream = /stream|network|failed to fetch|load failed|connection/i.test(state.alert);
      throw new ReplayFailure(stream ? 'Delivery failure: application reported a stream or network error.' : 'Application reported an alert.');
    }
    if (state.answers >= minimumAnswers && !state.busy && traffic.quiet()) return;
    await delay(200);
  }
  throw new ReplayFailure('Delivery timeout waiting for the assistant and its tool requests.');
}

async function replay(browser, scenario) {
  const page = await browser.newPage({ baseURL });
  page.setDefaultTimeout(25_000);
  const errors = [];
  const traffic = trackTraffic(page);
  if (scenario.review) console.log('Manual review: ' + scenario.review);
  let browserError = false;
  page.on('pageerror', () => { browserError = true; });
  const answers = page.locator('[data-role="assistant"]');
  const composer = page.locator('[data-caes-ai-slot="composer-input"]');
  try {
    await page.goto('/supply-chain');
    const [session] = await Promise.all([
      page.waitForResponse(response =>
        new URL(response.url()).pathname === '/api/supply-chain/session', { timeout }
      ),
      page.getByRole('button', { name: /Taylor Sample/ }).click(),
    ]);
    if (!session.ok()) throw new ReplayFailure('Delivery failure: session HTTP ' + session.status());
    if (expectedEffort) {
      const { modelPolicy } = await session.json();
      console.log('Session model ' + modelPolicy.model + ', reasoning ' + modelPolicy.defaultReasoningEffort);
      if (modelPolicy.defaultReasoningEffort !== expectedEffort) throw new ReplayFailure('Session reasoning setting differs from CHAT_EXPECT_EFFORT.');
    }
    await composer.waitFor();
    await settle(page, traffic, 0);
    for (const step of scenario.steps) {
      console.log('\n' + scenario.id + ' > ' + (step.ask || 'Click ' + step.click));
      traffic.reset();
      const previousAnswerCount = await answers.count();
      const started = Date.now();
      if (step.click) {
        await answers.last().getByRole('button', { name: new RegExp(step.click, 'i') }).first().click();
        if (step.waitForButton) {
          await page.getByRole('button', { name: new RegExp(step.waitForButton, 'i') }).first().waitFor();
        }
        if (step.waitForRegion) {
          await page.getByRole('region', { name: step.waitForRegion, exact: true }).last()
            .getByRole('row').nth(1).waitFor();
        }
      } else {
        await composer.fill(step.ask);
        await page.locator('[data-caes-ai-slot="send"]').click();
      }
      // Tool calls can start another model stream after the first one finishes.
      await settle(page, traffic, previousAnswerCount + (step.ask ? 1 : 0));
      // Some turns display a result card and a second assistant message after it.
      const currentTurn = step.click ? [answers.last()] : (await answers.all()).slice(previousAnswerCount);
      const answer = (await Promise.all(currentTurn.map(message => message.innerText()))).join('\n');
      if (expectedEffort && step.ask) {
        console.log('Answer time ' + ((traffic.lastActivity() - started) / 1000).toFixed(1) + ' s');
      }
      console.log(answer);
      if (browserError) throw new ReplayFailure('Browser application error.');
      const issues = expectAnswer(answer, step.expect);
      for (const message of currentTurn) {
        const incomplete = message.locator('.supply-chat-step span').filter({ hasText: /^(Stopped|Failed)$/ });
        if (await incomplete.count()) issues.push('unfinished tool call');
      }
      if (issues.length) console.error(await traffic.diagnostics());
      errors.push(...issues.map(issue => (step.ask || step.click) + ': ' + issue));
    }
  } catch (error) {
    // Browser errors, alerts and response bodies may include purchase text or a signed URL.
    errors.push(error instanceof ReplayFailure ? error.message : traffic.failures().length ? 'Delivery failure.' : 'Browser interaction or response read failed.',
      await traffic.diagnostics());
  } finally {
    await page.close();
  }
  if (errors.length) {
    console.error('FAIL ' + scenario.id + '\n' + errors.join('\n'));
    process.exitCode = 1;
  } else {
    console.log((scenario.review ? 'AUTOMATED CHECKS PASSED ' : 'PASS ') + scenario.id);
  }
}

const browser = await chromium.launch();
try {
  for (const scenario of scenarios) await replay(browser, scenario);
} finally {
  await browser.close();
}
