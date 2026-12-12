import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defaultRoot, generateSteps, checkSteps } from '../lib/cli.mjs';
import { design, tempDir, write } from './helpers.mjs';

/**
 * A root and a kit (DESIGN_KIT) whose scripts are stubs: each logs its name
 * and arguments to the root's calls.log, and fails when named in [fail].
 */
function stubbed(t, { fail = [] } = {}) {
  const root = tempDir(t);
  const kit = tempDir(t, 'design-kit-');
  const saved = process.env.DESIGN_KIT;
  process.env.DESIGN_KIT = kit;
  t.after(() => { if (saved === undefined) delete process.env.DESIGN_KIT; else process.env.DESIGN_KIT = saved; });
  const stub = (name) => `import { appendFileSync, existsSync } from 'node:fs';\nappendFileSync('calls.log', ${JSON.stringify(name)} + ' ' + process.argv.slice(2).join(' ') + '\\n');\nconsole.log(${JSON.stringify(`${name} output`)});\nif (${JSON.stringify(fail)}.includes(${JSON.stringify(name)})) { console.error(${JSON.stringify(`${name} is broken`)}); process.exit(1); }\n`;
  write(kit, 'tokens/scripts/build.mjs', stub('tokens'));
  write(kit, 'contracts/scripts/registry.mjs', stub('registry'));
  write(kit, 'contracts/scripts/usage.mjs', stub('usage'));
  return root;
}
const calls = (root) => readFileSync(path.join(root, 'calls.log'), 'utf8').trim().split('\n').map((l) => l.trim());

test('generate runs the token build, then the registry build', (t) => {
  const root = stubbed(t);
  const { exitCode, json } = design('generate', '--root', root, '--json');
  assert.equal(exitCode, 0);
  assert.deepEqual(calls(root), ['tokens', 'registry']);
  assert.deepEqual(json.steps.map((s) => [s.name, s.ok]), [['tokens', true], ['registry', true]]);
  assert.deepEqual(generateSteps().map((s) => path.relative(process.env.DESIGN_KIT, s.command[1])), ['tokens/scripts/build.mjs', 'contracts/scripts/registry.mjs']);
});

test('generate stops at a failed token build and skips the registry', (t) => {
  const root = stubbed(t, { fail: ['tokens'] });
  const { exitCode, json } = design('generate', '--root', root, '--json');
  assert.equal(exitCode, 1);
  assert.deepEqual(calls(root), ['tokens']);
  assert.equal(json.steps[1].skipped, true);
  assert.deepEqual(json.failed, ['tokens', 'registry']);
  assert.match(json.steps[0].output, /tokens is broken/);
});

test('check runs every check and aggregates', (t) => {
  const root = stubbed(t);
  const text = design('check', '--root', root);
  assert.equal(text.exitCode, 0);
  assert.deepEqual(calls(root), ['tokens --check', 'registry --check', 'usage']);
  assert.match(text.stdout, /All 3 passed\./);
  assert.deepEqual(checkSteps().map((s) => s.name), ['tokens', 'contracts', 'usage']);
});

test('check runs the remaining checks after one fails, and exits 1', (t) => {
  const root = stubbed(t, { fail: ['registry'] });
  const text = design('check', '--root', root);
  assert.equal(text.exitCode, 1);
  assert.deepEqual(calls(root), ['tokens --check', 'registry --check', 'usage']);
  assert.match(text.stdout, /FAIL  contracts: .*\n.*registry output\n.*registry is broken/);
  assert.match(text.stdout, /1 of 3 failed: contracts/);
  const json = design('check', '--root', root, '--json').json;
  assert.equal(json.ok, false);
  assert.deepEqual(json.failed, ['contracts']);
});

test('check fails when a script is missing', (t) => {
  const root = tempDir(t);
  const { exitCode, json } = design('check', '--root', root, '--json');
  assert.equal(exitCode, 1);
  assert.deepEqual(json.failed, ['tokens', 'contracts', 'usage']);
});

test('check passes on the example repository', () => {
  assert.equal(design('check').exitCode, 0);
});

test('check fails on stale generated files, and generate fixes them', (t) => {
  // A copy of the example design system and the files its checks read.
  const root = tempDir(t);
  const DEFAULT_ROOT = defaultRoot();
  for (const dir of ['design.config.json', 'design-system', 'flutter', 'web/src']) {
    cpSync(path.join(DEFAULT_ROOT, dir), path.join(root, dir), { recursive: true });
  }
  assert.equal(design('check', '--root', root).exitCode, 0);
  const css = path.join(root, 'design-system/tokens/build/css/tokens.css');
  const registry = path.join(root, 'design-system/contracts/build/registry.json');
  writeFileSync(css, `${readFileSync(css, 'utf8')}/* edited */\n`);
  writeFileSync(registry, readFileSync(registry, 'utf8').replace('"pilot"', '"stable"'));
  const stale = design('check', '--root', root, '--json').json;
  assert.equal(stale.exitCode, 1);
  assert.deepEqual(stale.failed, ['tokens', 'contracts']);
  assert.match(stale.steps[0].output, /Generated tokens are stale/);
  assert.match(stale.steps[1].output, /registry\.json is stale/);
  assert.equal(design('generate', '--root', root).exitCode, 0);
  assert.equal(design('check', '--root', root).exitCode, 0);
});
