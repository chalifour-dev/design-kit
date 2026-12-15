// Reads the design system into one catalogue of entries the `search` and
// `inspect` commands share: components and patterns (their contracts and the
// generated registry), semantic and component tokens, visual scenarios, and
// the screens listed in docs/design-system/screen-inventory.md.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';

export const KINDS = ['component', 'pattern', 'token', 'scenario', 'screen'];

const readJson = (root, rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));

/**
 * Flattens a DTCG document into `{path, type, value, description}` tokens,
 * inheriting `$type` and `$description` from groups.
 */
export function flattenTokens(doc, inherited = {}, prefix = []) {
  const type = doc.$type ?? inherited.type;
  const description = doc.$description ?? inherited.description;
  if (Object.hasOwn(doc, '$value')) {
    return [{ path: prefix.join('.'), type, value: doc.$value, description: description ?? null }];
  }
  const out = [];
  for (const [key, child] of Object.entries(doc)) {
    if (key.startsWith('$') || !child || typeof child !== 'object' || Array.isArray(child)) continue;
    out.push(...flattenTokens(child, { type, description }, [...prefix, key]));
  }
  return out;
}

/** The theme a token file belongs to (`color.dark.json` → dark), or `shared`. */
export const themeOf = (file, themes) => {
  const theme = /\.([a-z]+)\.json$/.exec(file)?.[1];
  return themes.includes(theme) ? theme : 'shared';
};

/** Every token in every tier, keyed by path, with its value per theme. */
export function loadTokens(root) {
  const tokens = new Map();
  const { tokenSources, themes } = loadConfig(root);
  const src = path.join(root, tokenSources);
  if (!existsSync(src)) return tokens;
  for (const tier of ['primitive', 'semantic', 'component']) {
    const dir = path.join(src, tier);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
      const file = `${tokenSources}/${tier}/${name}`;
      for (const t of flattenTokens(readJson(root, file))) {
        const entry = tokens.get(t.path) ?? { path: t.path, tier, type: t.type, description: t.description, files: [], values: {} };
        entry.files.push(file);
        entry.values[themeOf(name, themes)] = t.value;
        entry.description ??= t.description;
        tokens.set(t.path, entry);
      }
    }
  }
  return tokens;
}

/** Every token path a component contract reads, sorted. */
export function contractTokens(contract) {
  const refs = new Set(contract.tokens ?? []);
  for (const variant of contract.variants ?? []) {
    for (const value of Object.values(variant.tokens ?? {})) for (const ref of [value].flat()) refs.add(ref);
  }
  return [...refs].sort();
}

const cells = (line) => line.split('|').slice(1, -1).map((c) => c.trim());
const unquote = (cell) => /`([^`]+)`/.exec(cell)?.[1] ?? cell;

/**
 * Screens from the inventory's tables under "App screens by purpose" and
 * "Website screens": one per row whose first cell names the screen in code.
 */
export function parseScreens(markdown) {
  const screens = [];
  let section = null;
  let group = null;
  let header = null;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('## ')) {
      section = { '## App screens by purpose': 'flutter', '## Website screens': 'web' }[line.trim()] ?? null;
      group = section === 'web' ? 'Website' : null;
      header = null;
      continue;
    }
    if (!section) continue;
    if (line.startsWith('### ')) { group = line.slice(4).trim(); header = null; continue; }
    if (!line.startsWith('|')) { header = null; continue; }
    const row = cells(line);
    if (!header) { header = row.map((h) => h.toLowerCase()); continue; }
    if (row.every((c) => /^-+$/.test(c)) || !row[0].startsWith('`')) continue;
    const fields = Object.fromEntries(header.map((h, i) => [h, row[i] ?? '']));
    const id = unquote(row[0]);
    const route = section === 'web' ? id : unquote(fields.route ?? '');
    screens.push({
      id,
      platform: section,
      group,
      route,
      scaffold: fields.scaffold ? unquote(fields.scaffold) : null,
      components: fields.components ? [...fields.components.matchAll(/`([^`]+)`/g)].map((m) => m[1]) : [],
      states: fields.states ?? fields.sections ?? null,
      purpose: fields.purpose ?? null,
    });
  }
  return screens;
}

/**
 * The whole catalogue. Each entry is `{kind, id, name, summary, terms, detail}`:
 * `terms` is the text search matches, `detail` what inspect prints.
 */
export function loadCatalog(root) {
  const { registry: registryFile, screenInventory } = loadConfig(root);
  const registry = existsSync(path.join(root, registryFile)) ? readJson(root, registryFile) : { components: [], patterns: [] };
  const tokens = loadTokens(root);
  const entries = [];
  const contracts = new Map();
  for (const c of registry.components) {
    contracts.set(c.id, existsSync(path.join(root, c.contract)) ? readJson(root, c.contract) : {});
  }
  const patterns = registry.patterns.map((p) => ({ ...p, data: existsSync(path.join(root, p.contract)) ? readJson(root, p.contract) : {} }));

  for (const c of registry.components) {
    const contract = contracts.get(c.id);
    const used = contractTokens(contract);
    entries.push({
      kind: 'component',
      id: c.id,
      name: c.name,
      summary: contract.purpose ?? '',
      terms: [c.name, contract.purpose, contract.category, ...c.variants, ...c.props, ...Object.values(c.platforms).map((p) => p.symbol), ...(contract.prohibited ?? [])],
      detail: {
        id: c.id,
        name: c.name,
        status: c.status,
        category: contract.category ?? null,
        contract: c.contract,
        purpose: contract.purpose ?? null,
        platforms: c.platforms,
        variants: contract.variants ?? [],
        sizes: contract.sizes ?? [],
        states: contract.states ?? [],
        props: contract.props ?? [],
        escapeHatches: c.escapeHatches,
        slots: contract.slots ?? [],
        keyboard: contract.keyboard ?? [],
        accessibility: contract.accessibility ?? null,
        tokens: used.map((p) => ({ path: p, ...tokenValues(tokens.get(p), tokens) })),
        visualScenarios: c.visualScenarios,
        examples: contract.examples ?? [],
        prohibited: contract.prohibited ?? [],
        exceptions: contract.exceptions ?? c.exceptions,
        patterns: patterns.filter((p) => p.components.includes(c.id)).map((p) => p.id),
      },
    });
    for (const s of c.visualScenarios) {
      entries.push({
        kind: 'scenario',
        id: s.id,
        name: s.id,
        summary: s.description,
        terms: [s.description, c.name],
        detail: {
          id: s.id,
          component: c.id,
          description: s.description,
          platforms: s.platforms.map((p) => ({ platform: p, symbol: c.platforms[p]?.symbol ?? null, catalogue: c.platforms[p]?.catalogue ?? null })),
        },
      });
    }
  }
  for (const p of patterns) {
    entries.push({
      kind: 'pattern',
      id: p.id,
      name: p.name,
      summary: p.data.purpose ?? '',
      terms: [p.name, p.kind, p.data.purpose, ...p.components, ...(p.data.rules ?? []), ...(p.data.copy ?? [])],
      detail: {
        id: p.id,
        name: p.name,
        kind: p.kind,
        contract: p.contract,
        purpose: p.data.purpose ?? null,
        rules: p.data.rules ?? [],
        components: p.components,
        copy: p.data.copy ?? [],
        examples: p.data.examples ?? [],
      },
    });
  }
  for (const t of [...tokens.values()].filter((x) => x.tier !== 'primitive')) {
    entries.push({
      kind: 'token',
      id: t.path,
      name: t.path,
      summary: t.description ?? '',
      terms: [t.description, t.type],
      detail: {
        path: t.path,
        tier: t.tier,
        type: t.type,
        description: t.description,
        files: t.files,
        ...tokenValues(t, tokens),
        usedBy: [...contracts].filter(([, k]) => contractTokens(k).includes(t.path)).map(([id]) => id),
      },
    });
  }
  if (screenInventory && existsSync(path.join(root, screenInventory))) {
    for (const s of parseScreens(readFileSync(path.join(root, screenInventory), 'utf8'))) {
      entries.push({
        kind: 'screen',
        id: s.id,
        name: s.id,
        summary: [s.group, s.route].filter(Boolean).join(' · '),
        terms: [s.group, s.route, s.scaffold, s.states, s.purpose, ...s.components],
        detail: { ...s, source: screenInventory },
      });
    }
  }
  return entries;
}

/**
 * A token's authored value per theme (`{shared}` or `{dark, light}`) and the
 * same value with every alias resolved through the primitives.
 */
function tokenValues(token, tokens) {
  if (!token) return { values: null, resolved: null };
  const values = Object.fromEntries(Object.entries(token.values).sort(([a], [b]) => a.localeCompare(b)));
  const resolved = Object.fromEntries(Object.entries(values).map(([theme, v]) => [theme, resolveValue(v, theme, tokens)]));
  return { values, resolved };
}

/** Replaces `{path}` aliases in [value] with the referenced token's value for [theme]. */
export function resolveValue(value, theme, tokens, seen = new Set()) {
  if (typeof value === 'string') {
    const m = /^\{([^{}]+)\}$/.exec(value);
    if (!m) return value;
    const target = tokens.get(m[1]);
    if (!target || seen.has(m[1])) return value;
    const v = target.values[theme] ?? target.values.shared;
    return v === undefined ? value : resolveValue(v, theme, tokens, new Set([...seen, m[1]]));
  }
  if (Array.isArray(value)) return value.map((v) => resolveValue(v, theme, tokens, seen));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveValue(v, theme, tokens, seen)]));
  }
  return value;
}

const words = (text) => text.toLowerCase().split(/[^a-z0-9/]+/).filter(Boolean);

/**
 * Ranks entries against a query. Every query word must match the entry's id,
 * name or text; an id match ranks above a name match above a text match.
 * Ties order by kind (`KINDS`), then id.
 */
export function search(entries, query, { kind } = {}) {
  const terms = words(query);
  const q = query.trim().toLowerCase();
  if (!terms.length) return [];
  const results = [];
  for (const e of entries) {
    if (kind && e.kind !== kind) continue;
    const id = e.id.toLowerCase();
    const name = e.name.toLowerCase();
    const text = [e.summary, ...e.terms].filter(Boolean).join(' ').toLowerCase();
    let score = id === q ? 1000 : name === q ? 900 : 0;
    let all = true;
    for (const term of terms) {
      const idWords = words(id);
      const s = idWords.includes(term) ? 100 : id.includes(term) ? 60 : words(name).includes(term) ? 50 : name.includes(term) ? 30 : words(text).includes(term) ? 10 : text.includes(term) ? 5 : 0;
      if (!s) { all = false; break; }
      score += s;
    }
    if (all) results.push({ kind: e.kind, id: e.id, name: e.name, summary: e.summary, score });
  }
  return results.sort((a, b) => b.score - a.score || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.id.localeCompare(b.id));
}

/**
 * Finds one entry by id. `kind:id` (`token:color.ink`) selects a kind. Returns
 * `{entry}`, or `{candidates}` when the id matches several kinds.
 */
export function resolve(entries, ref) {
  const m = /^(component|pattern|token|scenario|screen):(.+)$/.exec(ref);
  const [kind, id] = m ? [m[1], m[2]] : [null, ref];
  const hits = entries.filter((e) => e.id === id && (!kind || e.kind === kind));
  if (hits.length === 1) return { entry: hits[0] };
  return { candidates: hits.map((e) => `${e.kind}:${e.id}`) };
}
