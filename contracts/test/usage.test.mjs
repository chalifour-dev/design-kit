import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ROOT, OUTPUT } from '../scripts/registry.mjs';
import { escapeHatchUses, checkUsage } from '../scripts/usage.mjs';

const HATCHES = ['fill', 'borderColor', 'padding'];

test('finds escape hatches passed at the top level of a call', () => {
  const src = [
    'Widget a() => AppButton(',
    '  label: "x",',
    '  fill: AppSurface.groupFill(context),',
    ');',
  ].join('\n');
  assert.deepEqual(escapeHatchUses(src, 'AppButton', HATCHES), [{ line: 1, props: ['fill'] }]);
});

test('ignores the same names inside nested arguments', () => {
  const src = 'AppButton(label: "x", onPressed: () => f(padding: 1, fill: 2))';
  assert.deepEqual(escapeHatchUses(src, 'AppButton', HATCHES), []);
});

test('ignores other widgets whose name ends with the symbol', () => {
  const src = 'MyAppButton(fill: c)';
  assert.deepEqual(escapeHatchUses(src, 'AppButton', HATCHES), []);
});

test('the example app passes no escape hatch outside its listed exceptions', async () => {
  const registry = JSON.parse(readFileSync(OUTPUT, 'utf8'));
  assert.deepEqual(await checkUsage(registry, ROOT), []);
});

test('an unlisted use is reported with file and line', async () => {
  const registry = JSON.parse(readFileSync(OUTPUT, 'utf8'));
  const button = registry.components.find((c) => c.id === 'button');
  button.exceptions = [];
  const messages = await checkUsage(registry, ROOT);
  assert.ok(messages.some((m) => m.startsWith('flutter/lib/toolbar.dart:') && m.includes('padding')), messages.join('\n'));
});

test('the component library itself is not scanned when it sits inside the app', async () => {
  const registry = JSON.parse(readFileSync(OUTPUT, 'utf8'));
  const messages = await checkUsage(registry, ROOT);
  assert.ok(!messages.some((m) => m.includes('src/components/')), messages.join('\n'));
});
