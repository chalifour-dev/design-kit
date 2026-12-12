import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT } from '../lib/cli.mjs';
import { design } from './helpers.mjs';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), '../bin/design.mjs');

test('the exit codes are stable', () => {
  assert.deepEqual(EXIT, { ok: 0, failed: 1, usage: 2, notFound: 3, git: 4 });
});

test('--help prints usage and exits 0; no arguments exits 2', () => {
  const help = design('--help');
  assert.equal(help.exitCode, 0);
  assert.match(help.stdout, /^Usage: design/);
  assert.equal(design().exitCode, 2);
});

test('an unknown command or option is a usage error', () => {
  const unknown = design('paint');
  assert.equal(unknown.exitCode, 2);
  assert.match(unknown.stderr, /unknown command "paint"/);
  const option = design('search', 'x', '--colour');
  assert.equal(option.exitCode, 2);
  const json = design('search', '--json');
  assert.equal(json.exitCode, 2);
  assert.deepEqual(Object.keys(json.json), ['ok', 'exitCode', 'error']);
});

test('a missing --root is a usage error', () => {
  assert.equal(design('check', '--root', '/does/not/exist').exitCode, 2);
});

test('the bin forwards the exit code and accepts a leading --', () => {
  const ok = spawnSync('node', [bin, '--', 'search', 'button', '--json'], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).command, 'search');
  const missing = spawnSync('node', [bin, 'inspect', 'no-such-thing'], { encoding: 'utf8' });
  assert.equal(missing.status, 3);
});

test('the same inputs give the same output', () => {
  const a = design('search', 'color', '--json');
  const b = design('search', 'color', '--json');
  assert.equal(a.stdout, b.stdout);
});
