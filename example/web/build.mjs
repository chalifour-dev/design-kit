// Builds the example site into dist/: every page under src/pages, with each
// `<!--#Name key=value …-->` replaced by src/components/Name.html (its
// `{{key}}` filled in), plus the site stylesheet and the generated tokens.
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, 'dist');
const pages = path.join(here, 'src/pages');
const component = (name) => readFileSync(path.join(here, 'src/components', `${name}.html`), 'utf8').trim();

rmSync(dist, { recursive: true, force: true });
for (const file of readdirSync(pages, { recursive: true }).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(path.join(pages, file), 'utf8').replace(/<!--#(\w+)((?:\s+\w+=\S+)*)\s*-->/g, (_, name, attrs) => {
    const values = Object.fromEntries([...attrs.matchAll(/(\w+)=(\S+)/g)].map((m) => [m[1], m[2].replaceAll('_', ' ')]));
    return component(name).replace(/\{\{(\w+)\}\}/g, (__, key) => values[key] ?? '');
  });
  mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
  writeFileSync(path.join(dist, file), html);
}
cpSync(path.join(here, 'src/styles/site.css'), path.join(dist, 'site.css'));
cpSync(path.join(here, '../design-system/tokens/build/css/tokens.css'), path.join(dist, 'tokens.css'));
