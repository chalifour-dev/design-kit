import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PNG } from 'pngjs';
import { canonicalJson, run, sha256 } from '../scripts/compare.mjs';

const renderer = { engine: 'test', version: '1' };

/** A solid [w]×[h] PNG, with one pixel at (0,0) set to [dot] when given. */
function png(w, h, rgb, dot) {
  const image = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) image.data.set([...rgb, 255], i * 4);
  if (dot) image.data.set([...dot, 255], 0);
  return PNG.sync.write(image);
}

/** Writes a capture set: {'button/primary/phone-dark': bytes, …}. */
function capture(root, images, { platform = 'web', sha = 'head', manifestRenderer = renderer, tamper } = {}) {
  const scenarios = Object.entries(images).map(([key, bytes]) => {
    const path = `${platform}/${key}.png`;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), bytes);
    const [scenario] = key.split(/\/(?=[^/]+$)/);
    return { id: scenario, platform, path, sha256: sha256(bytes) };
  });
  mkdirSync(join(root, platform), { recursive: true });
  if (tamper) writeFileSync(join(root, `${platform}/${tamper}.png`), png(4, 4, [1, 2, 3]));
  writeFileSync(join(root, platform, 'manifest.json'), JSON.stringify({ platform, renderer: manifestRenderer, sourceSha: sha, scenarios }));
}

function fixture(base, head, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'visual-'));
  capture(join(dir, 'base'), base, { sha: 'base', ...options.base });
  capture(join(dir, 'head'), head, { sha: 'head', ...options.head });
  return { dir, args: { base: join(dir, 'base'), head: join(dir, 'head'), out: join(dir, 'out'), 'base-sha': 'base', 'head-sha': 'head', ...options.args } };
}

const black = png(4, 4, [0, 0, 0]);
const byId = (report) => Object.fromEntries(report.scenarios.map((s) => [s.id, s]));

test('an unchanged run reports no changes and passes', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': png(4, 4, [0, 0, 0]) });
  t.after(() => rmSync(dir, { recursive: true }));
  const report = await run(args);
  assert.equal(report.gate, 'pass');
  assert.equal(byId(report)['web/a/x/phone-dark'].status, 'unchanged');
  assert.equal(existsSync(join(args.out, 'web/a/x/phone-dark/diff.png')), false);
});

test('one changed pixel is a change, counted exactly, with a diff image', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': png(4, 4, [0, 0, 0], [255, 255, 255]) });
  t.after(() => rmSync(dir, { recursive: true }));
  const report = await run(args);
  const row = byId(report)['web/a/x/phone-dark'];
  assert.equal(report.gate, 'pending-approval');
  assert.equal(row.status, 'changed');
  assert.equal(row.changedPixels, 1);
  assert.equal(row.totalPixels, 16);
  assert.equal(row.changedPercent, 6.25);
  assert.equal(row.diffHash, sha256(readFileSync(join(args.out, row.diff))));
});

test('a different size is a change even where pixels overlap', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': png(4, 5, [0, 0, 0]) });
  t.after(() => rmSync(dir, { recursive: true }));
  const row = byId(await run(args))['web/a/x/phone-dark'];
  assert.equal(row.status, 'changed');
  assert.deepEqual(row.resized, { before: [4, 4], after: [4, 5] });
  assert.equal(row.totalPixels, 20);
});

test('added and removed scenarios are explicit', async (t) => {
  const { dir, args } = fixture({ 'a/old/phone-dark': black }, { 'a/new/phone-dark': black });
  t.after(() => rmSync(dir, { recursive: true }));
  const rows = byId(await run(args));
  assert.equal(rows['web/a/old/phone-dark'].status, 'removed');
  assert.equal(rows['web/a/old/phone-dark'].afterHash, null);
  assert.equal(rows['web/a/new/phone-dark'].status, 'added');
  assert.equal(rows['web/a/new/phone-dark'].beforeHash, null);
});

test('a missing head manifest fails closed', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, {}, { args: { platforms: 'web,flutter' } });
  t.after(() => rmSync(dir, { recursive: true }));
  const report = await run(args);
  assert.equal(report.gate, 'fail');
  assert.equal(report.coverage.complete, false);
  assert.match(report.coverage.issues.join('\n'), /head: flutter capture has no manifest/);
});

test('with --no-base every head scenario is added, and an empty base is not an error', async (t) => {
  const { dir, args } = fixture({}, { 'a/x/phone-dark': black }, { args: { 'no-base': 'true' } });
  t.after(() => rmSync(dir, { recursive: true }));
  rmSync(args.base, { recursive: true });
  const report = await run(args);
  assert.deepEqual(report.coverage.issues, []);
  assert.equal(byId(report)['web/a/x/phone-dark'].status, 'added');
  assert.notEqual(report.gate, 'fail');
});

test('an image that does not match its manifest hash is an error', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': black }, { head: { tamper: 'a/x/phone-dark' } });
  t.after(() => rmSync(dir, { recursive: true }));
  const report = await run(args);
  assert.equal(report.gate, 'fail');
  assert.match(byId(report)['web/a/x/phone-dark'].error, /does not match its manifest hash/);
});

test('different renderers are not comparable', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': black }, { head: { manifestRenderer: { engine: 'test', version: '2' } } });
  t.after(() => rmSync(dir, { recursive: true }));
  const report = await run(args);
  assert.equal(report.gate, 'fail');
  assert.match(report.coverage.issues[0], /different renderers/);
});

test('a head captured from another commit fails closed', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': black }, { args: { 'head-sha': 'other' } });
  t.after(() => rmSync(dir, { recursive: true }));
  assert.equal((await run(args)).gate, 'fail');
});

test('the report has the agreed shape and verifiable digests', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': png(4, 4, [9, 9, 9]) }, { args: { pr: '7', 'merge-sha': 'merge', 'policy-digest': 'p' } });
  t.after(() => rmSync(dir, { recursive: true }));
  await run(args);
  const json = readFileSync(join(args.out, 'report.json'), 'utf8');
  const report = JSON.parse(json);
  for (const key of ['pr', 'baseSha', 'headSha', 'mergeCandidateSha', 'policyDigest', 'rendererDigest', 'scenarios', 'coverage', 'lint', 'artifactDigest']) assert.ok(key in report, key);
  assert.deepEqual([report.pr, report.baseSha, report.headSha, report.mergeCandidateSha], ['7', 'base', 'head', 'merge']);
  for (const key of ['id', 'status', 'changedPixels', 'totalPixels', 'beforeHash', 'afterHash', 'diffHash']) assert.ok(key in report.scenarios[0], key);
  assert.equal(readFileSync(join(args.out, 'report.json.sha256'), 'utf8'), `${sha256(json)}  report.json\n`);
  assert.equal(report.rendererDigest, sha256(canonicalJson({ web: renderer })));
  assert.match(readFileSync(join(args.out, 'index.html'), 'utf8'), /Visual changes need approval/);
});

test('changes are listed before unchanged scenarios', async (t) => {
  const { dir, args } = fixture({ 'a/a/phone-dark': black, 'a/b/phone-dark': black }, { 'a/a/phone-dark': black, 'a/b/phone-dark': png(4, 4, [9, 9, 9]) });
  t.after(() => rmSync(dir, { recursive: true }));
  const report = await run(args);
  assert.deepEqual(report.scenarios.map((s) => s.status), ['changed', 'unchanged']);
});

test('the same inputs give the same artifact digest', async (t) => {
  const { dir, args } = fixture({ 'a/x/phone-dark': black }, { 'a/x/phone-dark': png(4, 4, [9, 9, 9]) });
  t.after(() => rmSync(dir, { recursive: true }));
  const first = (await run(args)).artifactDigest;
  assert.equal((await run(args)).artifactDigest, first);
});
