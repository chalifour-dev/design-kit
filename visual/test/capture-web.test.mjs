import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { componentScenarios, screens, surfaces } from '../capture/web.mjs';

const pkg = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8'));

test('scenario ids are unique and path-safe', () => {
  const ids = [...componentScenarios(), ...screens.map((s) => s.id)];
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9-]+(\/[a-z0-9-]+)+$/, id);
});

test('the capture matrix is the phone and desktop viewports', () => {
  assert.deepEqual(surfaces.map((s) => `${s.name} ${s.width}x${s.height}@${s.deviceScaleFactor}`), ['phone 390x844@2', 'desktop 1440x900@1']);
});

test('the renderer is pinned to exact versions', () => {
  for (const name of ['playwright', 'axe-core']) assert.match(pkg.dependencies[name], /^\d+\.\d+\.\d+$/, name);
});
