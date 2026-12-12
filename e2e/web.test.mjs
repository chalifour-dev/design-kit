// End to end: adopt the kit in a fresh web project, then generate, check,
// capture twice and compare. Uses the example's static site as the project's
// existing website. Needs Chromium (`design setup`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(KIT, 'cli/bin/design.mjs');

test('init, generate, check, capture and compare in a fresh web project', { timeout: 300_000 }, (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'design-e2e-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sh = (cmd, args) => {
    const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', env: { ...process.env, DESIGN_KIT: undefined } });
    return { ...r, all: `${r.stdout}\n${r.stderr}` };
  };
  const design = (...args) => {
    const r = sh('node', [BIN, '--json', ...args]);
    let json = null;
    try { json = JSON.parse(r.stdout); } catch { /* text output */ }
    return { ...r, json };
  };
  const git = (...args) => assert.equal(sh('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', ...args]).status, 0, `git ${args.join(' ')}`);

  // An existing site, in git.
  cpSync(path.join(KIT, 'example/web'), path.join(root, 'web'), { recursive: true, filter: (src) => !src.includes(`${path.sep}dist`) && !src.endsWith(`${path.sep}visual`) });
  writeFileSync(path.join(root, '.gitignore'), 'web/dist/\n');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'site');

  // init scaffolds, then a second run keeps everything.
  const first = design('init', '--platforms', 'web', '--web', 'web', '--name', 'E2E');
  assert.equal(first.status, 0, first.all);
  for (const file of ['design.config.json', 'design-system/RULES.md', 'design-system/tokens/src/semantic/color.dark.json',
    'design-system/contracts/components/button.json', 'web/visual/screens.mjs', '.github/workflows/design-gate.yml']) {
    assert.ok(existsSync(path.join(root, file)), file);
  }
  const again = design('init', '--platforms', 'web', '--web', 'web');
  assert.equal(again.status, 0, again.all);
  assert.ok(again.json.files.every((f) => f.action === 'kept'), JSON.stringify(again.json.files));

  // The button exists on the site: say so in its contract.
  const contractFile = path.join(root, 'design-system/contracts/components/button.json');
  const contract = JSON.parse(readFileSync(contractFile, 'utf8'));
  contract.platforms.web = { status: 'implemented', path: 'web/src/components/Button.html', symbol: 'Button', catalogue: '/design/#button' };
  contract.visualScenarios = [
    { id: 'button/primary', description: 'The primary button.', platforms: ['web'] },
    { id: 'button/secondary', description: 'A secondary button.', platforms: ['web'] },
  ];
  writeFileSync(contractFile, `${JSON.stringify(contract, null, 2)}\n`);

  const generate = design('generate');
  assert.equal(generate.status, 0, generate.all);
  const check = design('check');
  assert.equal(check.status, 0, check.all);
  git('add', '-A');
  git('commit', '-qm', 'adopt the design kit');

  const a = path.join(root, '.captures/a');
  const captureA = design('visual', '--platforms', 'web', '--build', '--out', a);
  assert.equal(captureA.status, 0, captureA.all);
  const manifest = JSON.parse(readFileSync(path.join(a, 'web/manifest.json'), 'utf8'));
  const ids = new Set(manifest.scenarios.map((s) => s.id));
  for (const id of ['button/primary', 'button/secondary', 'screen/home']) assert.ok(ids.has(id), `${id} captured`);

  // Change the accent: every primary button and the home page change.
  const colorFile = path.join(root, 'design-system/tokens/src/primitive/color.json');
  const before = readFileSync(colorFile, 'utf8');
  const accent = JSON.parse(readFileSync(path.join(root, 'design-system/tokens/src/semantic/color.dark.json'), 'utf8')).color.accent.$value;
  const primitive = accent.replace(/^\{|\}$/g, '').split('.');
  const json = JSON.parse(before);
  primitive.reduce((node, key) => node[key], json).$value = '#7DD3FC';
  writeFileSync(colorFile, `${JSON.stringify(json, null, 2)}\n`);
  assert.equal(design('generate').status, 0);
  assert.equal(design('check').status, 0);
  git('add', '-A');
  git('commit', '-qm', 'a new accent');

  const b = path.join(root, '.captures/b');
  const captureB = design('visual', '--platforms', 'web', '--build', '--out', b);
  assert.equal(captureB.status, 0, captureB.all);

  const report = design('report', '--base', a, '--head', b, '--out', path.join(root, '.captures/report'));
  assert.equal(report.status, 0, report.all);
  assert.equal(report.json.gate, 'pending-approval');
  const changed = report.json.changed.filter((s) => s.status === 'changed').map((s) => s.id);
  assert.ok(changed.some((id) => id.startsWith('web/button/primary/')), changed.join('\n'));
  assert.ok(!changed.some((id) => id.startsWith('web/button/secondary/')), 'the secondary button does not use the accent');
  assert.ok(existsSync(path.join(root, '.captures/report/index.html')));
});
