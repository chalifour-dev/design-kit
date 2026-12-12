// Reads the generated token stylesheet (<tokens>/build/css/tokens.css) into
// plain maps, so every value the portal shows is the shipped value. The
// stylesheet's shape is the token build's: a shared `:root` block, then one
// `[data-theme="<theme>"]` block per theme, the first also on `:root`.

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `{ shared, <theme>: … }`, each a Map of custom property name → value, in file order. */
export function parseTokenCss(css, { themes = ['dark', 'light'], prefix = 'ds' } = {}) {
  const blocks = [
    { theme: 'shared', start: /^:root \{$/m },
    ...themes.map((theme, i) => ({ theme, start: new RegExp(`^${i === 0 ? ':root,\\n' : ''}\\[data-theme="${escape(theme)}"\\] \\{$`, 'm') })),
  ];
  const declaration = new RegExp(`^\\s*(--${escape(prefix)}-[a-z0-9-]+):\\s*(.+);\\s*$`);
  const result = {};
  for (const { theme, start } of blocks) {
    const match = start.exec(css);
    if (!match) throw new Error(`tokens.css has no ${theme} block`);
    const body = css.slice(match.index + match[0].length, css.indexOf('}', match.index));
    const vars = new Map();
    for (const line of body.split('\n')) {
      const decl = declaration.exec(line);
      if (decl) vars.set(decl[1], decl[2]);
    }
    result[theme] = vars;
  }
  return result;
}

/** The custom property for a contract token path: `color.ink-2` → `--ds-color-ink-2`. */
export function cssVarFor(tokenPath, prefix = 'ds') {
  return `--${prefix}-${tokenPath.replaceAll('.', '-')}`;
}

const TYPE_PARTS = /^(font-size|font-weight|line-height|letter-spacing|font-family)$/;

/**
 * Every value behind a contract token path, per theme. A composite token
 * (`type.title`) resolves to each of its custom properties.
 * Returns `[{ name, shared?, <theme>? }]`; empty when the path is unknown.
 */
export function resolveToken(tokens, tokenPath, { themes = ['dark', 'light'], prefix = 'ds' } = {}) {
  const base = cssVarFor(tokenPath, prefix);
  const names = new Set();
  for (const theme of ['shared', ...themes]) {
    for (const name of tokens[theme].keys()) {
      // `radius.compact` must not swallow `radius.compact-sm`: a prefix match
      // is a composite part only when the remainder is a known part name.
      if (name === base || (name.startsWith(`${base}-`) && TYPE_PARTS.test(name.slice(base.length + 1)))) names.add(name);
    }
  }
  return [...names].map((name) => ({
    name,
    shared: tokens.shared.get(name),
    ...Object.fromEntries(themes.map((t) => [t, tokens[t].get(name)])),
  }));
}

const titleCase = (s) => s.replaceAll('-', ' ').replace(/^./, (c) => c.toUpperCase());

/**
 * Groups the token stylesheet into the foundations the portal documents:
 * themed colours, shared colours, typography roles, spacing, radii, motion,
 * elevation, and every other token by its first path segment.
 */
export function foundations(tokens, { themes = ['dark', 'light'], prefix = 'ds' } = {}) {
  const p = `--${prefix}-`;
  const shared = [...tokens.shared];
  const themedNames = [...new Set(themes.flatMap((t) => [...tokens[t].keys()]))];
  const taken = new Set();
  const pick = (group) => {
    const start = `${p}${group}-`;
    const items = shared.filter(([name]) => name.startsWith(start) && !taken.has(name)).map(([name, value]) => ({ name, value, label: name.slice(start.length) }));
    for (const i of items) taken.add(i.name);
    return items;
  };

  const colors = themedNames
    .filter((name) => name.startsWith(`${p}color-`))
    .map((name) => ({ name, label: name.slice(`${p}color-`.length), ...Object.fromEntries(themes.map((t) => [t, tokens[t].get(name)])) }));

  // Typography: every shared token with the five composite parts.
  const type = [];
  for (const [name, value] of shared) {
    const m = new RegExp(`^(${p}[a-z0-9-]+?)-(font-size|font-weight|line-height|letter-spacing|font-family)$`).exec(name);
    if (!m) continue;
    let role = type.find((r) => r.prefix === m[1]);
    if (!role) type.push((role = { prefix: m[1], label: titleCase(m[1].slice(p.length).split('-').slice(1).join('-') || m[1].slice(p.length)) }));
    role[m[2]] = value;
    taken.add(name);
  }

  const elevation = [...new Set([...shared.map(([n]) => n), ...themedNames])]
    .filter((name) => name.startsWith(`${p}elevation-`))
    .map((name) => ({ name, label: name.slice(`${p}elevation-`.length), shared: tokens.shared.get(name), ...Object.fromEntries(themes.map((t) => [t, tokens[t].get(name)])) }));
  for (const e of elevation) taken.add(e.name);

  const sharedColors = pick('color');
  const space = pick('space');
  const radius = pick('radius');
  const duration = pick('duration');
  const easing = pick('easing');

  // Everything else, grouped by its first segment, then themed tokens that are not colours.
  const other = [];
  for (const [name, value] of shared) {
    if (taken.has(name)) continue;
    const group = name.slice(p.length).split('-')[0];
    let g = other.find((o) => o.group === group);
    if (!g) other.push((g = { group, label: titleCase(group), items: [] }));
    g.items.push({ name, value });
  }
  const themedOther = themedNames
    .filter((name) => !name.startsWith(`${p}color-`) && !name.startsWith(`${p}elevation-`))
    .map((name) => ({ name, ...Object.fromEntries(themes.map((t) => [t, tokens[t].get(name)])) }));

  return { themes, colors, sharedColors, type, space, radius, duration, easing, elevation, other, themedOther };
}
