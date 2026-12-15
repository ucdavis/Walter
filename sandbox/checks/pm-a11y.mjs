import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { writeReport } from './a11y-report.mjs';
import { chromium } from 'playwright';
import { signIn } from './journeys.mjs';
import { scanPmStates } from './pm-states.mjs';

const require = createRequire(import.meta.url);
const baseURL = process.env.SANDBOX_URL || 'http://localhost:5280';
const tags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const report = {
  startedAt: new Date().toISOString(), baseURL, standard: 'WCAG 2.1 A and AA',
  tags, persona: 'Pat Demo (ProjectManager)', axeVersion: require('axe-core/package.json').version,
  states: [], errors: [],
};
const outputDir = process.env.A11Y_OUTPUT_DIR || fileURLToPath(new URL('./a11y-results/', import.meta.url));
const linkedPaths = new Set();
const normalizePath = path => path.replace(/\/$/, '') || '/';
let browser;
try {
  browser = await chromium.launch();
  report.chromiumVersion = browser.version();
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
  page.setDefaultTimeout(15_000);

  let currentJourney = 'Sign-in';
  page.on('pageerror', error => {
    report.errors.push({ journey: currentJourney, url: page.url(), message: error.message });
  });
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin !== new URL(baseURL).origin) return;
    const apiFailure = currentJourney !== 'Sign-in' && url.pathname.startsWith('/api/') &&
      ['fetch', 'xhr'].includes(response.request().resourceType()) && response.status() >= 400;
    if (apiFailure || response.status() >= 500) {
      report.errors.push({ journey: currentJourney, url: response.url(), message: 'HTTP ' + response.status() });
    }
  });

  async function scan(state) {
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    const result = await page.evaluate(async tags => {
      await document.fonts.ready;
      // Contrast must be measured after dialogs and other finite transitions settle.
      const animations = document.getAnimations().filter(animation =>
        animation.playState === 'running' && animation.effect?.getComputedTiming().endTime !== Infinity);
      await Promise.all(animations.map(animation => animation.finished.catch(() => {})));
      const result = await window.axe.run(document, { runOnly: { type: 'tag', values: tags } });
      const findings = rules => rules.map(({ id, impact, help, helpUrl, tags, nodes, error }) => ({
        id, impact, help, helpUrl, tags, error,
        nodes: nodes.map(({ target, html, failureSummary }) => ({ target, html, failureSummary })),
      }));
      return {
        passedRules: result.passes.length,
        violations: findings(result.violations),
        needsReview: findings(result.incomplete),
      };
    }, tags);
    for (const rule of result.needsReview) {
      if (rule.error) {
        report.errors.push({ journey: state, url: page.url(), ruleId: rule.id, message: rule.id + ': ' + rule.error.message });
      }
    }
    const links = await page.locator('a[href]:visible').evaluateAll(links => links
      .filter(link => link.origin === location.origin)
      .map(link => link.pathname));
    for (const path of links) linkedPaths.add(normalizePath(path));
    report.states.push({ state, url: page.url(), viewport: page.viewportSize(), ...result });
    console.error(state + ': ' + result.violations.length + ' violated rules, ' + result.needsReview.length + ' need review');
    for (const rule of result.violations) {
      console.error('  ' + rule.id + ': ' + rule.help);
      for (const node of rule.nodes) {
        console.error('    ' + node.target.join(' > ') + '\n' + node.failureSummary);
      }
    }
  }

  async function journey(label, run) {
    currentJourney = label;
    try {
      await run();
    } catch (error) {
      report.errors.push({ journey: label, url: page.url(), message: error.message });
      console.error('Incomplete journey: ' + label + '\n' + error.message);
    }
  }

  await page.goto('/login');
  await page.getByRole('button', { name: /Pat Demo/ }).waitFor();
  await scan('Local sign-in chooser');
  const me = await signIn(page, /Pat Demo/, 'DEMO000002');
  assert.ok(me.roles.includes('ProjectManager'));
  await scanPmStates(page, journey, scan);
} catch (error) {
  report.errors.push({ journey: 'Scanner setup or sign-in', message: error.message });
} finally {
  await browser?.close();
  const visited = new Set(report.states.map(state => normalizePath(new URL(state.url).pathname)));
  report.unvisitedPaths = [...linkedPaths].filter(path => !visited.has(path)).sort();
  try {
    await writeReport(report, outputDir);
    console.error('Reports written to ' + outputDir);
  } catch (error) {
    report.errors.push({ journey: 'Write reports', message: error.message });
  }
  for (const error of report.errors) console.error(error.journey + ': ' + error.message);
  if (!process.stdout.isTTY) console.log(JSON.stringify(report, null, 2));
}
if (report.errors.length) process.exitCode = 2;
else if (report.states.some(state => state.violations.length)) process.exitCode = 1;
