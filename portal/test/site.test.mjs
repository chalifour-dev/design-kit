// Builds the portal into temporary directories with and without fake catalogues
// and checks the generated pages.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadModel } from '../src/lib/model.mjs';
import { tileRenderings } from '../src/lib/site.mjs';
import { patternStory, patternUseCase, writeCatalogueFixtures } from './catalogue-fixtures.mjs';

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// The repository the portal documents: the example (these tests run in example/).
const ROOT = process.cwd();
const registry = JSON.parse(readFileSync(path.join(ROOT, 'design-system/contracts/build/registry.json'), 'utf8'));
const work = mkdtempSync(path.join(tmpdir(), 'portal-site-'));
const env = { ...process.env, SOURCE_SHA: '0123456789abcdef0123456789abcdef01234567' };

function build(out, args = [], root = ROOT) {
  execFileSync('node', [path.join(PACKAGE, 'scripts/build.mjs'), '--out', out, ...args], { env: { ...env, DESIGN_ROOT: root }, stdio: 'pipe' });
  return out;
}

function files(dir, base = dir) {
  return readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full, base) : [path.relative(base, full)];
  });
}

const digest = (dir) =>
  Object.fromEntries(files(dir).map((f) => [f, createHash('sha256').update(readFileSync(path.join(dir, f))).digest('hex')]));

const { storybook, widgetbook } = writeCatalogueFixtures(path.join(work, 'catalogues'), registry);
const completeStorybook = path.join(work, 'storybook-complete');
const secondaryStorybook = path.join(work, 'storybook-secondary');
const webScenarios = registry.components.flatMap((c) => c.visualScenarios.filter((s) => s.platforms.includes('web')).map((s) => s.id));
const omitted = webScenarios.at(-1);
for (const [dir, storyIds] of [
  [completeStorybook, [...webScenarios.map((id) => id.replace('/', '--')), patternStory]],
  [secondaryStorybook, ['button--secondary']],
]) {
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'iframe.html'), readFileSync(path.join(storybook, 'iframe.html')));
  writeFileSync(
    path.join(dir, 'index.json'),
    JSON.stringify({ entries: Object.fromEntries(storyIds.map((id) => [id, {}])) }),
  );
}

const plain = build(path.join(work, 'a'), ['--storybook', 'none', '--widgetbook', 'none']);
const again = build(path.join(work, 'b'), ['--storybook', 'none', '--widgetbook', 'none']);
const full = build(path.join(work, 'c'), ['--storybook', storybook, '--widgetbook', widgetbook]);
const based = build(path.join(work, 'd'), ['--base', '/kit', '--storybook', completeStorybook, '--widgetbook', widgetbook]);
const read = (dir, file) => readFileSync(path.join(dir, file), 'utf8');

test('two builds from the same sources are byte-identical', () => {
  assert.deepEqual(digest(plain), digest(again));
});

test('every page names the exact source commit', () => {
  const pages = files(plain).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length >= 7);
  for (const page of pages) assert.match(read(plain, page), new RegExp(env.SOURCE_SHA), page);
});

test('every registry component and pattern has a page; every scenario has an entry', () => {
  for (const c of registry.components) {
    const page = read(plain, `components/${c.id}/index.html`);
    const preview = page.match(/<section aria-labelledby="preview">([\s\S]*?)<\/section>/)[1];
    assert.doesNotMatch(preview, /class="controls"|<select\b|type="radio"/);
    const section = page.match(/<section aria-labelledby="scenarios">([\s\S]*?)<\/section>/);
    if (c.visualScenarios.length) {
      assert.match(page.slice(page.indexOf(preview) + preview.length), /^<\/section>\s*<section aria-labelledby="scenarios">[\s\S]*?<\/section>\s*<section aria-labelledby="platforms">/);
      assert.match(section[1], /<h2 id="scenarios">Scenarios<\/h2>\s*<ul\b/);
      const items = [...section[1].matchAll(/<li>\s*<a href="([^"]+)"[^>]*>([^<]+)<\/a>\s*<span>([^<]*)<\/span>\s*<\/li>/g)];
      assert.equal(items.length, [...section[1].matchAll(/<li\b/g)].length);
      assert.deepEqual(items.map(([, url, id]) => ({ url, id })),
        c.visualScenarios.map(({ id }) => ({
          url: `/components/${c.id}/?scenario=${encodeURIComponent(id)}`, id,
        })));
    } else {
      assert.equal(section, null);
      assert.match(preview, /This component has no visual scenarios yet/);
    }
    for (const s of c.visualScenarios) {
      assert.match(read(plain, 'coverage/index.html'), new RegExp(s.id.replace('/', '\\/')), s.id);
    }
    assert.match(read(plain, 'components/index.html'), new RegExp(`/components/${c.id}/`));
  }
  for (const p of registry.patterns) assert.ok(read(plain, `patterns/${p.id}/index.html`).includes(p.name));
  const search = JSON.parse(read(plain, 'search.json'));
  for (const c of registry.components) assert.ok(search.some((e) => e.href === `/components/${c.id}/`));
});

test('a component without scenarios keeps its empty preview and has no Scenarios section', () => {
  const root = path.join(work, 'empty-example');
  cpSync(ROOT, root, { recursive: true });
  const fixture = structuredClone(registry);
  const component = fixture.components[0];
  component.visualScenarios = [];
  writeFileSync(path.join(root, 'design-system/contracts/build/registry.json'), JSON.stringify(fixture));
  const out = build(path.join(work, 'empty'), ['--storybook', 'none', '--widgetbook', 'none'], root);
  const page = read(out, `components/${component.id}/index.html`);
  assert.match(page, /This component has no visual scenarios yet/);
  assert.doesNotMatch(page, /aria-labelledby="scenarios"|data-scenario-link/);
});

test('without catalogue builds no preview is embedded and each says it is not built', () => {
  const page = read(plain, 'components/button/index.html');
  assert.doesNotMatch(page, /<iframe[^>]*\ssrc=/);
  assert.match(page, /Storybook is not part of this build/);
  assert.match(page, /Widgetbook is not part of this build/);
  // No screenshot stands in for a preview (the header's brand icon is not one).
  assert.doesNotMatch(page.slice(page.indexOf('<main'), page.indexOf('</main>')), /<img/);
});

test('with catalogue builds both previews embed and the builds are copied in', () => {
  const page = read(full, 'components/button/index.html');
  assert.match(page, /src="\/storybook\/iframe\.html\?id=button--primary&amp;viewMode=story&amp;globals=theme:dark"/);
  const catalogue = registry.components.find((c) => c.id === 'button').platforms.flutter.catalogue;
  assert.ok(page.includes(`src="/widgetbook/#/?path=${catalogue}/primary&amp;theme=%7Bname%3ADark%7D&amp;preview"`));
  assert.ok(files(full).includes('storybook/iframe.html'));
  assert.ok(files(full).includes('widgetbook/scenarios.json'));
  assert.match(read(full, 'widgetbook/index.html'), /<base href="\/widgetbook\/">/);
});

test('a scenario the supplied catalogue lacks is reported, not faked', () => {
  const page = read(full, 'components/button/index.html');
  const data = JSON.parse(page.match(/data-scenarios="([^"]*)"/)[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.equal(data[omitted].web.state, 'missing');
  const health = read(full, 'health/index.html');
  assert.match(health, new RegExp(`${webScenarios.length - 1} of ${webScenarios.length}`));
});

test('the health page shows computed figures and names what is not measured', () => {
  const health = read(plain, 'health/index.html');
  assert.match(health, /Not measured: Widgetbook is not part of this build/);
  assert.match(health, /Unauthorized values/);
  for (const e of registry.components.flatMap((c) => c.exceptions)) assert.ok(health.includes(e.id));
});

test('under a base path every link, asset and preview carries it', () => {
  const page = read(based, 'components/button/index.html');
  assert.match(page, /<html[^>]*data-base="\/kit"/);
  assert.match(page, /href="\/kit\/components\/"/);
  assert.ok(page.includes('href="/kit/components/button/?scenario=button%2Fprimary"'));
  assert.match(page, /src="\/kit\/storybook\/iframe\.html\?id=button--primary/);
  assert.doesNotMatch(page, /(href|src)="\/(?!kit\/)[a-z_]/);
  for (const f of files(based).filter((x) => x.endsWith('.html') && !x.startsWith('storybook/') && !x.startsWith('widgetbook/'))) {
    assert.doesNotMatch(read(based, f), /(href|src)="\/(?!kit\/)[a-z_]/, f);
  }
  assert.match(read(based, 'widgetbook/index.html'), /<base href="\/kit\/widgetbook\/">/);
});

test('the library groups components and uses their symbols when no catalogues are built', () => {
  const index = read(plain, 'components/index.html');
  assert.match(index, /<h2 id="group-actions">Actions<\/h2>/);
  assert.match(index, /<p class="side-heading">Actions<\/p>/);
  assert.match(index, /class="tile-symbol"><span>Flutter<\/span>AppButton/);
  assert.doesNotMatch(index, /data-tile-preview=/);
});

test('the Button tile renders one Storybook frame per selection, in order, with base-prefixed theme URLs', () => {
  const index = read(based, 'components/index.html');
  assert.match(index, /<div class="tile-stage tile-stage--live tile-stage--multi" aria-hidden="true" inert/);
  const previews = [...index.matchAll(/data-tile-preview="([^"]+)"[^>]*>\s*<iframe title="([^"]+)"/g)];
  assert.deepEqual(previews.map(([, , title]) => title), [
    'Storybook rendering of button/secondary',
    'Storybook rendering of button/primary',
  ]);
  for (const [i, [, urls]] of previews.entries()) {
    const variant = ['secondary', 'primary'][i];
    const prefix = `/kit/storybook/iframe.html?id=button--${variant}&viewMode=story&globals=theme:`;
    assert.deepEqual(JSON.parse(urls.replaceAll('&quot;', '"').replaceAll('&amp;', '&')), {
      light: `${prefix}light`,
      dark: `${prefix}dark`,
    });
  }
});

test('tile selection skips unavailable scenarios, excludes unselected scenarios and keeps the legacy defaults', () => {
  const button = (storybookDir, widgetbookDir) => loadModel({ root: ROOT, storybookDir, widgetbookDir })
    .components.find((component) => component.id === 'button');
  const selections = (component) => tileRenderings(component).map(({ platform, scenario }) => [platform, scenario]);

  assert.deepEqual(selections(button(secondaryStorybook, widgetbook)), [
    ['web', 'button/secondary'],
    ['flutter', 'button/primary'],
  ]);

  const partial = button(storybook, null);
  assert.deepEqual(selections(partial), [['web', 'button/primary']]);
  partial.contract.tileScenarios = ['button/secondary'];
  assert.deepEqual(selections(partial), []);

  const complete = button(completeStorybook, widgetbook);
  complete.contract.tileScenarios = ['button/secondary'];
  assert.deepEqual(selections(complete), [['web', 'button/secondary']]);

  for (const [story, widget, expected] of [
    [completeStorybook, widgetbook, [['web', 'button/primary']]],
    [null, widgetbook, [['flutter', 'button/primary']]],
    [null, null, []],
  ]) {
    const component = button(story, widget);
    delete component.contract.tileScenarios;
    assert.deepEqual(selections(component), expected);
  }
});

test('the icon in design.config.json is the brand and the favicon', () => {
  const page = read(plain, 'components/index.html');
  assert.match(page, /<a class="brand brand--icon" href="\/"><img class="brand-icon" src="\/brand-icon\.svg" alt="Example design system"/);
  assert.match(page, /<link rel="icon" href="\/brand-icon\.svg">/);
  assert.doesNotMatch(page, /class="brand-mark"/);
  assert.ok(files(plain).includes('brand-icon.svg'));
  assert.match(read(based, 'index.html'), /src="\/kit\/brand-icon\.svg"/);
});

test('the overview names the repository from design.config.json', () => {
  assert.match(read(plain, 'index.html'), /<h1[^>]*>Example design system<\/h1>/);
  assert.match(read(plain, 'index.html'), /<title>Overview · Example design system<\/title>/);
});

export { full, plain };

test('pattern cards embed only exact catalogue manifest matches and retain their text', () => {
  const noManifest = writeCatalogueFixtures(path.join(work, 'no-manifest'), registry, { manifest: false });
  const noPattern = writeCatalogueFixtures(path.join(work, 'no-pattern'), registry, { pattern: false });
  const pattern = registry.patterns.find((entry) => entry.id === 'one-primary-action');
  const { purpose } = JSON.parse(readFileSync(path.join(ROOT, pattern.contract), 'utf8'));
  const sb = (theme) => `/storybook/iframe.html?id=${patternStory}&viewMode=story&globals=theme:${theme}`;
  const wb = (theme) => `/widgetbook/#/?path=${patternUseCase}&theme=%7Bname%3A${theme === 'dark' ? 'Dark' : 'Light'}%7D&preview`;
  const cases = [
    [full, '', [sb, wb]],
    [based, '/kit', [sb, wb]],
    [plain, '', []],
    [build(path.join(work, 'web-only'), ['--storybook', storybook, '--widgetbook', noPattern.widgetbook]), '', [sb]],
    [build(path.join(work, 'flutter-only'), ['--storybook', 'none', '--widgetbook', widgetbook]), '', [wb]],
    [build(path.join(work, 'no-manifests'), ['--storybook', noManifest.storybook, '--widgetbook', noManifest.widgetbook]), '', []],
    [build(path.join(work, 'no-patterns'), ['--storybook', noPattern.storybook, '--widgetbook', noPattern.widgetbook]), '', []],
  ];
  for (const [dir, base, urls] of cases) {
    const page = read(dir, 'patterns/index.html');
    const card = page.match(/<li class="card">.*?<\/li>/s)[0];
    assert.ok(card.includes(`href="${base}/patterns/${pattern.id}/">${pattern.name}</a>`), dir);
    assert.ok(card.includes(purpose), dir);
    assert.ok(card.includes(`${pattern.kind} · uses ${pattern.components.join(', ')}`), dir);
    assert.equal([...card.matchAll(/<iframe\b/g)].length, urls.length, dir);
    assert.equal([...page.matchAll(/<iframe\b/g)].length, urls.length, dir);
    const destinations = [...card.matchAll(/data-tile-preview="([^"]*)"/g)].map(([, data]) =>
      JSON.parse(data.replaceAll('&quot;', '"').replaceAll('&amp;', '&')));
    assert.deepEqual(destinations, urls.map((url) => ({ dark: base + url('dark'), light: base + url('light') })), dir);
  }
  for (const page of ['components/index.html', 'components/button/index.html', 'coverage/index.html', 'health/index.html']) {
    assert.equal(read(full, page), read(cases.at(-1)[0], page), page);
  }
});
