// Turns an app's visual scenarios into tests. The app's test file lists what
// only it knows (its theme, which widget renders each registry scenario, and
// how to pump each screen with its fakes) and calls [runVisualCapture], which:
//
// - checks that every registry scenario with `flutter` in its platforms has a
//   specimen (the registry is found through design.config.json);
// - renders each specimen in light and dark, and each screen on a phone and a
//   desktop in light and dark, twice, failing when the two renders differ;
// - checks labels, text contrast and (on touch surfaces) tap targets
//   separately from the pixels;
// - writes the PNGs and flutter/manifest.json when VISUAL_CAPTURE_DIR is set.

import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'harness.dart';
import 'text_contrast_guideline.dart';

/// A full screen to capture, as its id (`screen/agents`) and how to pump it.
/// [pump] must put the screen inside [captureBoundary].
class VisualScreen {
  const VisualScreen({required this.id, required this.pump});

  final String id;
  final Future<void> Function(
    WidgetTester tester,
    VisualSurface surface,
    Brightness brightness,
  )
  pump;
}

/// The registry scenario ids with `flutter` in their platforms, read from the
/// registry design.config.json names (`<contracts>/build/registry.json`).
List<String> registryScenarios() {
  var dir = Directory.current.absolute;
  while (!File('${dir.path}/design.config.json').existsSync()) {
    if (dir.parent.path == dir.path) {
      throw StateError('No design.config.json above ${Directory.current.path}');
    }
    dir = dir.parent;
  }
  final config =
      jsonDecode(File('${dir.path}/design.config.json').readAsStringSync())
          as Map<String, dynamic>;
  final registry =
      jsonDecode(
            File(
              '${dir.path}/${config['contracts']}/build/registry.json',
            ).readAsStringSync(),
          )
          as Map<String, dynamic>;
  return [
    for (final c
        in (registry['components'] as List).cast<Map<String, dynamic>>())
      for (final s
          in (c['visualScenarios'] as List).cast<Map<String, dynamic>>())
        if ((s['platforms'] as List).contains('flutter')) s['id'] as String,
  ];
}

/// The guidelines a scenario must meet. The 48dp touch target applies where
/// a finger is the pointer; a desktop surface checks labels and contrast only.
///
/// Contrast is Flutter's `textContrastGuideline` sampled at a resolution
/// where a small glyph's stems are solid ink (`text_contrast_guideline.dart`).
List<(String, AccessibilityGuideline)> guidelinesFor(VisualSurface surface) => [
  ('labels', labeledTapTargetGuideline),
  ('contrast', sampledTextContrastGuideline),
  if (surface != VisualSurface.desktop)
    ('tap-targets', androidTapTargetGuideline),
];

/// Declares the capture tests.
///
/// - [theme]: the app's theme for a brightness, applied to every specimen.
/// - [specimens]: registry scenario id → the widget that renders it, drawn
///   at the top left of a [VisualSurface.specimen] surface.
/// - [screens]: full screens, captured on [VisualSurface.phone] and
///   [VisualSurface.desktop].
/// - [fonts]: renames the font family on the app's own theme text styles
///   (see [visualThemeFonts]); needed only when they name no family.
/// - [exceptions]: accessibility failures to skip until they are fixed, keyed
///   `<scenario id> <guideline>` with the reason. Never add one to land a new
///   screen.
void runVisualCapture({
  required ThemeData Function(Brightness brightness) theme,
  required Map<String, WidgetBuilder> specimens,
  List<VisualScreen> screens = const [],
  ThemeData Function(ThemeData theme)? fonts,
  Map<String, String> exceptions = const {},
}) {
  visualThemeFonts = fonts;
  final scenarios = [
    for (final id in registryScenarios())
      for (final b in Brightness.values)
        VisualScenario(
          id: id,
          surface: VisualSurface.specimen,
          brightness: b,
          pump: (tester) => tester.pumpWidget(
            MaterialApp(
              debugShowCheckedModeBanner: false,
              theme: theme(b),
              home: Align(
                alignment: Alignment.topLeft,
                child: captureBoundary(
                  Builder(
                    builder:
                        specimens[id] ??
                        (throw StateError(
                          'No specimen for registry scenario $id',
                        )),
                  ),
                ),
              ),
            ),
          ),
        ),
    for (final surface in [VisualSurface.phone, VisualSurface.desktop])
      for (final b in Brightness.values)
        for (final screen in screens)
          VisualScenario(
            id: screen.id,
            surface: surface,
            brightness: b,
            pump: (tester) => screen.pump(tester, surface, b),
          ),
  ];

  final rows = <Map<String, Object>>[];
  setUpAll(loadVisualFonts);
  tearDownAll(() => writeManifest(rows));

  for (final scenario in scenarios) {
    testWidgets(scenario.name, (tester) async {
      final png = await renderScenario(tester, scenario);
      rows.add(writeScenario(scenario, png));
    });

    // Accessibility is checked on its own, never inferred from pixels.
    for (final (name, guideline) in guidelinesFor(scenario.surface)) {
      final reason = exceptions['${scenario.id} $name'];
      testWidgets('${scenario.name} · $name', (tester) async {
        final semantics = tester.ensureSemantics();
        pinSurface(tester, scenario);
        await scenario.pump(tester);
        await settle(tester);
        await expectLater(tester, meetsGuideline(guideline));
        semantics.dispose();
      }, skip: reason != null);
    }
  }

  test('every scenario id is unique per surface and theme', () {
    final paths = scenarios.map((s) => s.path).toList();
    expect(paths.toSet().length, paths.length);
  });
}
