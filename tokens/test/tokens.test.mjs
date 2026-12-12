import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { generate, OUTPUTS } from '../scripts/build.mjs';
import { loadConfig } from '../../cli/lib/config.mjs';
import { flatten, validateTheme, validateThemes } from '../scripts/validate.mjs';

const first = await generate();
const css = first.files[OUTPUTS.css];
const js = first.files[OUTPUTS.js];
const dart = first.files[OUTPUTS.dart];

// These tests run in the example repository (example/ in the kit).
const config = loadConfig();
const src = (file) => path.join(config.root, config.tokenSources, file);
const P = `--${config.cssPrefix}`;
/** The semantic colour names, from the dark source. */
const SEMANTIC_COLORS = Object.keys(JSON.parse(await readFile(src('semantic/color.dark.json'), 'utf8')).color).filter((k) => !k.startsWith('$'));

const camel = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const dartName = (s) => (s === 'void' ? 'void_' : camel(s));

/** `name: value` pairs inside one CSS block. */
function cssBlock(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, selector);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--[\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]));
}
/** `name = value` pairs inside one Dart class. */
function dartClass(name) {
  const start = dart.indexOf(`abstract final class ${name} {`);
  assert.notEqual(start, -1, name);
  const body = dart.slice(start, dart.indexOf('\n}', start));
  return Object.fromEntries([...body.matchAll(/static const [\w<>]+ (\w+) = ([^;]+);/g)].map((m) => [m[1], m[2].replace(/\s+/g, ' ')]));
}
const argb = (hex) => {
  const h = hex.slice(1).toUpperCase();
  return `Color(0x${h.length === 8 ? h.slice(6) : 'FF'}${h.slice(0, 6)})`;
};

test('generation is deterministic', async () => {
  const second = await generate();
  assert.equal(second.hash, first.hash);
  assert.deepEqual(second.files, first.files);
});

test('every output carries the generated warning and the source hash', () => {
  assert.match(first.hash, /^[0-9a-f]{64}$/);
  for (const contents of Object.values(first.files)) {
    assert.match(contents, /GENERATED FILE\. DO NOT EDIT\./);
    assert.ok(contents.includes(`Source hash: ${first.hash}`));
  }
});

test('the committed outputs are the generated ones', async () => {
  for (const [path, contents] of Object.entries(first.files)) {
    assert.equal(await readFile(path, 'utf8'), contents, `${path} is stale: run design generate`);
  }
});

test('every semantic colour maps to the same value in CSS, TypeScript and Dart, per theme', async () => {
  const { dark, light } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
  const blocks = { dark: cssBlock(':root,\n[data-theme="dark"]'), light: cssBlock('[data-theme="light"]') };
  const classes = { dark: dartClass('ColorTokensDark'), light: dartClass('ColorTokensLight') };
  const sources = {
    dark: JSON.parse(await readFile(src('semantic/color.dark.json'), 'utf8')).color,
    light: JSON.parse(await readFile(src('semantic/color.light.json'), 'utf8')).color,
  };
  assert.ok(SEMANTIC_COLORS.length > 5);
  for (const theme of ['dark', 'light']) {
    const ts = { dark, light }[theme].color;
    assert.deepEqual(Object.keys(ts).sort(), SEMANTIC_COLORS.map(camel).sort(), `${theme} TypeScript names`);
    assert.deepEqual(Object.keys(classes[theme]).sort(), SEMANTIC_COLORS.map(dartName).sort(), `${theme} Dart names`);
    for (const name of SEMANTIC_COLORS) {
      const cssValue = blocks[theme][`${P}-color-${name}`];
      assert.ok(cssValue, `${theme} ${P}-color-${name}`);
      assert.equal(ts[camel(name)], cssValue, `${theme} ${name}: TypeScript vs CSS`);
      assert.equal(classes[theme][dartName(name)], argb(cssValue), `${theme} ${name}: Dart vs CSS`);
      if (!sources[theme][name].$value.startsWith('{')) {
        assert.equal(cssValue, sources[theme][name].$value, `${theme} ${name}: literal source`);
      }
    }
  }
});

test('aliases resolve through the primitive tier', () => {
  // color.ink (dark) → {color.neutral.50} → #F5F6F7
  assert.equal(dartClass('ColorTokensDark').ink, 'Color(0xFFF5F6F7)');
  // color.accent (light) → {color.blue.600} → #1F5FD1
  assert.equal(cssBlock('[data-theme="light"]')[`${P}-color-accent`], '#1F5FD1');
  // space.md → {size.12}
  assert.equal(dartClass('SpaceTokens').md, '12.0');
});

test('units convert explicitly per platform', () => {
  const shared = cssBlock(':root');
  // Dimensions: CSS px, Flutter logical pixels.
  assert.equal(shared[`${P}-space-sm`], '8px');
  assert.equal(dartClass('SpaceTokens').sm, '8.0');
  // Durations: CSS ms, Flutter Duration.
  assert.equal(shared[`${P}-duration-medium`], '220ms');
  assert.equal(dartClass('DurationTokens').medium, 'Duration(milliseconds: 220)');
  // Curves.
  assert.equal(shared[`${P}-easing-standard`], 'cubic-bezier(0.2, 0, 0, 1)');
  assert.equal(dartClass('EasingTokens').standard, 'Cubic(0.2, 0.0, 0.0, 1.0)');
  // Letter spacing: CSS em; Flutter px = fraction × font size (20 × -0.01).
  assert.equal(shared[`${P}-type-title-letter-spacing`], '-0.01em');
  assert.match(dartClass('TypeTokens').title, /letterSpacing: -0\.2,/);
  // A colour with alpha: CSS #RRGGBBAA, Flutter 0xAARRGGBB.
  assert.equal(cssBlock(':root,\n[data-theme="dark"]')[`${P}-color-scrim`], '#00000099');
  assert.equal(dartClass('ColorTokensDark').scrim, 'Color(0x99000000)');
  // Shadows are written per platform, not assumed identical.
  assert.equal(
    cssBlock(':root,\n[data-theme="dark"]')[`${P}-elevation-floating`],
    '0px 1px 2px 0px #00000066, 0px 12px 32px -10px #000000A6',
  );
  assert.match(dartClass('ElevationTokensDark').floating, /spreadRadius: -10\.0,/);
});

test('changing one semantic token changes every platform', async () => {
  const tokens = flatten(JSON.parse(await readFile(src('semantic/color.dark.json'), 'utf8')), 'x');
  assert.ok(tokens.some((t) => t.path === 'color.accent'));
  // The same token name reaches all three outputs.
  assert.match(css, new RegExp(`${P}-color-accent: `));
  assert.match(js, /"accent": /);
  assert.match(dart, / accent = Color\(/);
});

// ── Validation ───────────────────────────────────────────────────────────────

const t = (path, type, value) => ({ path, type, value, file: 'test.json' });

test('a valid set passes', () => {
  assert.deepEqual(validateTheme([t('a', 'color', '#000000'), t('b', 'color', '{a}')]), []);
});

test('a missing alias fails', () => {
  assert.match(validateTheme([t('b', 'color', '{a}')]).join(), /references \{a\}, which does not exist/);
});

test('an alias to another type fails', () => {
  const errors = validateTheme([t('a', 'dimension', { value: 1, unit: 'px' }), t('b', 'color', '{a}')]);
  assert.match(errors.join(), /a color cannot alias \{a\}, a dimension/);
});

test('a cycle fails', () => {
  const errors = validateTheme([t('a', 'color', '{b}'), t('b', 'color', '{a}')]);
  assert.match(errors.join(), /reference cycle/);
});

test('an unknown type and a malformed value fail', () => {
  assert.match(validateTheme([t('a', 'colour', '#000')]).join(), /unknown or missing \$type/);
  assert.match(validateTheme([t('a', 'color', 'red')]).join(), /#RRGGBB/);
  assert.match(validateTheme([t('a', 'dimension', '4px')]).join(), /"unit": "px"/);
});

test('a duplicate definition and a naming collision fail', () => {
  assert.match(validateTheme([t('a', 'color', '#000000'), t('a', 'color', '#111111')]).join(), /defined in both/);
  const errors = validateTheme([t('ink-2', 'color', '#000000'), t('ink.2', 'color', '#111111')]);
  assert.match(errors.join(), /both produce the kebab name "ink-2"/);
});

test('a token missing from one theme fails', () => {
  const errors = validateThemes({ dark: [t('color.ink', 'color', '#FFFFFF'), t('color.new', 'color', '#FFFFFF')], light: [t('color.ink', 'color', '#000000')] });
  assert.deepEqual(errors, ['color.new: defined for dark but missing from light']);
});

test('typography groups by its first two segments only when it is three deep', async () => {
  const { grouping } = await import('../scripts/build.mjs');
  assert.deepEqual(grouping(['type', 'title']), { group: ['type'], name: ['title'] });
  assert.deepEqual(grouping(['type', 'touch', 'display']), { group: ['type', 'touch'], name: ['display'] });
  assert.deepEqual(grouping(['color', 'accent']), { group: ['color'], name: ['accent'] });
});
