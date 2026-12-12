import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { CHIP, commit, design, git, repo, tempDir, write } from './helpers.mjs';

/** A repository with one commit, then [change] applied as a second commit. */
function change(t, edit) {
  const root = tempDir(t);
  const base = repo(root);
  edit(root);
  const head = commit(root, 'change');
  const run = (...extra) => design('affected', '--base', base, '--head', head, '--root', root, '--json', ...extra);
  return { root, base, head, run };
}

test('a component implementation affects that component on its platform only', (t) => {
  const { run } = change(t, (root) => write(root, 'apps/web/src/components/Chip.astro', '<button/>\n'));
  const { exitCode, json } = run();
  assert.equal(exitCode, 0);
  assert.deepEqual(json.components, ['chip']);
  assert.deepEqual(json.platforms, ['web']);
  assert.deepEqual(json.scenarios, [{ id: 'chip/selected', component: 'chip', platforms: ['web'] }]);
  assert.deepEqual(json.files, [{ path: 'apps/web/src/components/Chip.astro', kind: 'component-implementation', components: ['chip'], platforms: ['web'] }]);
  assert.equal(json.visualRequired, true);
  assert.deepEqual(json.unmappedPaths, []);
});

test('a contract change affects the component on every platform it renders on', (t) => {
  const { json } = change(t, (root) => write(root, 'design-system/contracts/components/chip.json', { ...CHIP, purpose: 'Changed.' })).run();
  assert.deepEqual(json.components, ['chip']);
  assert.deepEqual(json.scenarios.map((s) => [s.id, s.platforms]), [['chip/flutter-only', ['flutter']], ['chip/selected', ['flutter', 'web']]]);
  assert.equal(json.visualRequired, true);
});

test('a token source change names its tokens and affects every component', (t) => {
  const { json } = change(t, (root) => write(root, 'design-system/tokens/src/semantic/radius.json', { radius: { $type: 'dimension', full: { $value: { value: 1000, unit: 'px' } } } })).run();
  assert.deepEqual(json.tokens, ['radius.full']);
  assert.deepEqual(json.components, ['chip', 'spinner']);
  assert.deepEqual(json.platforms, ['flutter', 'web']);
  assert.deepEqual(json.scenarios.map((s) => s.id), ['chip/flutter-only', 'chip/selected', 'spinner/default']);
});

test('a removed token is still named', (t) => {
  const { json } = change(t, (root) => rmSync(path.join(root, 'design-system/tokens/src/semantic/motion.json'))).run();
  assert.deepEqual(json.tokens, ['duration.medium']);
});

test('an unknown UI file fails safe: it affects every scenario of its platform', (t) => {
  const { json } = change(t, (root) => write(root, 'apps/flutter/lib/new_screen.dart', '// new\n')).run();
  assert.deepEqual(json.unmappedPaths, ['apps/flutter/lib/new_screen.dart']);
  assert.deepEqual(json.platforms, ['flutter']);
  assert.deepEqual(json.components, ['chip', 'spinner']);
  assert.deepEqual(json.scenarios.map((s) => s.id), ['chip/flutter-only', 'chip/selected', 'spinner/default']);
  assert.equal(json.visualRequired, true);
});

test('a generated token file affects its platform', (t) => {
  const { json } = change(t, (root) => write(root, 'apps/flutter/packages/app_ui/lib/src/theme/tokens.g.dart', '// g\n')).run();
  assert.deepEqual(json.files[0].kind, 'token-output');
  assert.deepEqual(json.platforms, ['flutter']);
});

test('a change outside the UI needs no visual capture', (t) => {
  const { json, root } = (() => {
    const c = change(t, (r) => { write(r, 'README.md', 'docs\n'); write(r, 'infra/x.yaml', 'a: 1\n'); });
    return { json: c.run().json, root: c.root };
  })();
  assert.equal(json.visualRequired, false);
  assert.deepEqual(json.platforms, []);
  assert.deepEqual(json.components, []);
  assert.deepEqual(json.files.map((f) => f.kind), ['other', 'other']);
  assert.ok(root);
});

test('text output says whether a capture is required', (t) => {
  const { base, head, root } = change(t, (r) => write(r, 'apps/web/src/components/Chip.astro', 'x\n'));
  const text = design('affected', '--base', base, '--head', head, '--root', root);
  assert.equal(text.exitCode, 0);
  assert.match(text.stdout, /Scenarios: chip\/selected \[web\]/);
  assert.match(text.stdout, /Visual capture required: yes/);
  const none = design('affected', '--base', base, '--head', base, '--root', root);
  assert.match(none.stdout, /Visual capture required: no\./);
});

test('affected is deterministic', (t) => {
  const { run } = change(t, (root) => write(root, 'apps/flutter/lib/inbox.dart', '// changed\n'));
  assert.equal(run().stdout, run().stdout);
});

test('a component added in head is mapped through the head registry', (t) => {
  const { json } = change(t, (root) => {
    const chip2 = { ...CHIP, id: 'tag', platforms: { flutter: { ...CHIP.platforms.flutter, path: 'apps/flutter/packages/app_ui/lib/src/tag.dart', symbol: 'AppTag' }, web: { status: 'planned' } }, visualScenarios: [{ id: 'tag/default', description: 'Tag.', platforms: ['flutter'] }] };
    write(root, 'apps/flutter/packages/app_ui/lib/src/tag.dart', '// tag\n');
    const reg = JSON.parse(git(root, 'show', 'HEAD:design-system/contracts/build/registry.json'));
    reg.components.push({ ...reg.components[0], id: 'tag', contract: 'design-system/contracts/components/tag.json', platforms: chip2.platforms, visualScenarios: chip2.visualScenarios });
    write(root, 'design-system/contracts/build/registry.json', reg);
  }).run();
  const tagFile = json.files.find((f) => f.path.endsWith('tag.dart'));
  assert.equal(tagFile.kind, 'component-implementation');
  assert.ok(json.scenarios.some((s) => s.id === 'tag/default'));
});

test('a commit that does not exist exits 4', (t) => {
  const root = tempDir(t);
  const base = repo(root);
  const { exitCode, json } = design('affected', '--base', base, '--head', 'deadbeef', '--root', root, '--json');
  assert.equal(exitCode, 4);
  assert.match(json.error, /"deadbeef" is not a commit/);
});

test('outside a git repository exits 4', (t) => {
  const root = tempDir(t);
  assert.equal(design('affected', '--base', 'a', '--head', 'b', '--root', root).exitCode, 4);
});

test('missing --base or --head is a usage error', (t) => {
  const root = tempDir(t);
  const r = design('affected', '--head', 'HEAD', '--root', root);
  assert.equal(r.exitCode, 2);
  assert.match(r.stderr, /--base is required/);
});

test('a new design kit version affects every platform; another dependency does not', (t) => {
  const root = tempDir(t);
  repo(root);
  write(root, 'package.json', { devDependencies: { '@noahchalifour/design-kit': 'github:noahchalifour/design-kit#v0.1.0', other: '1.0.0' } });
  const base = commit(root, 'kit 0.1.0');
  write(root, 'package.json', { devDependencies: { '@noahchalifour/design-kit': 'github:noahchalifour/design-kit#v0.1.0', other: '2.0.0' } });
  const other = commit(root, 'other bump');
  const unrelated = design('affected', '--root', root, '--base', base, '--head', other, '--json').json;
  assert.equal(unrelated.files[0].kind, 'other');
  assert.equal(unrelated.visualRequired, false);
  write(root, 'package.json', { devDependencies: { '@noahchalifour/design-kit': 'github:noahchalifour/design-kit#v0.2.0', other: '2.0.0' } });
  const head = commit(root, 'kit 0.2.0');
  const bumped = design('affected', '--root', root, '--base', other, '--head', head, '--json').json;
  assert.equal(bumped.files[0].kind, 'kit-version');
  assert.deepEqual(bumped.platforms, ['flutter', 'web']);
  assert.ok(bumped.reasons.includes('the design kit version changed'));
});
