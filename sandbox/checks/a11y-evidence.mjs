import { join } from 'node:path';

export async function capturePage(page, dir, name) {
  const screenshot = 'screenshots/' + name + '.png';
  try {
    await page.screenshot({ path: join(dir, screenshot), timeout: 3000 });
    return { screenshot };
  } catch (error) {
    return { screenshotError: error.message.split('\n')[0] };
  }
}

export async function captureFindings(page, dir, stateNumber, result) {
  const rules = [...result.violations, ...result.needsReview];
  if (!rules.length) return {};

  const prefix = 'state-' + stateNumber;
  const context = await capturePage(page, dir, prefix);
  // Playwright scrolls elements into view for screenshots. Restore scrollable
  // containers before the PM journey continues from this state.
  let scrollPositions;
  try {
    scrollPositions = await page.evaluateHandle(() => [...document.querySelectorAll('*')]
      .filter(el => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
      .map(el => ({ el, left: el.scrollLeft, top: el.scrollTop })));
    const captured = new Map();
    for (const rule of rules) {
      for (const node of rule.nodes) {
        const key = JSON.stringify(node.target);
        if (!captured.has(key)) {
          const screenshot = 'screenshots/' + prefix + '-element-' + (captured.size + 1) + '.png';
          try {
            // axe can return nested paths for frames and shadow trees. Use the state
            // image when the path cannot be identified as a single CSS selector.
            if (node.target.length !== 1 || typeof node.target[0] !== 'string') {
              throw new Error('Nested target');
            }
            await page.locator('css=' + node.target[0]).screenshot({ path: join(dir, screenshot), timeout: 1500 });
            captured.set(key, { screenshot });
          } catch (error) {
            captured.set(key, { screenshotError: error.message.split('\n')[0] });
          }
        }
        Object.assign(node, captured.get(key));
      }
    }
    await scrollPositions.evaluate(positions => {
      for (const { el, left, top } of positions) {
        if (el.scrollLeft !== left || el.scrollTop !== top) {
          el.scrollTo({ left, top, behavior: 'instant' });
        }
      }
    });
  } catch (error) {
    console.warn('Screenshot capture or scroll restoration interrupted:', error.message);
  } finally {
    // Navigating or closing the page can also invalidate the handle during disposal.
    await scrollPositions?.dispose().catch(error => console.warn('Scroll handle cleanup:', error.message));
  }
  return context;
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);

function picture(path, label) {
  return '<a href="' + escape(path) + '"><img loading="lazy" src="' + escape(path) +
    '" alt="' + escape(label) + '"></a>';
}

export function evidenceHtml(report) {
  const sections = [];
  for (const state of report.states) {
    const groups = [['Violation', state.violations], ['Needs review', state.needsReview]];
    if (!groups.some(([, rules]) => rules.length)) continue;
    sections.push('<section><h2>' + escape(state.state) + '</h2><p>' + escape(state.url) + '</p>',
      state.screenshot ? '<a href="' + escape(state.screenshot) + '">View state screenshot</a>' :
        '<p>State screenshot unavailable. ' + escape(state.screenshotError) + '</p>');
    for (const [label, rules] of groups) {
      for (const rule of rules) {
        sections.push('<details><summary>' + label + ' · ' + escape(rule.id) + ' · ' +
          rule.nodes.length + ' element(s)</summary><p>' + escape(rule.help) + '</p>');
        for (const node of rule.nodes) {
          sections.push('<article><code>' + escape(JSON.stringify(node.target)) + '</code><pre>' +
            escape(node.failureSummary) + '</pre>', node.screenshot ? picture(node.screenshot, 'Affected element') :
            '<p>Element screenshot unavailable. ' + escape(node.screenshotError) + '</p>', '</article>');
        }
        sections.push('</details>');
      }
    }
    sections.push('</section>');
  }
  for (const error of report.errors) {
    sections.push('<section><h2>Scan error · ' + escape(error.journey) + '</h2><p>' +
      escape(error.url) + '</p><pre>' + escape(error.message) + '</pre>',
      error.screenshot ? picture(error.screenshot, 'Page at scan error') : '', '</section>');
  }
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>PM accessibility screenshots</title><style>body{font:1rem/1.5 system-ui;max-width:72rem;margin:2rem auto;padding:0 1rem}' +
    'img{max-width:100%;max-height:20rem}pre,code{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}article{border-top:1px solid #aaa;padding:1rem 0}</style>' +
    '<h1>PM accessibility screenshots</h1>' + (sections.join('\n') || '<p>No findings or scan errors.</p>') + '</html>';
}
