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
    '', '## Violations', '',
  ];
  if (!rules.size) summary.push('No automated violations found in the scanned states.', '');
  for (const { rule, states, occurrences } of rules.values()) {
    const example = rule.nodes[0];
    summary.push('### ' + rule.id + ' (' + rule.impact + ')', '',
      rule.help + '. [Rule guidance](' + rule.helpUrl + ')', '',
      'Affected states: ' + states.length + '. Element occurrences: ' + occurrences + '.',
      '', 'First example in ' + states[0] + ':', '', '~~~', ...example.target,
      example.failureSummary, '~~~', '');
  }
  summary.push('## States', '', '| State | Violated rules | Rules needing review |', '| --- | --- | --- |');
  for (const state of report.states) {
    summary.push('| ' + state.state + ' | ' + (state.violations.map(rule => rule.id).join(', ') || '0') +
      ' | ' + (state.needsReview.map(rule => rule.id).join(', ') || '0') + ' |');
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
  await writeFile(join(dir, 'results.json'), JSON.stringify(report, null, 2) + '\n');
}
