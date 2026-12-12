import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { kitVersion } from '../lib/init.mjs';
import { design, tempDir, write } from './helpers.mjs';

const read = (root, file) => readFileSync(path.join(root, file), 'utf8');
const actions = (json) => Object.fromEntries(json.files.map((f) => [f.path, f.action]));

/** Every file under [root], relative, with its contents. */
const snapshot = (root) => Object.fromEntries(readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => path.relative(root, path.join(e.parentPath, e.name)))
  .sort()
  .map((f) => [f, read(root, f)]));

test('init scaffolds a design system that generates and checks clean', (t) => {
  const root = tempDir(t);
  const { exitCode, json } = design('init', '--root', root, '--platforms', 'web,flutter', '--web', 'site', '--flutter', 'app', '--name', 'Acme', '--json');
  assert.equal(exitCode, 0);
  const files = actions(json);
  for (const f of [
    'design.config.json',
    'design-system/tokens/src/semantic/color.dark.json',
    'design-system/contracts/components/button.json',
    'design-system/contracts/patterns/README.md',
    'design-system/RULES.md',
    '.github/workflows/design-gate.yml',
    '.github/workflows/design-report.yml',
    '.github/workflows/design-portal.yml',
    'site/visual/screens.mjs',
    'app/test/visual/visual_scenarios_test.dart',
  ]) assert.equal(files[f], 'created', f);
  const config = JSON.parse(read(root, 'design.config.json'));
  assert.equal(config.name, 'Acme');
  assert.equal(config.platforms.web.dist, 'site/dist');
  assert.equal(config.platforms.web.build, 'npm --prefix site run build');
  assert.equal(config.platforms.flutter.tokens, 'app/lib/src/theme/tokens.g.dart');
  assert.deepEqual(config.platforms.flutter.uiPaths, ['app/lib/']);
  assert.equal(design('generate', '--root', root).exitCode, 0);
  assert.equal(design('check', '--root', root).exitCode, 0);
  assert.ok(existsSync(path.join(root, 'app/lib/src/theme/tokens.g.dart')));
  assert.match(read(root, 'design-system/tokens/build/css/tokens.css'), /--ds-color-accent: /);
  assert.equal(design('inspect', 'button', '--root', root, '--json').exitCode, 0);
});

test('a second init changes nothing', (t) => {
  const root = tempDir(t);
  design('init', '--root', root, '--platforms', 'web');
  const before = snapshot(root);
  const { exitCode, json } = design('init', '--root', root, '--platforms', 'web', '--json');
  assert.equal(exitCode, 0);
  assert.ok(json.files.every((f) => f.action === 'kept'), JSON.stringify(json.files));
  assert.deepEqual(snapshot(root), before);
});

test('init never overwrites a file without --force', (t) => {
  const root = tempDir(t);
  design('init', '--root', root, '--platforms', 'web');
  writeFileSync(path.join(root, 'design-system/RULES.md'), 'ours\n');
  design('init', '--root', root, '--platforms', 'web');
  assert.equal(read(root, 'design-system/RULES.md'), 'ours\n');
  const { json } = design('init', '--root', root, '--platforms', 'web', '--force', '--json');
  assert.equal(actions(json)['design-system/RULES.md'], 'overwritten');
  assert.notEqual(read(root, 'design-system/RULES.md'), 'ours\n');
});

test('existing token sources and contracts are kept whole', (t) => {
  const root = tempDir(t);
  write(root, 'design-system/tokens/src/semantic/color.json', { color: { $type: 'color', ink: { $value: '#000000' } } });
  write(root, 'design-system/contracts/components/chip.json', { id: 'chip' });
  const { json } = design('init', '--root', root, '--platforms', 'web', '--json');
  assert.equal(actions(json)['design-system/tokens/src/'], 'kept');
  assert.equal(actions(json)['design-system/contracts/components/'], 'kept');
  assert.ok(!existsSync(path.join(root, 'design-system/tokens/src/semantic/space.json')));
  assert.ok(!existsSync(path.join(root, 'design-system/contracts/components/button.json')));
});

test('a web-only init names only web, and the workflows pin this kit version', (t) => {
  const root = tempDir(t);
  write(root, 'pnpm-lock.yaml', '');
  design('init', '--root', root, '--platforms', 'web');
  const config = JSON.parse(read(root, 'design.config.json'));
  assert.deepEqual(Object.keys(config.platforms), ['web']);
  assert.equal(config.platforms.web.build, 'pnpm run build');
  assert.deepEqual(Object.keys(JSON.parse(read(root, 'design-system/contracts/components/button.json')).platforms), ['web']);
  for (const name of ['design-gate.yml', 'design-report.yml', 'design-portal.yml']) {
    const text = read(root, `.github/workflows/${name}`);
    assert.ok(text.includes(`chalifour-dev/design-kit/.github/workflows/`), name);
    assert.ok(text.includes(`@v${kitVersion()}`), name);
    assert.ok(!/\{\{(ref|branch)\}\}/.test(text), name);
  }
  assert.match(read(root, 'design-system/RULES.md'), /`pnpm design check`/);
  assert.equal(design('generate', '--root', root).exitCode, 0);
  assert.equal(design('check', '--root', root).exitCode, 0);
});

test('init rejects an unsupported platform', (t) => {
  const root = tempDir(t);
  const { exitCode, stderr } = design('init', '--root', root, '--platforms', 'ios');
  assert.equal(exitCode, 2);
  assert.match(stderr, /"ios" is not supported/);
  assert.ok(!existsSync(path.join(root, 'design.config.json')));
});
