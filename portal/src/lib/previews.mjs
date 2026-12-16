// Where each platform's catalogue renders a registry visual scenario. This is
// the portal's only knowledge of the two catalogues' URL schemes; every page
// and test goes through it.
//
// Storybook (platforms.web.catalogue): the story id is the scenario id with
// its slash turned into `--` (`button/primary-disabled` →
// `button--primary-disabled`), and the `theme` global is the theme name.
//
// Widgetbook (platforms.flutter.catalogue): a build may ship
// `scenarios.json`, which maps each scenario id to its Widgetbook path and
// names the Widgetbook theme for each theme. Without it the path is
// the component's registry `platforms.flutter.catalogue` (`<folder>/<component>`)
// followed by the scenario id's second segment, lowercase with spaces as
// hyphens (`button/primary` with catalogue `controls/appbutton` →
// `controls/appbutton/primary`). The theme is the ThemeAddon's query group,
// the theme name in title case: `theme={name:Dark}`.
//
// URLs are relative to the portal root and start with `/`; pages prefix the
// portal's base path.

const SCENARIO_ID = /^([a-z0-9]+(?:-[a-z0-9]+)*)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

const THEME = /^[a-z]+$/;
export const PLATFORMS = ['flutter', 'web'];

/** Splits a scenario id into its component and scenario parts, or throws. */
export function parseScenarioId(scenarioId) {
  const match = SCENARIO_ID.exec(scenarioId);
  if (!match) throw new Error(`Not a scenario id: ${scenarioId}`);
  return { component: match[1], scenario: match[2] };
}

/** The Storybook story id for a scenario id. */
export function storyIdForScenario(scenarioId) {
  const { component, scenario } = parseScenarioId(scenarioId);
  return `${component}--${scenario}`;
}

/** The Storybook preview URL, relative to the portal root. */
export function storybookUrl(scenarioId, theme) {
  return storybookStoryUrl(storyIdForScenario(scenarioId), theme);
}

function storybookStoryUrl(storyId, theme) {
  if (!THEME.test(theme)) throw new Error(`Unknown theme: ${theme}`);
  return `/storybook/iframe.html?id=${storyId}&viewMode=story&globals=theme:${theme}`;
}

/** Widgetbook's node path for a scenario, from `scenarios.json` when given. */
export function widgetbookPath(scenarioId, catalogue, map = null) {
  const { scenario } = parseScenarioId(scenarioId);
  if (map?.scenarios && Object.hasOwn(map.scenarios, scenarioId)) return map.scenarios[scenarioId];
  if (!catalogue) throw new Error(`No Flutter catalogue path for ${scenarioId}`);
  return `${catalogue}/${scenario}`.replaceAll(' ', '-').toLowerCase();
}

/** The Widgetbook theme name for a portal theme. */
export function widgetbookTheme(theme, map = null) {
  if (!THEME.test(theme)) throw new Error(`Unknown theme: ${theme}`);
  return map?.theme?.[theme] ?? `${theme.charAt(0).toUpperCase()}${theme.slice(1)}`;
}

/** The Widgetbook preview URL (preview mode, no panels), relative to the portal root. */
export function widgetbookUrl(scenarioId, theme, catalogue, map = null) {
  return widgetbookPreviewUrl(widgetbookPath(scenarioId, catalogue, map), theme, map);
}

function widgetbookPreviewUrl(nodePath, theme, map) {
  const path = encodeURIComponent(nodePath).replaceAll('%2F', '/');
  const group = encodeURIComponent(`{name:${widgetbookTheme(theme, map)}}`);
  return `/widgetbook/#/?path=${path}&theme=${group}&preview`;
}

/**
 * Whether a supplied catalogue build renders the scenario: `true` when the
 * build's own index lists it, `false` when it does not, `null` when the build
 * is absent or carries no index to check against. Entries claimed by a
 * pattern preview count as missing for component scenarios.
 */
export function rendersScenario(build, platform, scenarioId, patternKeys) {
  if (!build?.present) return null;
  if (patternClaimsScenario(build, platform, scenarioId, patternKeys)) return false;
  if (platform === 'web') {
    if (!build.storyIds) return null;
    return build.storyIds.includes(storyIdForScenario(scenarioId));
  }
  if (!build.map?.scenarios) return null;
  return Object.hasOwn(build.map.scenarios, scenarioId);
}

export const patternPreviewKey = (patternId) => `pattern-${patternId}/default`;

function patternPreviewDestination(build, platform, key) {
  if (!build?.present) return null;
  if (platform === 'web') {
    // Pattern IDs follow the pattern contract schema independently of scenario IDs.
    const storyId = key.replace('/', '--');
    return build.storyIds?.includes(storyId) ? storyId : null;
  }
  const scenarios = build.map?.scenarios;
  const nodePath = scenarios && Object.hasOwn(scenarios, key) ? scenarios[key] : null;
  return typeof nodePath === 'string' && nodePath.trim() ? nodePath : null;
}

export function patternClaimsScenario(build, platform, scenarioId, patternKeys) {
  return patternKeys?.has(scenarioId) && patternPreviewDestination(build, platform, scenarioId) !== null;
}

/** Pattern cards require a positive manifest match on each platform. */
export function patternPreviews(patternId, builds, platforms, themes) {
  const key = patternPreviewKey(patternId);
  return ['web', 'flutter'].filter((platform) => platforms.includes(platform)).flatMap((platform) => {
    const build = builds[platform];
    const destination = patternPreviewDestination(build, platform, key);
    if (!destination) return [];
    return [{
      label: platform === 'web' ? 'Storybook' : 'Widgetbook',
      urls: Object.fromEntries(themes.map((theme) => [theme, platform === 'web'
        ? storybookStoryUrl(destination, theme)
        : widgetbookPreviewUrl(destination, theme, build.map)])),
    }];
  });
}
