import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { defaultRoot } from '../lib/cli.mjs';

const DEFAULT_ROOT = defaultRoot();
import { CONFIG, design, tempDir, write } from './helpers.mjs';

// ── visual ─────────────────────────────────────────────────────────────────

/** A shell script that logs its arguments and writes `<out>/<platform>/manifest.json` (out is its last argument) unless told to fail. */
const fakeCapture = (platform) => `#!/bin/sh
echo "${platform} $*" >> "$CALLS"
if [ -n "$FAIL_${platform.toUpperCase()}" ]; then echo "${platform} capture broke" >&2; exit 1; fi
for a; do out="$a"; done
mkdir -p "$out/${platform}"
echo '{"platform":"${platform}","scenarios":[]}' > "$out/${platform}/manifest.json"
`;

/**
 * A root with this repository's design.config.json, a kit (DESIGN_KIT) whose
 * capture scripts are fakes, and a fake `pnpm` on PATH that builds the website.
 */
function visualRoot(t, env = {}) {
  const root = tempDir(t);
  const kit = tempDir(t, 'design-kit-');
  write(root, 'design.config.json', CONFIG);
  write(kit, 'visual/capture/flutter.sh', fakeCapture('flutter'), { executable: true });
  write(kit, 'visual/capture/web.mjs', `import { execFileSync } from 'node:child_process';\nexecFileSync('sh', ['-c', ${JSON.stringify(fakeCapture('web'))}, 'sh', ...process.argv.slice(2)], { stdio: 'inherit' });\n`);
  write(root, 'bin/pnpm', `#!/bin/sh
echo "pnpm $*" >> "$CALLS"
case "$3" in
  build) [ -n "$FAIL_BUILD" ] && exit 1; mkdir -p apps/web/dist; exit 0 ;;
esac
`, { executable: true });
  const saved = { ...process.env };
  Object.assign(process.env, { PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH}`, CALLS: path.join(root, 'calls.log'), DESIGN_KIT: kit }, env);
  t.after(() => { process.env = saved; });
  return root;
}
const calls = (root) => (existsSync(path.join(root, 'calls.log')) ? readFileSync(path.join(root, 'calls.log'), 'utf8').trim().split('\n') : []);

test('visual captures both platforms into the out dir, building the site first', (t) => {
  const root = visualRoot(t);
  const out = path.join(root, 'captures');
  const { exitCode, json } = design('visual', '--root', root, '--out', out, '--json');
  assert.equal(exitCode, 0);
  assert.deepEqual(calls(root), [
    `flutter apps/flutter apps/flutter/test/visual/visual_scenarios_test.dart ${out}`,
    'pnpm --filter web build',
    `web ${out}`,
  ]);
  assert.deepEqual(json.steps.map((s) => s.name), ['flutter', 'web-build', 'web']);
  assert.deepEqual(json.manifests, [path.join(out, 'flutter/manifest.json'), path.join(out, 'web/manifest.json')]);
});

test('visual --platforms web captures only the website, reusing an existing build', (t) => {
  const root = visualRoot(t);
  write(root, 'apps/web/dist/index.html', '');
  const out = path.join(root, 'captures');
  const { exitCode, json } = design('visual', '--root', root, '--out', out, '--platforms', 'web', '--json');
  assert.equal(exitCode, 0);
  assert.deepEqual(json.platforms, ['web']);
  assert.deepEqual(json.steps.map((s) => s.name), ['web']);
});

test('visual --build rebuilds the site even when a build exists', (t) => {
  const root = visualRoot(t);
  write(root, 'apps/web/dist/index.html', '');
  const { json } = design('visual', '--root', root, '--out', path.join(root, 'o'), '--platforms', 'web', '--build', '--json');
  assert.deepEqual(json.steps.map((s) => s.name), ['web-build', 'web']);
});

test('visual fails when a capture fails, and still runs the other platform', (t) => {
  const root = visualRoot(t, { FAIL_FLUTTER: '1' });
  write(root, 'apps/web/dist/index.html', '');
  const { exitCode, json } = design('visual', '--root', root, '--out', path.join(root, 'o'), '--json');
  assert.equal(exitCode, 1);
  assert.deepEqual(json.failed, ['flutter']);
  assert.deepEqual(json.steps.map((s) => [s.name, s.ok]), [['flutter', false], ['web', true]]);
});

test('visual skips the web capture when the site does not build', (t) => {
  const root = visualRoot(t, { FAIL_BUILD: '1' });
  const { exitCode, json } = design('visual', '--root', root, '--out', path.join(root, 'o'), '--platforms', 'web', '--json');
  assert.equal(exitCode, 1);
  assert.deepEqual(json.steps.map((s) => [s.name, s.ok, s.skipped ?? false]), [['web-build', false, false], ['web', false, true]]);
});

test('visual fails when a capture writes no manifest', (t) => {
  const root = visualRoot(t);
  write(process.env.DESIGN_KIT, 'visual/capture/flutter.sh', '#!/bin/sh\nexit 0\n', { executable: true });
  const { exitCode, json } = design('visual', '--root', root, '--out', path.join(root, 'o'), '--platforms', 'flutter', '--json');
  assert.equal(exitCode, 1);
  assert.match(json.steps[0].output, /wrote no flutter\/manifest\.json/);
});

test('visual rejects a missing --out and an unknown platform', (t) => {
  const root = visualRoot(t);
  assert.equal(design('visual', '--root', root).exitCode, 2);
  const { exitCode, stderr } = design('visual', '--root', root, '--out', 'o', '--platforms', 'ios');
  assert.equal(exitCode, 2);
  assert.match(stderr, /--platforms takes a comma-separated list of flutter, web/);
});

// ── report ─────────────────────────────────────────────────────────────────

/** A solid 2×2 RGBA PNG, encoded with the standard library. */
function png(rgb) {
  const chunk = (type, data) => {
    const head = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head, data])));
    return Buffer.concat([len, head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const row = Buffer.from([0, ...rgb, 255, ...rgb, 255]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat([row, row]))), chunk('IEND', Buffer.alloc(0))]);
}

/** Writes base and head capture sets of web PNGs ({'button/primary/phone-dark': bytes}). */
function captures(t, base, head) {
  const dir = tempDir(t);
  for (const [side, images] of [['base', base], ['head', head]]) {
    const scenarios = Object.entries(images).map(([key, bytes]) => {
      const file = `web/${key}.png`;
      mkdirSync(path.dirname(path.join(dir, side, file)), { recursive: true });
      writeFileSync(path.join(dir, side, file), bytes);
      return { id: key.replace(/\/[^/]+$/, ''), platform: 'web', path: file, sha256: createHash('sha256').update(bytes).digest('hex') };
    });
    write(path.join(dir, side), 'web/manifest.json', { platform: 'web', renderer: { engine: 'test', version: '1' }, sourceSha: side, scenarios });
  }
  return { base: path.join(dir, 'base'), head: path.join(dir, 'head'), out: path.join(dir, 'out') };
}

const black = png([0, 0, 0]);

test('report passes when nothing changed', (t) => {
  const dirs = captures(t, { 'button/primary/phone-dark': black }, { 'button/primary/phone-dark': black });
  const { exitCode, json } = design('report', '--root', DEFAULT_ROOT, '--base', dirs.base, '--head', dirs.head, '--out', dirs.out, '--json');
  assert.equal(exitCode, 0, json.error);
  assert.equal(json.gate, 'pass');
  assert.deepEqual(json.changed, []);
  assert.equal(json.report, path.join(dirs.out, 'report.json'));
  assert.ok(existsSync(json.html));
  assert.match(json.markdown, /\S/);
});

test('report lists changed scenarios and passes pending approval', (t) => {
  const dirs = captures(t, { 'button/primary/phone-dark': black }, { 'button/primary/phone-dark': png([255, 255, 255]) });
  const { exitCode, json } = design('report', '--root', DEFAULT_ROOT, '--base', dirs.base, '--head', dirs.head, '--out', dirs.out, '--json');
  assert.equal(exitCode, 0);
  assert.equal(json.gate, 'pending-approval');
  assert.deepEqual(json.changed.map((c) => [c.id, c.status, c.changedPixels]), [['web/button/primary/phone-dark', 'changed', 4]]);
});

test('report fails when a capture set has no manifest', (t) => {
  const dirs = captures(t, { 'button/primary/phone-dark': black }, { 'button/primary/phone-dark': black });
  const { exitCode, json } = design('report', '--root', DEFAULT_ROOT, '--base', dirs.base, '--head', path.join(dirs.head, 'missing'), '--out', dirs.out, '--json');
  assert.equal(exitCode, 1);
  assert.equal(json.ok, false);
});

test('report checks that the captures came from the given commits', (t) => {
  const dirs = captures(t, { 'button/primary/phone-dark': black }, { 'button/primary/phone-dark': black });
  const { exitCode, json } = design('report', '--root', DEFAULT_ROOT, '--base', dirs.base, '--head', dirs.head, '--out', dirs.out, '--head-sha', 'other', '--json');
  assert.equal(exitCode, 1);
  assert.equal(json.gate, 'fail');
});

test('report requires --base, --head and --out', () => {
  const { exitCode, stderr } = design('report', '--base', 'a', '--head', 'b');
  assert.equal(exitCode, 2);
  assert.match(stderr, /--out is required/);
});
