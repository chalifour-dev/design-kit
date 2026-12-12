#!/usr/bin/env node
// Prints a Markdown summary of a report.json for a CI job summary. A missing
// report (the comparison crashed) prints that instead.

import { existsSync, readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.log('### Visual\n\nNo report: the comparison did not run to the end. See the job log.');
  process.exit(0);
}
const report = JSON.parse(readFileSync(file, 'utf8'));
const verdict = { pass: 'No visual changes', 'pending-approval': 'Visual changes need approval', fail: 'Comparison failed' }[report.gate];
const s = report.summary;
const lines = [`### Visual: ${verdict}`, '', `${s.changed} changed · ${s.added} added · ${s.removed} removed · ${s.unchanged} unchanged · ${s.error} errors`, ''];
for (const issue of report.coverage.issues) lines.push(`- ⚠️ ${issue}`);
const shown = report.scenarios.filter((r) => r.status !== 'unchanged');
if (shown.length) {
  lines.push('', '| Scenario | Surface | Status | Changed pixels |', '|---|---|---|---|');
  for (const r of shown) {
    const detail = r.status === 'error' ? r.error : `${r.changedPixels} (${r.changedPercent}%)`;
    lines.push(`| \`${r.platform}/${r.scenario}\` | ${r.surface} · ${r.theme} | ${r.status} | ${detail.replaceAll('|', '\\|')} |`);
  }
}
lines.push('', 'Open the `visual-report` artifact\'s `index.html` to review the images. Artifacts digest: `' + report.artifactDigest + '`.');
console.log(lines.join('\n'));
