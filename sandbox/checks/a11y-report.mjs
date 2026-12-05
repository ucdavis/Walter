import { evidenceHtml } from './a11y-evidence.mjs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function writeReport(report, dir) {
  const rules = new Map();
  for (const state of report.states) {
    for (const rule of state.violations) {
      if (!rules.has(rule.id)) rules.set(rule.id, { rule, states: [], occurrences: 0 });
      const entry = rules.get(rule.id);
      entry.states.push(state.state);
      entry.occurrences += rule.nodes.length;
    }
  }
  const summary = [
    '# Walter project manager accessibility scan', '',
    report.startedAt + ' | ' + report.baseURL + ' | axe ' + report.axeVersion,
    '',
    report.states.length + ' states scanned. ' + rules.size + ' distinct violated rules. ' +
      report.errors.length + ' scan errors.',
    '',
    'Target: WCAG 2.1 Level AA. Counts describe automated checks on the rendered states. ' +
      'See results.json for selectors, HTML, failure details and items that axe flagged for human review.',
    '', 'Download and extract the pm-accessibility artifact, then open screenshots.html to see each finding.',
    '', '## Violations', '',
  ];
  if (!rules.size) summary.push('No automated violations found in the scanned states.', '');
  for (const { rule, states, occurrences } of rules.values()) {
    summary.push('- [' + rule.id + '](' + rule.helpUrl + ') (' + rule.impact + ') · ' +
      states.length + ' affected states · ' + occurrences + ' element occurrences');
  }
  summary.push('', '## States', '', '| State | Violated rules | Rules needing review |', '| --- | --- | --- |');
  for (const state of report.states) {
    summary.push('| ' + state.state + ' | ' + (state.violations.map(rule => rule.id).join(', ') || '0') +
      ' | ' + (state.needsReview.map(rule => rule.id).join(', ') || '0') + ' |');
  }
  for (const state of report.states.filter(state => state.violations.length)) {
    const url = new URL(state.url);
    summary.push('', '<details>', '<summary>' + state.state + '</summary>', '',
      '`' + url.pathname + url.search + '` · ' + state.viewport.width + ' × ' + state.viewport.height, '');
    for (const rule of state.violations) {
      const node = rule.nodes[0];
      summary.push('**' + rule.help + '** · [' + rule.id + '](' + rule.helpUrl + ') · ' +
        rule.nodes.length + ' affected element(s)', '', '~~~text', ...node.target,
        node.failureSummary, '~~~', '');
    }
    summary.push('</details>');
  }
  if (report.unvisitedPaths.length) {
    summary.push('', '## Linked paths outside this run', '',
      'Review these same-origin paths for new coverage. Query parameters and fragments are grouped by path.', '',
      ...report.unvisitedPaths.map(path => '- ' + path));
  }
  for (const error of report.errors) {
    summary.push('', '## Scan error: ' + error.journey, '', '~~~', error.message, '~~~');
  }
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'summary.md'), summary.join('\n') + '\n');
  await writeFile(join(dir, 'screenshots.html'), evidenceHtml(report));
  await writeFile(join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
}
