// Health figures come from the registry and the repository, never invented.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computeHealth, discoverFlutterComponents, discoverFlutterScreens, discoverUnauthorizedValues, discoverWebComponents, discoverWebScreens, inspectBuild, loadModel, sourceCommit } from '../src/lib/model.mjs';
import { tileRenderings } from '../src/lib/site.mjs';
import { writeCatalogueFixtures } from './catalogue-fixtures.mjs';

const registry = (components) => ({ components, patterns: [] });
const button = {
  id: 'button',
  platforms: {
    flutter: { status: 'implemented', symbol: 'AppButton' },
    web: { status: 'implemented', symbol: 'Button' },
  },
  visualScenarios: [
    { id: 'button/primary', platforms: ['flutter', 'web'] },
    { id: 'button/danger', platforms: ['flutter'] },
  ],
  exceptions: [{ id: 'x', path: 'a.dart', props: ['padding'] }],
};
const discovered = {
  flutter: [{ symbol: 'AppButton', path: 'a' }, { symbol: 'AppChip', path: 'b' }, { symbol: 'AppRow', path: 'c' }, { symbol: 'AppToggle', path: 'd' }],
  web: [{ symbol: 'Button', path: 'e' }],
};

test('registry coverage divides registered components by discovered ones', () => {
  const h = computeHealth({ registry: registry([button]), discovered, builds: { web: { present: false }, flutter: { present: false } } });
  assert.deepEqual([h.registryCoverage.flutter.numerator, h.registryCoverage.flutter.denominator, h.registryCoverage.flutter.percent], [1, 4, 25]);
  assert.deepEqual(h.registryCoverage.flutter.unregistered.map((c) => c.symbol), ['AppChip', 'AppRow', 'AppToggle']);
  assert.equal(h.registryCoverage.web.percent, 100);
});

test('scenario rendering is not measured without a catalogue build', () => {
  const h = computeHealth({ registry: registry([button]), discovered, builds: { web: { present: false }, flutter: { present: false } } });
  assert.equal(h.scenarioCoverage.flutter.scenarios, 2);
  assert.equal(h.scenarioCoverage.web.scenarios, 1);
  assert.equal(h.scenarioCoverage.flutter.rendered, null);
});

test('scenario rendering counts what the supplied build lists', () => {
  const builds = { web: { present: true, storyIds: [] }, flutter: { present: true, map: { scenarios: { 'button/primary': 'p' } } } };
  const h = computeHealth({ registry: registry([button]), discovered, builds });
  assert.deepEqual([h.scenarioCoverage.flutter.rendered.numerator, h.scenarioCoverage.flutter.rendered.denominator], [1, 2]);
  assert.equal(h.scenarioCoverage.web.rendered.numerator, 0);
});

test('a platform difference is documented only when the contract says why', () => {
  const noted = { ...button, visualScenarios: [...button.visualScenarios, { id: 'button/outline', platforms: ['flutter'], note: 'The website has no groups.' }] };
  const chip = { id: 'chip', platforms: { flutter: { status: 'implemented', symbol: 'AppChip' }, web: { status: 'planned' } }, visualScenarios: [], exceptions: [] };
  const toggle = { id: 'toggle', platforms: { flutter: { status: 'implemented', symbol: 'AppToggle' }, web: { status: 'not-applicable', note: 'No settings on the website.' } }, visualScenarios: [], exceptions: [] };
  const h = computeHealth({ registry: registry([noted, chip, toggle]), discovered, builds: { web: { present: false }, flutter: { present: false } } });
  assert.deepEqual(h.undocumentedDifferences.map((d) => d.scenario ?? d.component), ['chip', 'button/danger']);
  assert.deepEqual(h.documentedDifferences.map((d) => d.scenario ?? d.component), ['toggle', 'button/outline']);
  assert.deepEqual(h.exceptions.map((e) => `${e.component}:${e.id}`), ['button:x']);
});

test('template and full-screen coverage divide by the discovered screens', () => {
  const screens = {
    flutter: [
      { screen: 'AgentsScreen', template: 'LibraryScreen', scenarios: ['screen/agents', 'screen/agents-empty'] },
      { screen: 'SplashScreen', template: null, scenarios: [] },
    ],
    web: [],
  };
  const h = computeHealth({ registry: registry([button]), discovered: { ...discovered, screens }, builds: { web: { present: false }, flutter: { present: false } } });
  assert.deepEqual([h.templateCoverage.flutter.numerator, h.templateCoverage.flutter.denominator], [1, 2]);
  assert.deepEqual(h.templateCoverage.flutter.offTemplate.map((s) => s.screen), ['SplashScreen']);
  assert.deepEqual([h.screenCoverage.flutter.numerator, h.screenCoverage.flutter.scenarios], [1, 2]);
  assert.equal(h.screenCoverage.web.percent, null);
});

/** Writes [files] (repository path → contents) under a new temporary root. */
function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'portal-repo-'));
  // A monorepo layout (the CLI tests' fixture), so the paths below are where it looks.
  writeFileSync(path.join(root, 'design.config.json'), readFileSync(new URL('../../cli/test/fixtures/design.config.json', import.meta.url)));
  for (const [file, contents] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), contents);
  }
  return root;
}

test('a pattern claims its preview key only in catalogues with a matching entry', () => {
  const patternId = 'one-primary-action';
  const componentId = 'pattern-one-primary-action';
  const collision = `${componentId}/default`;
  const alternate = `${componentId}/secondary`;
  const platforms = ['web', 'flutter'];
  const component = {
    ...button,
    id: componentId,
    contract: `design-system/contracts/components/${componentId}.json`,
    platforms: { ...button.platforms, flutter: { ...button.platforms.flutter, catalogue: 'actions/preview-button' } },
    visualScenarios: [collision, alternate].map((id) => ({ id, platforms })),
  };
  const pattern = { id: patternId, contract: `design-system/contracts/patterns/${patternId}.json` };
  const root = fixture({
    'design-system/contracts/build/registry.json': JSON.stringify({ components: [component], patterns: [pattern] }),
    'design-system/tokens/build/css/tokens.css': readFileSync('design-system/tokens/build/css/tokens.css'),
    [component.contract]: JSON.stringify({ tileScenarios: [collision, alternate] }),
    [pattern.contract]: '{}',
  });
  // Put the alternate first so the fixture's omitted web scenario is the spare entry.
  const catalogue = registry([{ ...component, visualScenarios: [
    { id: alternate, platforms },
    { id: `${componentId}/spare`, platforms: ['web'] },
  ] }]);
  const { storybook, widgetbook } = writeCatalogueFixtures(path.join(root, 'catalogues'), catalogue);
  const model = loadModel({ root, storybookDir: storybook, widgetbookDir: widgetbook });
  assert.deepEqual(model.patterns[0].previews.map(({ label }) => label), ['Storybook', 'Widgetbook']);
  const [renderedComponent] = model.components;
  for (const platform of platforms) {
    const [reserved, available] = renderedComponent.scenarios.map((scenario) => scenario.previews[platform]);
    assert.deepEqual(reserved, { state: 'missing', urls: { dark: null, light: null } });
    assert.equal(available.state, 'embedded');
    assert.deepEqual(model.health.scenarioCoverage[platform].rendered, { numerator: 1, denominator: 2, percent: 50 });
  }
  assert.deepEqual(tileRenderings(renderedComponent).map(({ scenario }) => scenario), [alternate]);

  const legacy = writeCatalogueFixtures(path.join(root, 'legacy'), catalogue, { manifest: false });
  const unmatched = writeCatalogueFixtures(path.join(root, 'unmatched'), catalogue, { pattern: false });
  const registryFile = path.join(root, 'design-system/contracts/build/registry.json');
  for (const [platform, options, labels] of [
    ['web', { storybookDir: legacy.storybook, widgetbookDir: widgetbook }, ['Widgetbook']],
    ['flutter', { storybookDir: storybook, widgetbookDir: legacy.widgetbook }, ['Storybook']],
    ['web', { storybookDir: unmatched.storybook, widgetbookDir: widgetbook }, ['Widgetbook']],
    ['flutter', { storybookDir: storybook, widgetbookDir: unmatched.widgetbook }, ['Storybook']],
  ]) {
    const withPattern = loadModel({ root, ...options });
    writeFileSync(registryFile, JSON.stringify(registry([component])));
    const withoutPattern = loadModel({ root, ...options });
    writeFileSync(registryFile, JSON.stringify({ components: [component], patterns: [pattern] }));

    assert.deepEqual(withPattern.patterns[0].previews.map(({ label }) => label), labels);
    assert.deepEqual(withPattern.components[0].scenarios[0].previews[platform],
      withoutPattern.components[0].scenarios[0].previews[platform]);
    assert.deepEqual(withPattern.health.scenarioCoverage[platform], withoutPattern.health.scenarioCoverage[platform]);
  }
});

test('routed screens come from the router, with their template and screen scenarios', () => {
  const root = fixture({
    'apps/flutter/lib/config/router.dart': "GoRoute(builder: (c, s) => const AgentsScreen()),\n// GoRoute(builder: (c, s) => const OldScreen()),\nGoRoute(builder: (c, s) => SplashScreen(key: k)),\n",
    'apps/flutter/lib/ui/agents.dart': 'class AgentsScreen extends StatelessWidget {\n  build(c) => LibraryScreen(title: "Agents");\n}\n',
    'apps/flutter/lib/ui/splash.dart': 'class SplashScreen extends StatelessWidget {\n  // Not a SettingsScreen( template.\n  build(c) => const AppearanceSettingsScreen();\n}\n',
    'apps/flutter/test/visual/visual_scenarios_test.dart': "VisualScenario(id: 'screen/agents', pump: _screen(() => const AgentsScreen())),\nVisualScenario(id: 'screen/agents-empty', pump: _screen(() => const AgentsScreen(), agents: x)),\n",
    'apps/web/src/pages/index.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n",
    'apps/web/src/pages/about/index.astro': '<p>About</p>',
    'apps/web/src/pages/design/index.astro': '<p>Catalogue</p>',
    'apps/web/visual/screens.mjs': "export const screens = [{ id: 'screen/home', path: '/', themes: ['dark'] }];",
  });
  assert.deepEqual(discoverFlutterScreens(root), [
    { screen: 'AgentsScreen', path: 'apps/flutter/lib/ui/agents.dart', template: 'LibraryScreen', scenarios: ['screen/agents', 'screen/agents-empty'] },
    { screen: 'SplashScreen', path: 'apps/flutter/lib/ui/splash.dart', template: null, scenarios: [] },
  ]);
  assert.deepEqual(discoverWebScreens(root).map((s) => [s.screen, s.template, s.scenarios]), [
    ['/about/', null, []],
    ['/', 'Base', ['screen/home']],
  ]);
});

test('colour literals outside the tokens are counted; comments, transparent and generated files are not', () => {
  const root = fixture({
    'apps/flutter/lib/ui/a.dart': 'final a = Color(0xFF000000);\n// Color(0xFFFFFFFF)\nfinal b = Colors.transparent;\nfinal c = context.colors.ink;\nfinal d = Colors.black54;\n',
    'apps/flutter/lib/ui/previews/p.dart': 'final p = Color(0xFF000000);',
    'apps/flutter/packages/app_ui/lib/src/theme/tokens.g.dart': 'const ink = Color(0xFFFFFFFF);',
    'apps/web/src/pages/index.astro': '<meta name="theme-color" content="#08090A" />\n<a href="https://x.dev/#top">x</a>\n<style>#more { color: var(--ink); background: rgb(0 0 0); }</style>\n',
  });
  const values = discoverUnauthorizedValues(root);
  assert.deepEqual(values.flutter.map((v) => `${v.path}:${v.line} ${v.value}`), ['apps/flutter/lib/ui/a.dart:1 Color(0xFF000000)', 'apps/flutter/lib/ui/a.dart:5 Colors.black54']);
  assert.deepEqual(values.web.map((v) => `${v.line} ${v.value}`), ['1 #08090A', '3 rgb(']);
});

test('an empty denominator has no percentage', () => {
  const h = computeHealth({ registry: registry([]), discovered: { flutter: [], web: [] }, builds: { web: { present: false }, flutter: { present: false } } });
  assert.equal(h.registryCoverage.web.percent, null);
});

test('the example registry: every discovered component counts once', () => {
  const model = loadModel();
  assert.equal(model.health.registryCoverage.flutter.denominator, discoverFlutterComponents().length);
  assert.equal(model.health.registryCoverage.web.denominator, discoverWebComponents().length);
  assert.ok(model.health.registryCoverage.flutter.denominator > 0);
});

test('a catalogue build is present only with its entry file', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'portal-build-'));
  assert.equal(inspectBuild('web', dir).present, false);
  writeFileSync(path.join(dir, 'iframe.html'), '');
  writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ entries: { 'button--primary': {} } }));
  assert.deepEqual(inspectBuild('web', dir).storyIds, ['button--primary']);
  const wb = path.join(dir, 'wb');
  mkdirSync(wb);
  writeFileSync(path.join(wb, 'index.html'), '');
  assert.equal(inspectBuild('flutter', wb).map, null);
  assert.equal(inspectBuild('flutter', null).present, false);
});

test('SOURCE_SHA names the commit', () => {
  assert.equal(sourceCommit({ SOURCE_SHA: 'abc123' }), 'abc123');
  assert.match(sourceCommit({}) ?? '', /^[0-9a-f]{40}$/);
});

test('loading the model twice gives the same model', () => {
  assert.deepEqual(loadModel({ env: { SOURCE_SHA: 'x' } }), loadModel({ env: { SOURCE_SHA: 'x' } }));
});
