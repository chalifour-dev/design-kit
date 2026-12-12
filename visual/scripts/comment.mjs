#!/usr/bin/env node
// The pull request gate's decisions and its comment.
//
//   comment.mjs --visual-required <affected.json>
//     Prints `true` when the change needs a visual capture: `design affected`
//     says so, or the change touches policy or comparison code.
//
//   comment.mjs --affected <affected.json> --gate <conclusion> --run-url <url>
//               --repo <owner/name> [--report <report.json>] [--report-url <dir url>]
//               [--report-artifact <artifact url>]
//               [--logs <dir>] [--out <state.json>]
//     Prints the Markdown of the pull request comment. With --out, also writes
//     `{ state, description }` for the `visual-report` commit status.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConfig } from '../../cli/lib/config.mjs';

const config = loadConfig();
const escape = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const dirOf = (file) => file.slice(0, file.lastIndexOf('/') + 1);

/** The hidden marker that identifies the gate's comment on a pull request. */
export const MARKER = '<!-- design-gate -->';

/**
 * Files that decide what passes: CI, the comparison and capture harnesses,
 * the design-system rules and checks, lint configuration and accessibility
 * exceptions. A change to one is called out even when no screenshot changed.
 */
const POLICY = [
  /^\.github\//,
  /^design\.config\.json$/,
  ...(config.kit ? [
    new RegExp(`^${escape(config.kit)}/(visual|cli|contracts/(scripts|schema)|tokens/scripts)/`),
    new RegExp(`^${escape(config.kit)}/RULES\\.md$`),
  ] : []),
  // Each platform's scenario list and the harness files beside it.
  ...config.platformNames.map((p) => new RegExp(`^${escape(dirOf(config.platforms[p].scenarios))}`)),
  /(^|\/)(analysis_options\.yaml|eslint\.config\.[cm]?js|\.stylelintrc[^/]*|stylelint\.config\.[cm]?js)$/,
  /^package\.json$/,
  /^pnpm-workspace\.yaml$/,
  /^\.node-version$/,
];

/** Paths of the changed files that are policy or configuration. */
export function policyFiles(affected) {
  return affected.files.map((f) => f.path).filter((p) => POLICY.some((r) => r.test(p)));
}

/** Whether the change needs a visual capture. */
export function visualRequired(affected) {
  return affected.visualRequired || policyFiles(affected).length > 0;
}

/**
 * Lint logs, by file name, and the directory their paths are relative to.
 * Each check job uploads its log under this name.
 */
const LOGS = {
  'design-check.log': '',
  ...(config.platforms.web ? { 'web-lint.log': `${config.platforms.web.project}/` } : {}),
  ...(config.platforms.flutter ? { 'flutter-analyze.log': `${config.platforms.flutter.project}/` } : {}),
};
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g');
const LOCATION = /((?:[\w@.-]+\/)*[\w@.-]+\.(?:dart|astro|ts|tsx|js|mjs|json|css|yaml)):(\d+)/;

/** The `file:line` findings in the lint logs under [dir], with their messages. */
export function violations(dir) {
  const found = [];
  if (!dir || !existsSync(dir)) return found;
  for (const name of readdirSync(dir)) {
    if (!(name in LOGS)) continue;
    const text = readFileSync(join(dir, name), 'utf8').replace(ANSI, '');
    for (const raw of text.split('\n')) {
      const m = raw.match(LOCATION);
      if (!m) continue;
      const path = m[1].startsWith(LOGS[name]) ? m[1] : LOGS[name] + m[1];
      found.push({ path, line: Number(m[2]), message: raw.trim().replace(/\s+/g, ' ').slice(0, 200) });
    }
  }
  return found;
}

/** The overall verdict and the `visual-report` commit status. */
export function verdict({ affected, gate, report }) {
  const required = visualRequired(affected);
  if (required && !report) return { overall: 'fail', state: 'failure', description: 'UI change without a visual comparison' };
  if (report?.gate === 'fail') return { overall: 'fail', state: 'failure', description: 'The visual comparison failed' };
  const changes = report ? report.summary.changed + report.summary.added + report.summary.removed : 0;
  if (gate !== 'success') return { overall: 'fail', state: 'success', description: describe(changes, required) };
  return { overall: changes ? 'review' : 'pass', state: 'success', description: describe(changes, required) };
}

/** The `visual-report` description when the comparison passed. */
function describe(changes, required) {
  if (changes) return `${changes} visual change${changes === 1 ? '' : 's'} to review`;
  return required ? 'No visual changes' : 'No UI change';
}

/** GitHub's limit on a comment body, and the share of it the scenario images may fill. */
const MAX_COMMENT = 65536;
const COMMENT_LIMIT = MAX_COMMENT - 500;

const md = (s) => String(s).replaceAll('|', '\\|').replaceAll('<', '&lt;');

/** The pull request comment. */
export function render({ affected, gate, report, reportUrl, reportArtifact, runUrl, repo, lint }) {
  const v = verdict({ affected, gate, report });
  const title = { pass: '✅ Ready to merge', review: '👀 Ready to merge after you review the visual changes', fail: '❌ Not ready to merge' }[v.overall];
  const short = (sha) => (sha ? `\`${sha.slice(0, 7)}\`` : '–');
  const blob = (path, line) => `https://github.com/${repo}/blob/${affected.head}/${path}${line ? `#L${line}` : ''}`;
  const out = [MARKER, `## ${title}`, ''];
  out.push(`Head ${short(affected.head)} · base ${short(affected.base)} · checks: **${gate}** ([run](${runUrl}))` + (report && reportUrl ? ` · [full visual report](${reportUrl}/index.html)` : '')
    + (report && !reportUrl && reportArtifact ? ` · [visual report (download, open index.html)](${reportArtifact})` : ''));
  out.push('', `**Visual:** ${v.description}.`);

  const policy = policyFiles(affected);
  if (policy.length) {
    out.push('', `### ⚠️ Policy or configuration changes (${policy.length})`, '', 'These decide what passes. Read them before you merge.', '');
    for (const p of policy) out.push(`- [\`${p}\`](${blob(p)})`);
  }
  const removed = report?.scenarios.filter((r) => r.status === 'removed') ?? [];
  if (removed.length) {
    out.push('', `### ⚠️ Removed scenarios (${removed.length})`, '');
    for (const r of removed) out.push(`- \`${r.id}\``);
  }
  for (const issue of report?.coverage.issues ?? []) out.push(`- ❌ ${md(issue)}`);

  out.push('', `### Violations (${lint.length})`, '');
  if (!lint.length) out.push('None.');
  for (const f of lint.slice(0, 30)) out.push(`- [\`${f.path}:${f.line}\`](${blob(f.path, f.line)}) ${md(f.message)}`);
  if (lint.length > 30) out.push(`- …and ${lint.length - 30} more in the run's logs.`);

  out.push('', '### Affected', '');
  out.push(`- Components: ${affected.components.length ? affected.components.map((c) => `\`${c}\``).join(', ') : 'none'}`);
  out.push(`- Scenarios: ${affected.scenarios.length ? affected.scenarios.map((s) => `\`${s.id}\``).join(', ') : 'none'}`);
  if (affected.unmappedPaths.length) out.push(`- UI files no contract names (the whole platform is captured): ${affected.unmappedPaths.length}`);

  if (report) {
    const s = report.summary;
    out.push('', `### Visual changes`, '', `${s.changed} changed · ${s.added} added · ${s.removed} removed · ${s.unchanged} unchanged · ${s.error} errors`);
    const shown = report.scenarios.filter((r) => r.status !== 'unchanged');
    // Each thumbnail links to the full-size image, which the GitHub app opens full screen.
    const img = (path, alt) => (path && reportUrl ? `<a href="${reportUrl}/${path}"><img src="${reportUrl}/${path}" alt="${alt}" width="240"></a>` : '–');
    const footer = `<sub>Compared by the default branch's code. Artifacts digest \`${report.artifactDigest}\` · report \`${report.reportSha256 ?? '–'}\`</sub>`;
    let length = out.join('\n').length + footer.length;
    for (const [i, r] of shown.entries()) {
      let detail = r.status;
      if (r.status === 'error') detail = md(r.error);
      if (r.status === 'changed') detail = `${r.changedPercent}% of pixels`;
      const block = ['', `**\`${r.id}\`** — ${detail}`, '', '| Before | After | Diff |', '|---|---|---|', `| ${img(r.before, `${r.id} before`)} | ${img(r.after, `${r.id} after`)} | ${img(r.diff, `${r.id} diff`)} |`];
      length += block.join('\n').length + 1;
      if (length > COMMENT_LIMIT) {
        out.push('', `…and ${shown.length - i} more in the full report: GitHub caps a comment at ${MAX_COMMENT} characters.`);
        break;
      }
      out.push(...block);
    }
    out.push('', footer);
  }
  return { markdown: out.join('\n'), status: { state: v.state, description: v.description } };
}

function main() {
  const { values } = parseArgs({
    options: {
      'visual-required': { type: 'string' },
      affected: { type: 'string' },
      gate: { type: 'string' },
      'run-url': { type: 'string' },
      repo: { type: 'string' },
      report: { type: 'string' },
      'report-url': { type: 'string' },
      'report-artifact': { type: 'string' },
      logs: { type: 'string' },
      out: { type: 'string' },
    },
  });
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  if (values['visual-required']) {
    console.log(String(visualRequired(read(values['visual-required']))));
    return;
  }
  const report = values.report && existsSync(values.report) ? read(values.report) : null;
  if (report) report.reportSha256 = readFileSync(`${values.report}.sha256`, 'utf8').split(' ')[0];
  const { markdown, status } = render({
    affected: read(values.affected),
    gate: values.gate,
    report,
    reportUrl: values['report-url'],
    reportArtifact: values['report-artifact'],
    runUrl: values['run-url'],
    repo: values.repo,
    lint: violations(values.logs),
  });
  if (values.out) writeFileSync(values.out, JSON.stringify(status));
  console.log(markdown);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
