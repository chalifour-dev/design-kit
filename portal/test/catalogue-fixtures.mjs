// Small catalogue stand-ins shared by build tests and the local fixture preview.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const kit = fileURLToPath(new URL('../../', import.meta.url));
export const patternStory = 'pattern-one-primary-action--default';
export const patternUseCase = 'patterns/one-primary-action/profile-settings';

function frame(label, base, query, key, value) {
  return `<!doctype html><html lang="en"><head>${base}<meta charset="utf-8">
  <title>${label} fixture</title>
  <style>
    body { font: 16px system-ui; padding: 8px; }
    h1 { font-size: 18px; }
    button { font: inherit; padding: 6px 10px; }
    button:first-of-type { color: white; background: #284b9c; }
  </style>
  </head><body><template><h1>${label} profile settings</h1>
  <button type="button">Save changes</button> <button type="button">Cancel</button></template>
  <script>
    const params = new URLSearchParams(${query});
    const dark = params.get('globals') === 'theme:dark' || params.get('theme') === '{name:Dark}';
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    if (params.get('${key}') === '${value}') {
      document.body.append(document.querySelector('template').content.cloneNode(true));
      if ('${label}' === 'Widgetbook') {
        // Flutter can request focus during bootstrap and after the frame loads.
        const requestFocus = () => document.querySelector('button').focus();
        requestFocus();
        window.addEventListener('load', () => setTimeout(() => {
          requestFocus();
          document.body.dataset.focusAttempted = 'true';
        }));
      }
    }
  </script></body></html>`;
}

export function writeCatalogueFixtures(dir, registry, { manifest = true, pattern = true } = {}) {
  const storybook = path.join(dir, 'storybook');
  const widgetbook = path.join(dir, 'widgetbook');
  mkdirSync(storybook, { recursive: true });
  mkdirSync(widgetbook, { recursive: true });
  writeFileSync(path.join(storybook, 'iframe.html'), frame('Storybook', '', 'location.search', 'id', patternStory));
  writeFileSync(path.join(widgetbook, 'index.html'), frame('Widgetbook', '<base href="/">', 'location.hash.split("?")[1]', 'path', patternUseCase));
  if (manifest) {
    const web = registry.components.flatMap((c) =>
      c.visualScenarios.filter((s) => s.platforms.includes('web')).map((s) => s.id.replace('/', '--')));
    const flutter = registry.components.flatMap((c) =>
      c.visualScenarios.filter((s) => s.platforms.includes('flutter')).map((s) => [s.id, `${c.platforms.flutter.catalogue}/${s.id.split('/')[1]}`]));
    // Omit the last web component scenario to exercise the component missing state.
    web.pop();
    if (pattern) {
      web.push(patternStory);
      flutter.push(['pattern-one-primary-action/default', patternUseCase]);
    }
    writeFileSync(path.join(storybook, 'index.json'), JSON.stringify({ entries: Object.fromEntries(web.map((id) => [id, {}])) }));
    writeFileSync(path.join(widgetbook, 'scenarios.json'), JSON.stringify({
      theme: { dark: 'Dark', light: 'Light' },
      scenarios: Object.fromEntries(flutter),
    }));
  }
  return { storybook, widgetbook };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) throw new Error('Usage: node portal/test/catalogue-fixtures.mjs <portal-output-directory>');
  const example = path.join(kit, 'example');
  const registry = JSON.parse(readFileSync(path.join(example, 'design-system/contracts/build/registry.json'), 'utf8'));
  const temp = mkdtempSync(path.join(tmpdir(), 'portal-fixtures-'));
  try {
    const { storybook, widgetbook } = writeCatalogueFixtures(temp, registry);
    execFileSync('node', [path.join(kit, 'cli/bin/design.mjs'), '--root', example, 'portal', '--out', out, '--storybook', storybook, '--widgetbook', widgetbook], { stdio: 'inherit' });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
