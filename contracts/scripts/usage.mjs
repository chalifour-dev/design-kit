// Fails when app code (platforms.flutter.app in design.config.json) passes a
// component's escape-hatch props, unless the component's contract lists the
// file as an exception. Only the component library may use them.
import { readFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, OUTPUT } from './registry.mjs';
import { loadConfig } from '../../cli/lib/config.mjs';

/** Top-level named arguments of every `symbol(` call that are escape hatches. */
export function escapeHatchUses(source, symbol, hatches) {
  const uses = [];
  const call = new RegExp(`(?<![\\w.])${symbol}\\(`, 'g');
  for (const match of source.matchAll(call)) {
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let top = '';
    for (let i = open; i < source.length; i++) {
      const ch = source[i];
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth--;
      if (depth === 0) break;
      top += depth === 1 && !'([{'.includes(ch) ? ch : ' ';
    }
    const props = hatches.filter((h) => new RegExp(`(^|[\\s,(])${h}\\s*:`).test(top));
    if (props.length) uses.push({ line: source.slice(0, match.index).split('\n').length, props });
  }
  return uses;
}

async function* dartFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* dartFiles(p);
    else if (p.endsWith('.dart')) yield p;
  }
}

export async function checkUsage(registry, root) {
  const messages = [];
  const flutter = loadConfig(root).platforms.flutter;
  if (!flutter) return messages;
  const components = registry.components.filter((c) => c.platforms.flutter.status === 'implemented' && c.escapeHatches.length);
  for await (const abs of dartFiles(path.join(root, flutter.app))) {
    const file = path.relative(root, abs).split(path.sep).join('/');
    // The component library may sit inside the app (library == project).
    if (file.startsWith(`${flutter.library}/lib/`) && file.startsWith(`${flutter.components}/`)) continue;
    const source = readFileSync(abs, 'utf8');
    for (const c of components) {
      const allowed = new Set(c.exceptions.filter((e) => e.path === file).flatMap((e) => e.props));
      for (const use of escapeHatchUses(source, c.platforms.flutter.symbol, c.escapeHatches)) {
        const banned = use.props.filter((p) => !allowed.has(p));
        if (banned.length) {
          messages.push(`${file}:${use.line}: ${c.platforms.flutter.symbol} is passed ${banned.join(', ')}. Use a variant, or list an exception in ${c.contract}.`);
        }
      }
    }
  }
  return messages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const registry = JSON.parse(readFileSync(OUTPUT, 'utf8'));
  const messages = await checkUsage(registry, ROOT);
  if (messages.length) {
    console.error(messages.join('\n'));
    process.exit(1);
  }
  console.log('No escape hatches outside the component library.');
}
