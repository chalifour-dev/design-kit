import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { findRoot, loadConfig } from '../lib/config.mjs';
import { CONFIG, tempDir, write } from './helpers.mjs';

test('the example loads, with derived paths and defaults', () => {
  const config = loadConfig(findRoot());
  assert.deepEqual(config.platformNames, ['flutter', 'web']);
  assert.equal(config.registry, 'design-system/contracts/build/registry.json');
  assert.equal(config.name, 'Example');
  assert.equal(config.cssPrefix, 'ds');
  assert.deepEqual(config.platforms.web.extensions, ['.html']);
  assert.deepEqual(config.platforms.flutter.templates, []);
  // The kit is outside the example: nothing under the example is kit code.
  assert.equal(config.kit, null);
});

test('cssPrefix must be a CSS identifier', (t) => {
  const root = tempDir(t);
  write(root, 'design.config.json', { ...CONFIG, cssPrefix: 'Bad Prefix' });
  assert.throws(() => loadConfig(root), /"cssPrefix"/);
});

test('findRoot walks up to the directory holding design.config.json', (t) => {
  const root = tempDir(t);
  write(root, 'design.config.json', CONFIG);
  write(root, 'apps/web/src/x.txt', '');
  assert.equal(findRoot(path.join(root, 'apps/web/src')), root);
  assert.throws(() => findRoot(tempDir(t)), /No design\.config\.json/);
});

test('an unsupported platform or a missing field names the problem', (t) => {
  const root = tempDir(t);
  const { web, ...rest } = CONFIG.platforms;
  write(root, 'design.config.json', { ...CONFIG, themes: [], platforms: { ...rest, ios: {}, web: { ...web, dist: undefined } } });
  assert.throws(() => loadConfig(root), (e) => ['"themes"', 'platform "ios" is not supported', 'platforms.web.dist is required'].every((m) => e.message.includes(m)));
});
