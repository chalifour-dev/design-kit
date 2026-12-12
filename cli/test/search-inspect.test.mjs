import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { design, designSystem, tempDir } from './helpers.mjs';
import { parseScreens } from '../lib/catalog.mjs';

function fixture(t) {
  const root = tempDir(t);
  designSystem(root);
  return root;
}

test('search ranks an id match first and covers every kind', (t) => {
  const root = fixture(t);
  const { exitCode, json } = design('search', 'chip', '--root', root, '--json');
  assert.equal(exitCode, 0);
  assert.deepEqual(json.results.map((r) => `${r.kind}:${r.id}`).slice(0, 3), ['component:chip', 'scenario:chip/flutter-only', 'scenario:chip/selected']);
  assert.ok(json.results.some((r) => r.kind === 'pattern' && r.id === 'empty-filter'));
});

test('search finds tokens, screens and patterns by their text', (t) => {
  const root = fixture(t);
  const ids = (q) => design('search', q, '--root', root, '--json').json.results.map((r) => `${r.kind}:${r.id}`);
  assert.deepEqual(ids('primary text'), ['token:color.ink']);
  assert.ok(ids('inbox').includes('screen:InboxScreen'));
  assert.ok(ids('landing').includes('screen:/'));
  assert.deepEqual(ids('filter matched nothing'), ['pattern:empty-filter']);
});

test('search narrows by kind and limit, and reports the total', (t) => {
  const root = fixture(t);
  const { json } = design('search', 'chip', '--kind', 'scenario', '--limit', '1', '--root', root, '--json');
  assert.equal(json.total, 2);
  assert.deepEqual(json.results.map((r) => r.id), ['chip/flutter-only']);
  const text = design('search', 'chip', '--kind', 'scenario', '--limit', '1', '--root', root);
  assert.match(text.stdout, /1 more; raise --limit/);
});

test('search with no match succeeds with no results', (t) => {
  const root = fixture(t);
  const text = design('search', 'zebra', '--root', root);
  assert.equal(text.exitCode, 0);
  assert.match(text.stdout, /No matches for "zebra"/);
  assert.deepEqual(design('search', 'zebra', '--root', root, '--json').json.results, []);
});

test('search is deterministic', (t) => {
  const root = fixture(t);
  assert.equal(design('search', 'color', '--root', root, '--json').stdout, design('search', 'color', '--root', root, '--json').stdout);
});

test('search rejects a bad kind, a bad limit and a missing query', (t) => {
  const root = fixture(t);
  assert.equal(design('search', 'chip', '--kind', 'widget', '--root', root).exitCode, 2);
  assert.equal(design('search', 'chip', '--limit', '0', '--root', root).exitCode, 2);
  const missing = design('search', '--root', root);
  assert.equal(missing.exitCode, 2);
  assert.match(missing.stderr, /search takes one argument/);
});

test('inspect a component: contract, platforms, tokens, scenarios, examples, prohibited uses', (t) => {
  const root = fixture(t);
  const { exitCode, json } = design('inspect', 'chip', '--root', root, '--json');
  assert.equal(exitCode, 0);
  const d = json.detail;
  assert.equal(json.kind, 'component');
  assert.equal(d.contract, 'design-system/contracts/components/chip.json');
  assert.equal(d.platforms.flutter.catalogue, 'app-chip');
  assert.deepEqual(d.tokens.map((x) => x.path), ['color.ink', 'color.raised', 'radius.full']);
  assert.deepEqual(d.tokens[0].resolved, { dark: '#F4F5F6', light: '#111111' });
  assert.deepEqual(d.visualScenarios.map((s) => s.id), ['chip/selected', 'chip/flutter-only']);
  assert.deepEqual(d.examples.map((e) => e.id), ['filter']);
  assert.deepEqual(d.prohibited, ['A chip that navigates.']);
  assert.deepEqual(d.escapeHatches, ['fill']);
  assert.deepEqual(d.patterns, ['empty-filter']);
  const text = design('inspect', 'chip', '--root', root).stdout;
  for (const line of ['Chip (component chip, pilot)', 'flutter: AppChip in apps/flutter/packages/app_ui/lib/src/chip.dart; catalogue app-chip', 'color.ink = dark #F4F5F6, light #111111', 'fill?: Color? [escape hatch: component library only]', 'A chip that navigates.']) {
    assert.ok(text.includes(line), `missing "${line}" in:\n${text}`);
  }
});

test('inspect a token, a pattern, a scenario and a screen', (t) => {
  const root = fixture(t);
  const token = design('inspect', 'color.signal', '--root', root, '--json').json;
  assert.equal(token.kind, 'token');
  assert.deepEqual(token.detail.resolved, { dark: '#36C6A3', light: '#36C6A3' });
  assert.deepEqual(token.detail.usedBy, ['spinner']);
  assert.equal(design('inspect', 'empty-filter', '--root', root, '--json').json.detail.kind, 'empty');
  const scenario = design('inspect', 'chip/selected', '--root', root, '--json').json.detail;
  assert.deepEqual(scenario.platforms.map((p) => p.catalogue), ['app-chip', '/design/#chip']);
  const screen = design('inspect', 'InboxScreen', '--root', root, '--json').json.detail;
  assert.deepEqual(screen.components, ['AppChip', 'AppSpinner']);
  assert.equal(screen.route, '/inbox');
});

test('inspect fails with exit 3 for an unknown id', (t) => {
  const root = fixture(t);
  const text = design('inspect', 'nope', '--root', root);
  assert.equal(text.exitCode, 3);
  assert.equal(text.stdout, '');
  assert.match(text.stderr, /No component, pattern, token, scenario or screen "nope"/);
  const json = design('inspect', 'nope', '--root', root, '--json');
  assert.equal(json.exitCode, 3);
  assert.equal(json.json.ok, false);
});

test('inspect disambiguates with kind:id and reports ambiguity', (t) => {
  const root = fixture(t);
  // A screen that shares a component's id.
  const file = `${root}/docs/design-system/screen-inventory.md`;
  writeFileSync(file, readFileSync(file, 'utf8').replace('| `InboxScreen` |', '| `chip` |'));
  const ambiguous = design('inspect', 'chip', '--root', root, '--json');
  assert.equal(ambiguous.exitCode, 3);
  assert.deepEqual(ambiguous.json.candidates, ['component:chip', 'screen:chip']);
  assert.equal(design('inspect', 'screen:chip', '--root', root, '--json').json.kind, 'screen');
});

test('the screen inventory parser reads app and website tables only', () => {
  const screens = parseScreens([
    '## Scaffolds', '| Scaffold | Where |', '|---|---|', '| `X` | y |',
    '## App screens by purpose', '### Group', '| Screen | Route |', '|---|---|', '| `A` | `/a` |', '| not code | z |',
    '## Website screens', '| Screen | Purpose |', '|---|---|', '| `/` (`src/pages/index.astro`) | Home |',
  ].join('\n'));
  assert.deepEqual(screens.map((s) => [s.id, s.platform, s.group, s.route]), [['A', 'flutter', 'Group', '/a'], ['/', 'web', 'Website', '/']]);
});

test('the real registry is searchable and Button is inspectable', () => {
  const button = design('inspect', 'button', '--json');
  assert.equal(button.exitCode, 0);
  assert.equal(button.json.detail.platforms.flutter.symbol, 'AppButton');
  assert.equal(design('search', 'button', '--json').json.results[0].id, 'button');
});
