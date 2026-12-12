// Generates the platform outputs from the DTCG sources in ../src.
//
//   node scripts/build.mjs           write every output
//   node scripts/build.mjs --check   fail if any committed output is stale
//
// Style Dictionary 5 reads the sources and resolves every alias, once per
// theme. The formats below are this system's own, so the unit conversions are
// explicit and identical names reach every platform:
//
//   <tokens>/build/css/tokens.css                         CSS custom properties
//   <tokens>/build/ts/tokens.js, tokens.d.ts              typed TypeScript
//   platforms.flutter.tokens                              typed Dart (with a flutter platform)
//
// <tokens> and the themes come from design.config.json.
//
// Every output starts with a "generated" warning and the SHA-256 of the
// sources and this generator, so a stale or hand-edited file is detectable.

import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import StyleDictionary from 'style-dictionary';
import { flatten, validateTheme, validateThemes } from './validate.mjs';
import { loadConfig } from '../../cli/lib/config.mjs';

const SCRIPTS = dirname(fileURLToPath(import.meta.url));
const config = loadConfig();
const REPO = config.root;
const ROOT = join(REPO, config.tokens);
const SRC = join(ROOT, 'src');
export const THEMES = config.themes;

export const OUTPUTS = {
  css: join(ROOT, 'build', 'css', 'tokens.css'),
  js: join(ROOT, 'build', 'ts', 'tokens.js'),
  dts: join(ROOT, 'build', 'ts', 'tokens.d.ts'),
  ...(config.platforms.flutter ? { dart: join(REPO, config.platforms.flutter.tokens) } : {}),
};

async function listJson(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => join(e.parentPath, e.name))
    .sort();
}

/** The theme a source file belongs to (`color.dark.json`), or null if shared. */
function themeOf(file) {
  const match = /\.(\w+)\.json$/.exec(file);
  return match && THEMES.includes(match[1]) ? match[1] : null;
}

/** SHA-256 over every source and generator file, in a fixed order. */
async function sourceHash(files) {
  const hash = createHash('sha256');
  const generator = [join(SCRIPTS, 'build.mjs'), join(SCRIPTS, 'validate.mjs')];
  for (const file of [...files, ...generator]) {
    // Generator files are named as `scripts/…` wherever the kit is installed.
    hash.update((generator.includes(file) ? relative(join(SCRIPTS, '..'), file) : relative(ROOT, file)).split('\\').join('/'));
    hash.update('\0');
    hash.update(await readFile(file));
    hash.update('\0');
  }
  return hash.digest('hex');
}

// ── Names ────────────────────────────────────────────────────────────────────

const DART_RESERVED = new Set(['void', 'class', 'default', 'new', 'switch', 'is', 'in', 'null', 'true', 'false']);

const words = (segments) => segments.flatMap((s) => s.split('-'));
const camel = (segments) =>
  words(segments)
    .map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
const pascal = (segments) => words(segments).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
const kebab = (segments) => words(segments).join('-').toLowerCase();
const dartMember = (segments) => {
  const name = camel(segments);
  return DART_RESERVED.has(name) ? `${name}_` : name;
};

/**
 * Primitive groups emitted beside the semantic and component tiers
 * (`emitPrimitives` in design.config.json), such as a palette members pick
 * from at run time.
 */
const EMIT_PRIMITIVES = (config.emitPrimitives ?? []).map((p) => p.split('.'));
const under = (path, prefix) => path.length > prefix.length && prefix.every((s, i) => path[i] === s);

/**
 * Splits a token path into the group it is emitted in and its name within it.
 * A token under an emitted primitive group is grouped by that group's last
 * segment (`color.accent.teal.on-dark` with `color.accent` → group `accent`);
 * a typography token three or more segments deep by its first two
 * (`type.touch.display` → group `type.touch`); anything else by its first.
 */
export function grouping(path) {
  const primitive = EMIT_PRIMITIVES.find((p) => under(path, p));
  if (primitive) return { group: primitive.slice(-1), name: path.slice(primitive.length) };
  if (path[0] === 'type' && path.length > 2) return { group: path.slice(0, 2), name: path.slice(2) };
  return { group: path.slice(0, 1), name: path.slice(1) };
}

// ── Values ───────────────────────────────────────────────────────────────────

const round = (n) => Math.round(n * 10000) / 10000;
const dartDouble = (n) => (Number.isInteger(n) ? `${n}.0` : `${round(n)}`);

/** `#RRGGBB[AA]` → [r, g, b, a] in 0..255. */
function rgba(hex) {
  const h = hex.slice(1);
  const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), a];
}
const hex2 = (n) => n.toString(16).padStart(2, '0').toUpperCase();
const cssColor = (hex) => {
  const [r, g, b, a] = rgba(hex);
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${a === 255 ? '' : hex2(a)}`;
};
const dartColor = (hex) => {
  const [r, g, b, a] = rgba(hex);
  return `Color(0x${hex2(a)}${hex2(r)}${hex2(g)}${hex2(b)})`;
};

/**
 * Letter spacing is authored as a fraction of the font size. CSS writes it in
 * em; Flutter takes logical pixels, so it is multiplied by the size.
 */
const trackingPx = (fontSize, tracking) => round(fontSize * tracking);

const shadowCss = (layers) =>
  layers
    .map((s) => `${s.offsetX.value}px ${s.offsetY.value}px ${s.blur.value}px ${s.spread.value}px ${cssColor(s.color)}`)
    .join(', ');

function cssValue(token) {
  const v = token.$value;
  switch (token.$type) {
    case 'color':
      return cssColor(v);
    case 'dimension':
      return `${v.value}px`;
    case 'duration':
      return `${v.value}ms`;
    case 'cubicBezier':
      return `cubic-bezier(${v.join(', ')})`;
    case 'fontFamily':
      return v.map((f) => (/\s/.test(f) ? `'${f}'` : f)).join(', ');
    case 'shadow':
      return shadowCss(v);
    default:
      return `${v}`;
  }
}

/** CSS properties for one token: a typography token becomes one per field. */
function cssDeclarations(token) {
  const name = `--${config.cssPrefix}-${kebab(token.path)}`;
  if (token.$type !== 'typography') return [[name, cssValue(token)]];
  const v = token.$value;
  const out = [
    [`${name}-font-size`, `${v.fontSize.value}px`],
    [`${name}-font-weight`, `${v.fontWeight}`],
    [`${name}-line-height`, `${v.lineHeight}`],
    [`${name}-letter-spacing`, `${v.letterSpacing}em`],
  ];
  if (v.fontFamily) out.push([`${name}-font-family`, v.fontFamily.map((f) => (/\s/.test(f) ? `'${f}'` : f)).join(', ')]);
  return out;
}

/** The plain value TypeScript consumers get. Lengths and durations are numbers. */
function tsValue(token) {
  const v = token.$value;
  switch (token.$type) {
    case 'color':
      return cssColor(v);
    case 'dimension':
    case 'duration':
      return v.value;
    case 'typography':
      return {
        fontSize: v.fontSize.value,
        fontWeight: v.fontWeight,
        lineHeight: v.lineHeight,
        letterSpacing: v.letterSpacing,
        ...(v.fontFamily ? { fontFamily: v.fontFamily } : {}),
      };
    case 'shadow':
      return v.map((s) => ({
        color: cssColor(s.color),
        offsetX: s.offsetX.value,
        offsetY: s.offsetY.value,
        blur: s.blur.value,
        spread: s.spread.value,
      }));
    default:
      return v;
  }
}

const WEIGHT = (w) => `FontWeight.w${w}`;

/** `[type, expression]` for a Dart constant. */
function dartValue(token) {
  const v = token.$value;
  switch (token.$type) {
    case 'color':
      return ['Color', dartColor(v)];
    case 'dimension':
      return ['double', dartDouble(v.value)];
    case 'number':
      return ['double', dartDouble(v)];
    case 'duration':
      return ['Duration', `Duration(milliseconds: ${v.value})`];
    case 'cubicBezier':
      return ['Cubic', `Cubic(${v.map((n) => dartDouble(n)).join(', ')})`];
    case 'fontWeight':
      return ['FontWeight', WEIGHT(v)];
    case 'fontFamily':
      return ['List<String>', `<String>[${v.map((f) => `'${f}'`).join(', ')}]`];
    case 'typography': {
      const lines = [];
      if (v.fontFamily) {
        lines.push(`fontFamily: '${v.fontFamily[0]}'`);
        lines.push(`fontFamilyFallback: <String>[${v.fontFamily.slice(1).map((f) => `'${f}'`).join(', ')}]`);
      }
      lines.push(`fontSize: ${dartDouble(v.fontSize.value)}`);
      lines.push(`fontWeight: ${WEIGHT(v.fontWeight)}`);
      lines.push(`height: ${dartDouble(v.lineHeight)}`);
      lines.push(`letterSpacing: ${dartDouble(trackingPx(v.fontSize.value, v.letterSpacing))}`);
      return ['TextStyle', `TextStyle(\n${lines.map((l) => `    ${l},`).join('\n')}\n  )`];
    }
    case 'shadow': {
      const layers = v.map((s) => {
        const args = [`blurRadius: ${dartDouble(s.blur.value)}`];
        if (s.offsetX.value || s.offsetY.value) {
          args.push(`offset: Offset(${dartDouble(s.offsetX.value)}, ${dartDouble(s.offsetY.value)})`);
        }
        if (s.spread.value) args.push(`spreadRadius: ${dartDouble(s.spread.value)}`);
        args.push(`color: ${dartColor(s.color)}`);
        return `    BoxShadow(\n${args.map((a) => `      ${a},`).join('\n')}\n    ),`;
      });
      return ['List<BoxShadow>', `<BoxShadow>[\n${layers.join('\n')}\n  ]`];
    }
    default:
      throw new Error(`no Dart form for ${token.$type}`);
  }
}

// ── Resolution ───────────────────────────────────────────────────────────────

/** Emitted tokens: semantic and component tiers, plus the primitive groups in emitPrimitives. */
function emitted(token) {
  const file = token.filePath.split('\\').join('/');
  if (file.includes('/src/semantic/') || file.includes('/src/component/')) return true;
  return EMIT_PRIMITIVES.some((p) => under(token.path, p));
}

async function resolve(files, theme) {
  const source = files.filter((f) => themeOf(f) === null || themeOf(f) === theme);
  const sd = new StyleDictionary({ source, platforms: { all: {} }, log: { verbosity: 'silent', warnings: 'disabled' } });
  const dictionary = await sd.getPlatformTokens('all');
  return dictionary.allTokens
    .map((t) => ({ path: t.path, $type: t.$type, $value: t.$value, filePath: t.filePath, themed: themeOf(t.filePath) !== null }))
    .filter(emitted);
}

// ── Formats ──────────────────────────────────────────────────────────────────

function header(comment, hash) {
  return [
    `${comment} GENERATED FILE. DO NOT EDIT.`,
    `${comment} Source: ${config.tokens}/src. Regenerate with \`design generate\`.`,
    `${comment} Source hash: ${hash}`,
  ].join('\n');
}

function formatCss(resolved, hash) {
  const block = (selector, tokens, extra = []) => {
    const lines = [...extra, ...tokens.flatMap(cssDeclarations).map(([k, v]) => `${k}: ${v};`)];
    return `${selector} {\n${lines.map((l) => `  ${l}`).join('\n')}\n}`;
  };
  const shared = resolved[THEMES[0]].filter((t) => !t.themed);
  const scheme = (theme) => (['dark', 'light'].includes(theme) ? [`color-scheme: ${theme};`] : []);
  return [
    header('/*', hash).split('\n').map((l) => `${l} */`).join('\n'),
    '',
    '/* Shared by every theme. */',
    block(':root', shared),
    '',
    ...THEMES.flatMap((theme, i) => [
      ...(i === 0 ? [`/* ${theme.charAt(0).toUpperCase()}${theme.slice(1)} is the default theme. */`] : []),
      block(`${i === 0 ? ':root,\n' : ''}[data-theme="${theme}"]`, resolved[theme].filter((t) => t.themed), scheme(theme)),
      '',
    ]),
  ].join('\n');
}

function nest(tokens) {
  const out = {};
  for (const token of tokens) {
    const { group, name } = grouping(token.path);
    let node = out;
    for (const key of [...group.map((g) => camel([g])), ...name.slice(0, -1).map((n) => camel([n]))]) {
      node = node[key] ??= {};
    }
    node[camel(name.slice(-1))] = tsValue(token);
  }
  return out;
}

function formatTs(resolved, hash) {
  const shared = nest(resolved[THEMES[0]].filter((t) => !t.themed));
  const themes = Object.fromEntries(THEMES.map((theme) => [theme, nest(resolved[theme].filter((t) => t.themed))]));
  const json = (v) => JSON.stringify(v, null, 2);
  const js = [
    header('//', hash),
    '',
    '/** Tokens every theme shares. Lengths are CSS px, durations ms. */',
    `export const shared = Object.freeze(${json(shared)});`,
    '',
    ...THEMES.flatMap((theme) => [`/** The ${theme} theme's tokens. */`, `export const ${theme} = Object.freeze(${json(themes[theme])});`, '']),
    `export const themes = Object.freeze({ ${THEMES.join(', ')} });`,
    '',
  ].join('\n');
  const dts = [
    header('//', hash),
    '',
    `export declare const shared: ${json(shared)};`,
    '',
    ...THEMES.flatMap((theme) => [`export declare const ${theme}: ${json(themes[theme])};`, '']),
    `export type Theme = ${THEMES.map((t) => `'${t}'`).join(' | ')};`,
    `export type ThemeTokens = typeof ${THEMES[0]};`,
    'export declare const themes: Readonly<Record<Theme, ThemeTokens>>;',
    '',
  ].join('\n');
  return { js, dts };
}

function formatDart(resolved, hash) {
  const classes = new Map();
  const add = (tokens, suffix) => {
    for (const token of tokens) {
      const { group, name } = grouping(token.path);
      const className = `${pascal(group)}Tokens${suffix}`;
      if (!classes.has(className)) classes.set(className, []);
      const [type, expression] = dartValue(token);
      classes.get(className).push({ name: dartMember(name), type, expression });
    }
  };
  add(resolved[THEMES[0]].filter((t) => !t.themed), '');
  for (const theme of THEMES) add(resolved[theme].filter((t) => t.themed), pascal([theme]));

  const body = [...classes.entries()].map(([className, members]) => {
    const lines = members.map((m) => `  static const ${m.type} ${m.name} = ${m.expression};`);
    return `abstract final class ${className} {\n${lines.join('\n')}\n}`;
  });
  return [
    header('//', hash),
    '//',
    '// Lengths are logical pixels; letter spacing is in logical pixels (the',
    '// source fraction times the font size); durations are milliseconds.',
    '// Read these through the theme classes, never directly from a component.',
    '',
    "import 'package:flutter/widgets.dart';",
    '',
    body.join('\n\n'),
    '',
  ].join('\n');
}

// ── Entry point ──────────────────────────────────────────────────────────────

/** Validates and generates every output in memory. */
export async function generate() {
  const files = await listJson(SRC);
  const errors = [];
  const themed = {};
  for (const theme of THEMES) {
    const tokens = [];
    for (const file of files.filter((f) => themeOf(f) === null || themeOf(f) === theme)) {
      tokens.push(...flatten(JSON.parse(await readFile(file, 'utf8')), relative(ROOT, file)));
    }
    errors.push(...validateTheme(tokens).map((e) => `[${theme}] ${e}`));
    themed[theme] = tokens.filter((t) => themeOf(t.file) !== null);
  }
  errors.push(...validateThemes(themed));
  if (errors.length) {
    const unique = [...new Set(errors)];
    throw new Error(`Invalid tokens:\n  ${unique.join('\n  ')}`);
  }

  const hash = await sourceHash(files);
  const resolved = {};
  for (const theme of THEMES) resolved[theme] = await resolve(files, theme);
  const ts = formatTs(resolved, hash);
  return {
    hash,
    files: {
      [OUTPUTS.css]: formatCss(resolved, hash),
      [OUTPUTS.js]: ts.js,
      [OUTPUTS.dts]: ts.dts,
      ...(OUTPUTS.dart ? { [OUTPUTS.dart]: formatDart(resolved, hash) } : {}),
    },
  };
}

async function main() {
  const check = process.argv.includes('--check');
  const { files } = await generate();
  const stale = [];
  for (const [path, contents] of Object.entries(files)) {
    if (check) {
      const current = await readFile(path, 'utf8').catch(() => null);
      if (current !== contents) stale.push(relative(REPO, path));
    } else {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, contents);
    }
  }
  if (stale.length) {
    console.error(`Generated tokens are stale. Run \`design generate\` and commit:\n  ${stale.join('\n  ')}`);
    process.exit(1);
  }
  console.log(check ? 'Generated tokens are up to date.' : `Wrote ${Object.keys(files).length} files.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
