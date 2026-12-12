// Fixtures for the CLI tests: a small design system in a temporary directory.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../lib/cli.mjs';

/** Runs the CLI in-process; parses stdout when --json is passed. */
export function design(...argv) {
  const result = main(argv);
  return argv.includes('--json') ? { ...result, json: JSON.parse(result.stdout) } : result;
}

/** A temporary directory removed when the test ends. */
export function tempDir(t, prefix = 'design-cli-') {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function write(root, file, contents, { executable = false } = {}) {
  const abs = path.join(root, file);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, typeof contents === 'string' ? contents : `${JSON.stringify(contents, null, 2)}\n`);
  if (executable) chmodSync(abs, 0o755);
}

export const CHIP = {
  id: 'chip',
  name: 'Chip',
  status: 'pilot',
  purpose: 'A compact filter toggle.',
  variants: [{ id: 'neutral', use: 'Filters a list.', tokens: { fill: 'color.raised', label: 'color.ink' } }],
  sizes: [{ id: 'regular', use: 'In a filter row.' }],
  states: ['default', 'selected'],
  props: [
    { name: 'label', type: 'string', required: true, description: 'One word.' },
    { name: 'fill', type: 'Color?', required: false, description: 'Replaces the fill.', escapeHatch: true },
  ],
  slots: [],
  keyboard: ['Space toggles it.'],
  accessibility: { role: 'checkbox', requirements: ['Selected state is announced.'] },
  tokens: ['radius.full'],
  examples: [{ id: 'filter', description: 'Unread filter above the inbox.' }],
  prohibited: ['A chip that navigates.'],
  platforms: {
    flutter: { status: 'implemented', path: 'apps/flutter/packages/app_ui/lib/src/chip.dart', symbol: 'AppChip', catalogue: 'app-chip' },
    web: { status: 'implemented', path: 'apps/web/src/components/Chip.astro', symbol: 'Chip', catalogue: '/design/#chip' },
  },
  exceptions: [],
  visualScenarios: [
    { id: 'chip/selected', description: 'Selected chip.', platforms: ['flutter', 'web'] },
    { id: 'chip/flutter-only', description: 'Only in the app.', platforms: ['flutter'] },
  ],
};

export const SPINNER = {
  ...CHIP,
  id: 'spinner',
  name: 'Spinner',
  purpose: 'Shows work in progress.',
  variants: [{ id: 'default', use: 'Waiting.', tokens: { fill: 'color.signal' } }],
  tokens: ['duration.medium'],
  platforms: {
    flutter: { status: 'implemented', path: 'apps/flutter/packages/app_ui/lib/src/spinner.dart', symbol: 'AppSpinner', catalogue: 'app-spinner' },
    web: { status: 'planned' },
  },
  visualScenarios: [{ id: 'spinner/default', description: 'Spinning.', platforms: ['flutter'] }],
};

export const PATTERN = {
  id: 'empty-filter',
  name: 'Empty filter',
  kind: 'empty',
  purpose: 'A filter matched nothing.',
  rules: ['Name the filter and offer to clear it.'],
  components: ['chip'],
  copy: ['Nothing matches this filter.'],
  examples: [{ path: 'apps/flutter/lib/inbox.dart', description: 'The inbox filter.' }],
};

const registryEntry = (c) => ({
  id: c.id,
  name: c.name,
  status: c.status,
  contract: `design-system/contracts/components/${c.id}.json`,
  variants: c.variants.map((v) => v.id),
  sizes: c.sizes.map((s) => s.id),
  props: c.props.map((p) => p.name),
  escapeHatches: c.props.filter((p) => p.escapeHatch).map((p) => p.name),
  platforms: c.platforms,
  visualScenarios: c.visualScenarios,
  exceptions: [],
});

/** The fixture's design.config.json: a monorepo with a Flutter app and a website. */
export const CONFIG = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/design.config.json'), 'utf8'));

/** Writes a design system with two components, a pattern, tokens and a screen inventory. */
export function designSystem(root, { components = [CHIP, SPINNER] } = {}) {
  write(root, 'design.config.json', CONFIG);
  for (const c of components) write(root, `design-system/contracts/components/${c.id}.json`, c);
  write(root, 'design-system/contracts/patterns/empty-filter.json', PATTERN);
  write(root, 'design-system/contracts/build/registry.json', {
    generated: 'GENERATED FILE.',
    sourceHash: '0',
    components: components.map(registryEntry),
    patterns: [{ id: PATTERN.id, name: PATTERN.name, kind: PATTERN.kind, contract: 'design-system/contracts/patterns/empty-filter.json', components: PATTERN.components }],
  });
  write(root, 'design-system/tokens/src/primitive/color.json', { color: { $type: 'color', neutral: { 50: { $value: '#F4F5F6' }, 900: { $value: '#111111' } }, teal: { $value: '#36C6A3' } } });
  write(root, 'design-system/tokens/src/semantic/color.dark.json', { color: { $type: 'color', ink: { $value: '{color.neutral.50}', $description: 'Primary text.' }, raised: { $value: '{color.neutral.900}', $description: 'Cards.' }, signal: { $value: '{color.teal}', $description: 'Live state.' } } });
  write(root, 'design-system/tokens/src/semantic/color.light.json', { color: { $type: 'color', ink: { $value: '{color.neutral.900}', $description: 'Primary text.' }, raised: { $value: '{color.neutral.50}', $description: 'Cards.' }, signal: { $value: '{color.teal}', $description: 'Live state.' } } });
  write(root, 'design-system/tokens/src/semantic/radius.json', { radius: { $type: 'dimension', full: { $value: { value: 999, unit: 'px' }, $description: 'A pill.' } } });
  write(root, 'design-system/tokens/src/semantic/motion.json', { duration: { $type: 'duration', medium: { $value: { value: 220, unit: 'ms' } } } });
  write(root, 'docs/design-system/screen-inventory.md', [
    '# Screen inventory',
    '',
    '## Scaffolds',
    '',
    '| Scaffold | Where | Gives |',
    '|---|---|---|',
    '| `LibraryScreen` | `lib/library_screen.dart` | A list page |',
    '',
    '## App screens by purpose',
    '',
    '### Lists',
    '',
    '| Screen | Route | Scaffold | Components | States |',
    '|---|---|---|---|---|',
    '| `InboxScreen` | `/inbox` | `LibraryScreen` | `AppChip`, `AppSpinner` | loading, empty, error, list |',
    '',
    '### Settings',
    '',
    '| Screen | Route |',
    '|---|---|',
    '| `FilterSettingsScreen` | `/settings/filters` |',
    '',
    '## Website screens',
    '',
    '| Screen | Purpose | Sections |',
    '|---|---|---|',
    '| `/` (`src/pages/index.astro`) | Marketing landing page | header, hero |',
    '',
    '## Shared component usage',
    '',
    '| Component | Screens |',
    '|---|---|',
    '| `AppChip` | 1 |',
    '',
  ].join('\n'));
}

/** Runs git in [root]; throws on failure. Returns stdout trimmed. */
export function git(root, ...args) {
  const r = spawnSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** A git repository holding the design system; returns the first commit. */
export function repo(root) {
  git(root, 'init', '-q', '-b', 'main');
  designSystem(root);
  for (const file of ['apps/flutter/packages/app_ui/lib/src/chip.dart', 'apps/flutter/packages/app_ui/lib/src/spinner.dart', 'apps/web/src/components/Chip.astro', 'apps/flutter/lib/inbox.dart', 'README.md']) {
    write(root, file, `// ${file}\n`);
  }
  return commit(root, 'initial');
}

export function commit(root, message) {
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', message);
  return git(root, 'rev-parse', 'HEAD');
}
