import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render, verdict, violations, visualRequired } from '../scripts/comment.mjs';

const affected = (paths, visual = false) => ({
  base: 'b'.repeat(40),
  head: 'h'.repeat(40),
  files: paths.map((path) => ({ path })),
  components: [],
  scenarios: [],
  unmappedPaths: [],
  visualRequired: visual,
});
const report = (scenarios) => ({
  gate: 'pending-approval',
  summary: { changed: 0, added: 0, removed: 0, unchanged: 0, error: 0, ...Object.fromEntries(['changed', 'added', 'removed'].map((s) => [s, scenarios.filter((r) => r.status === s).length])) },
  coverage: { complete: true, issues: [] },
  artifactDigest: 'd',
  scenarios,
});

test('a policy change needs a capture even when no UI changed', () => {
  assert.equal(visualRequired(affected(['README.md'])), false);
  // The example's scenario lists, its config and CI decide what passes.
  assert.equal(visualRequired(affected(['web/visual/screens.mjs'])), true);
  assert.equal(visualRequired(affected(['flutter/test/visual/visual_scenarios_test.dart'])), true);
  assert.equal(visualRequired(affected(['design.config.json'])), true);
  assert.equal(visualRequired(affected(['.github/workflows/gate.yml'])), true);
  assert.equal(visualRequired(affected(['flutter/lib/main.dart'], true)), true);
});

test('a UI change without a report fails, whatever the checks say', () => {
  assert.equal(verdict({ affected: affected(['apps/web/src/x.astro'], true), gate: 'success', report: null }).state, 'failure');
  assert.equal(verdict({ affected: affected(['README.md']), gate: 'success', report: null }).overall, 'pass');
  assert.equal(verdict({ affected: affected([], true), gate: 'success', report: { ...report([]), gate: 'fail' } }).state, 'failure');
  assert.equal(verdict({ affected: affected([], true), gate: 'failure', report: report([]) }).overall, 'fail');
});

test('violations carry repository paths and lines from each lint log', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lint-'));
  try {
    writeFileSync(join(dir, 'flutter-analyze.log'), "Analyzing flutter...\n   info • Unused import • lib/main.dart:3:8 • unused_import\n");
    writeFileSync(join(dir, 'web-lint.log'), '\u001b[36msrc/pages/index.astro\u001b[0m:12:3 - error ts(2304): Cannot find name.\n');
    writeFileSync(join(dir, 'design-check.log'), 'flutter/lib/a.dart:9: Button is passed color.\n');
    const found = violations(dir).map((v) => `${v.path}:${v.line}`).sort();
    assert.deepEqual(found, ['flutter/lib/a.dart:9', 'flutter/lib/main.dart:3', 'web/src/pages/index.astro:12']);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('the comment calls out policy changes, removed scenarios and links each image', () => {
  const r = report([
    { id: 'web/button/primary/phone-dark', status: 'changed', changedPercent: 1.5, before: 'web/button/primary/phone-dark/before.png', after: 'web/button/primary/phone-dark/after.png', diff: 'web/button/primary/phone-dark/diff.png' },
    { id: 'flutter/old/specimen-light', status: 'removed', before: 'flutter/old/specimen-light/before.png', after: null, diff: null },
  ]);
  const { markdown } = render({
    affected: affected(['analysis_options.yaml'], true), gate: 'success', report: r, reportUrl: 'https://r/1/h', runUrl: 'https://run', repo: 'o/r',
    lint: [{ path: 'apps/web/src/a.astro', line: 4, message: 'bad' }],
  });
  assert.match(markdown, /^<!-- design-gate -->/);
  assert.match(markdown, /Policy or configuration changes \(1\)[\s\S]*analysis_options\.yaml/);
  assert.match(markdown, /Removed scenarios \(1\)[\s\S]*flutter\/old\/specimen-light/);
  assert.match(markdown, /\[`apps\/web\/src\/a\.astro:4`\]\(https:\/\/github\.com\/o\/r\/blob\/h+\/apps\/web\/src\/a\.astro#L4\)/);
  assert.match(markdown, /<img src="https:\/\/r\/1\/h\/web\/button\/primary\/phone-dark\/diff\.png"/);
  assert.match(markdown, /\[full visual report\]\(https:\/\/r\/1\/h\/index\.html\)/);
});

test('the comment shows every changed scenario, each image linking to its full size, within GitHub\'s limit', () => {
  const changed = (n) => Array.from({ length: n }, (_, i) => ({ id: `flutter/screen/s${i}/phone-dark`, status: 'changed', changedPercent: 1, before: `flutter/screen/s${i}/phone-dark/before.png`, after: `flutter/screen/s${i}/phone-dark/after.png`, diff: `flutter/screen/s${i}/phone-dark/diff.png` }));
  const args = { affected: affected([], true), gate: 'success', reportUrl: 'https://r/1/h', runUrl: 'https://run', repo: 'o/r', lint: [] };

  const few = render({ ...args, report: report(changed(25)) }).markdown;
  assert.match(few, /flutter\/screen\/s24\/phone-dark/);
  assert.doesNotMatch(few, /more in the full report/);
  assert.match(few, /<a href="https:\/\/r\/1\/h\/flutter\/screen\/s0\/phone-dark\/after\.png"><img src="https:\/\/r\/1\/h\/flutter\/screen\/s0\/phone-dark\/after\.png"/);

  const many = render({ ...args, report: report(changed(500)) }).markdown;
  assert.ok(many.length <= 65536, `${many.length} characters`);
  assert.match(many, /…and \d+ more in the full report/);
});

test('a report kept as an artifact is linked for download, with no inline images', () => {
  const r = report([{ id: 'web/button/primary/phone-dark', status: 'changed', changedPercent: 1, before: 'a.png', after: 'b.png', diff: 'c.png' }]);
  const { markdown } = render({
    affected: affected([], true), gate: 'success', report: r, reportArtifact: 'https://github.com/o/r/actions/runs/1/artifacts/2', runUrl: 'https://run', repo: 'o/r', lint: [],
  });
  assert.match(markdown, /\[visual report \(download, open index\.html\)\]\(https:\/\/github\.com\/o\/r\/actions\/runs\/1\/artifacts\/2\)/);
  assert.doesNotMatch(markdown, /<img/);
});
