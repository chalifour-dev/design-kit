import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, OUTPUT, loadSources, tokenPaths, validate, generate } from '../scripts/registry.mjs';

const sources = await loadSources();
const tokens = await tokenPaths();
const io = {
  tokens,
  exists: (p) => existsSync(path.join(ROOT, p)),
  read: (p) => readFileSync(path.join(ROOT, p), 'utf8'),
};
/** A deep copy of the sources with `edit` applied to the Button contract. */
const withButton = (edit) => {
  const copy = structuredClone(sources);
  edit(copy.components.find((s) => s.data.id === 'button').data);
  return copy;
};

/** The first visual scenario id of the Button contract. */
const c0 = (s) => s.components.find((x) => x.data.id === 'button').data.visualScenarios[0].id;

test('the committed contracts are valid', () => {
  assert.deepEqual(validate(sources, io), []);
});

test('the committed registry is what the contracts generate', async () => {
  const { text } = await generate();
  assert.equal(readFileSync(OUTPUT, 'utf8'), text, 'run `design generate` and commit');
});

test('semantic and component token paths are known', () => {
  assert.ok(tokens.has('color.ink'));
  assert.ok(tokens.has('color.ink-2'));
  assert.ok(tokens.has('radius.full'));
  assert.ok(tokens.has('type.label'));
  assert.ok(!tokens.has('color.neutral.950'), 'primitives are not referable');
});

test('a schema violation is reported with its file', () => {
  const errors = validate(withButton((c) => { delete c.purpose; }), io);
  assert.ok(errors.some((e) => e.includes('components/button.json') && e.includes('purpose')), errors.join('\n'));
});

test('an unknown token reference is rejected', () => {
  const errors = validate(withButton((c) => { c.tokens.push('color.chartreuse'); }), io);
  assert.ok(errors.some((e) => e.includes('color.chartreuse')), errors.join('\n'));
});

test('an unknown token inside a variant is rejected', () => {
  const errors = validate(withButton((c) => { c.variants[0].tokens.fill = 'color.nope'; }), io);
  assert.ok(errors.some((e) => e.includes('color.nope')), errors.join('\n'));
});

test('an implementation path that does not exist is rejected', () => {
  const errors = validate(withButton((c) => { c.platforms.flutter.path = 'flutter/nope.dart'; }), io);
  assert.ok(errors.some((e) => e.includes('flutter/nope.dart')), errors.join('\n'));
});

test('a Flutter symbol the file does not declare is rejected', () => {
  const errors = validate(withButton((c) => { c.platforms.flutter.symbol = 'AppNope'; }), io);
  assert.ok(errors.some((e) => e.includes('AppNope')), errors.join('\n'));
});

test('a scenario on a platform without an implementation is rejected', () => {
  const errors = validate(withButton((c) => {
    c.platforms.web = { status: 'planned' };
    c.visualScenarios[0].platforms = ['flutter', 'web'];
  }), io);
  assert.ok(errors.some((e) => e.includes(c0(sources)) && e.includes('web')), errors.join('\n'));
});

test('a scenario id must start with the component id', () => {
  const errors = validate(withButton((c) => { c.visualScenarios[0].id = 'other/primary'; }), io);
  assert.ok(errors.some((e) => e.includes('other/primary')), errors.join('\n'));
});

test('a contract id must match its file name', () => {
  const errors = validate(withButton((c) => { c.id = 'buttons'; }), io);
  assert.ok(errors.some((e) => e.includes('buttons') && e.includes('file name')), errors.join('\n'));
});

test('an exception must name an existing file and a declared prop', () => {
  const errors = validate(withButton((c) => {
    c.exceptions.push({ id: 'bogus', path: 'flutter/lib/nope.dart', props: ['colour'], reason: 'x' });
  }), io);
  assert.ok(errors.some((e) => e.includes('flutter/lib/nope.dart')), errors.join('\n'));
  assert.ok(errors.some((e) => e.includes('colour')), errors.join('\n'));
});

test('a pattern may only name contracted components', () => {
  const copy = structuredClone(sources);
  copy.patterns[0].data.components.push('carousel');
  const errors = validate(copy, io);
  assert.ok(errors.some((e) => e.includes('carousel')), errors.join('\n'));
});

test('tile scenarios are optional and must be unique, full IDs declared by that contract', () => {
  assert.deepEqual(validate(withButton((c) => { delete c.tileScenarios; }), io), []);
  for (const [selection, diagnostic] of [
    [[], '/tileScenarios'],
    [['button/primary', 'button/primary'], '/tileScenarios'],
    [['primary'], '/tileScenarios/0'],
    [['button/missing'], 'button/missing'],
    [['other/primary'], 'other/primary'],
  ]) {
    const errors = validate(withButton((c) => { c.tileScenarios = selection; }), io);
    assert.ok(errors.some((error) => error.includes('components/button.json') && error.includes(diagnostic)), errors.join('\n'));
  }
});
