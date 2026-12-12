// The deterministic capture harness behind the visual pipeline.
//
// A scenario renders a real widget or screen into a [RepaintBoundary] with a
// pinned surface (logical size, device pixel ratio, theme, text scale, locale,
// reduced motion), real fonts and settled frames, and exports its pixels as a
// PNG. Nothing here compares images: the visual pipeline renders the base and
// the candidate separately and diffs them in a trusted job. A committed golden
// is never the approval, so this harness writes no golden files and
// `--update-goldens` has nothing to update.
//
// Run it through `design visual --platforms flutter --out <dir>`
// (capture/flutter.sh), which sets `VISUAL_CAPTURE_DIR`. Without it the
// scenarios still render (twice, to catch nondeterminism) and only the PNGs
// are skipped.

import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:crypto/crypto.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// The surface a scenario renders on.
class VisualSurface {
  const VisualSurface(this.name, this.size, this.devicePixelRatio);

  /// Stable name used in the scenario's output path.
  final String name;

  /// Logical size in dp.
  final Size size;
  final double devicePixelRatio;

  /// A phone in portrait, as the web harness's 390×844 viewport.
  static const phone = VisualSurface('phone', Size(390, 844), 2);

  /// A desktop window, as the web harness's 1440×900 viewport.
  static const desktop = VisualSurface('desktop', Size(1440, 900), 1);

  /// A component specimen: wide enough for any library control, then
  /// trimmed to the specimen by its own [RepaintBoundary].
  static const specimen = VisualSurface('specimen', Size(480, 320), 2);

  Map<String, Object> toJson() => {
    'name': name,
    'width': size.width,
    'height': size.height,
    'devicePixelRatio': devicePixelRatio,
  };
}

/// One rendered state: a registry scenario id (`button/primary`) or a screen
/// (`screen/agents`), on one surface, in one theme.
class VisualScenario {
  const VisualScenario({
    required this.id,
    required this.surface,
    required this.brightness,
    required this.pump,
    this.textScale = 1,
    this.locale = const Locale('en', 'US'),
  });

  /// The registry visual scenario or screen id, shared with the web harness.
  final String id;
  final VisualSurface surface;
  final Brightness brightness;
  final double textScale;
  final Locale locale;

  /// Pumps the scenario. The widget it pumps must contain [captureKey] on a
  /// [RepaintBoundary]; [captureBoundary] wraps a widget in one.
  final Future<void> Function(WidgetTester tester) pump;

  String get theme => brightness.name;

  /// `flutter/button/primary/specimen-light`: where the PNG goes, relative to
  /// the capture directory. Base and candidate use the same path.
  String get path => 'flutter/$id/${surface.name}-$theme';

  String get name => '$id · ${surface.name} · $theme';
}

/// The [RepaintBoundary] a scenario's pixels come from.
const captureKey = ValueKey('visual-capture');

/// The output directory, or null to render without writing.
final String? captureDir = Platform.environment['VISUAL_CAPTURE_DIR'];

/// Loads the fonts the screens ask for, so text renders as glyphs, not the
/// test engine's Ahem boxes. Call once, from `setUpAll`.
///
/// - Every family in the bundle's `FontManifest.json`: the app's own fonts
///   and icon fonts, and MaterialIcons.
/// - Roboto from the pinned Flutter SDK, as `Roboto` and as `monospace`
///   (the family `meta` asks for). The SDK version pins the bytes.
///
/// The test engine draws text with no family in Ahem whatever is loaded, so
/// a scenario also wraps its content in [VisualFonts], which names Roboto on
/// the theme's text styles and the ambient default text style.
Future<void> loadVisualFonts() async {
  final manifest =
      jsonDecode(await rootBundle.loadString('FontManifest.json')) as List;
  for (final family in manifest.cast<Map<String, dynamic>>()) {
    final loader = FontLoader(family['family'] as String);
    for (final font in (family['fonts'] as List).cast<Map<String, dynamic>>()) {
      loader.addFont(rootBundle.load(font['asset'] as String));
    }
    await loader.load();
  }
  final sdk = Platform.environment['FLUTTER_ROOT'];
  if (sdk == null) throw StateError('FLUTTER_ROOT is not set');
  final dir = '$sdk/bin/cache/artifacts/material_fonts';
  for (final family in [visualFontFamily, 'monospace']) {
    final loader = FontLoader(family);
    for (final weight in ['Light', 'Regular', 'Medium', 'Bold']) {
      final file = File('$dir/Roboto-$weight.ttf');
      loader.addFont(
        Future.value(ByteData.sublistView(file.readAsBytesSync())),
      );
    }
    await loader.load();
  }
}

/// The family every scenario's text is drawn in.
const visualFontFamily = 'Roboto';

/// Names [visualFontFamily] on text the app's own theme classes style.
/// Material's text theme and the default text style are covered already; an
/// app whose components read styles from a [ThemeExtension] with no font
/// family passes this to [runVisualCapture] to rename the family there.
/// Set by [runVisualCapture].
ThemeData Function(ThemeData theme)? visualThemeFonts;

/// Names [visualFontFamily] on the ambient Material text theme, the default
/// text style and (through [visualThemeFonts]) the app's own text styles, so
/// text the app leaves to the platform default renders in a real font under
/// the test engine. On a phone or a Mac the app itself gets the system font;
/// that difference is why the capture is a review aid and never a substitute
/// for native verification.
class VisualFonts extends StatelessWidget {
  const VisualFonts({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context).copyWith(
      textTheme: Theme.of(
        context,
      ).textTheme.apply(fontFamily: visualFontFamily),
    );
    return Theme(
      data: visualThemeFonts?.call(theme) ?? theme,
      child: DefaultTextStyle.merge(
        style: const TextStyle(fontFamily: visualFontFamily),
        child: child,
      ),
    );
  }
}

/// [child] in the [RepaintBoundary] a scenario's pixels come from, with
/// [VisualFonts]. A screen's pump puts this inside its app shell.
Widget captureBoundary(Widget child) => RepaintBoundary(
  key: captureKey,
  child: VisualFonts(child: child),
);

/// Pins the surface, text scale, locale and reduced motion for [scenario].
void pinSurface(WidgetTester tester, VisualScenario scenario) {
  final view = tester.view;
  final dispatcher = tester.platformDispatcher;
  view.physicalSize = scenario.surface.size * scenario.surface.devicePixelRatio;
  view.devicePixelRatio = scenario.surface.devicePixelRatio;
  dispatcher.textScaleFactorTestValue = scenario.textScale;
  dispatcher.localeTestValue = scenario.locale;
  dispatcher.localesTestValue = [scenario.locale];
  dispatcher.platformBrightnessTestValue = scenario.brightness;
  // Reduced motion: transitions jump to their end, so a settled frame is the
  // final frame and not a sample of an animation.
  dispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
    disableAnimations: true,
    reduceMotion: true,
  );
  addTearDown(() {
    view.reset();
    dispatcher.clearAllTestValues();
  });
}

/// Pumps until no frame is scheduled, failing rather than capturing a frame
/// that is still moving. An endless animation is a scenario bug: give it a
/// still state.
Future<void> settle(WidgetTester tester) async {
  await tester.pumpAndSettle(
    const Duration(milliseconds: 100),
    EnginePhase.sendSemanticsUpdate,
    const Duration(seconds: 10),
  );
}

/// Renders [scenario] twice from scratch and returns the PNG bytes. The two
/// renders must be byte-identical; a difference means the scenario reads a
/// clock, a random source or an unsettled animation, and the scenario fails
/// instead of producing a flaky image.
Future<Uint8List> renderScenario(
  WidgetTester tester,
  VisualScenario scenario,
) async {
  pinSurface(tester, scenario);
  Future<Uint8List> once() async {
    await tester.pumpWidget(const SizedBox());
    await scenario.pump(tester);
    await settle(tester);
    // Images and fonts decode on real async work.
    await tester.runAsync(() => Future<void>.delayed(Duration.zero));
    await settle(tester);
    return (await tester.runAsync(() => _png(tester, scenario)))!;
  }

  final first = await once();
  final second = await once();
  expect(
    sha256.convert(second).toString(),
    sha256.convert(first).toString(),
    reason: '${scenario.name} renders differently on a second identical run',
  );
  return first;
}

Future<Uint8List> _png(WidgetTester tester, VisualScenario scenario) async {
  final boundary = tester.renderObject<RenderRepaintBoundary>(
    find.byKey(captureKey),
  );
  final image = await boundary.toImage(
    pixelRatio: scenario.surface.devicePixelRatio,
  );
  try {
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    return bytes!.buffer.asUint8List();
  } finally {
    image.dispose();
  }
}

/// Writes [png] for [scenario] under [captureDir] and returns its manifest
/// row. Without a capture directory it only returns the row.
Map<String, Object> writeScenario(VisualScenario scenario, Uint8List png) {
  final hash = sha256.convert(png).toString();
  final dir = captureDir;
  if (dir != null) {
    File('$dir/${scenario.path}.png')
      ..createSync(recursive: true)
      ..writeAsBytesSync(png);
  }
  return {
    'id': scenario.id,
    'platform': 'flutter',
    'path': '${scenario.path}.png',
    'surface': scenario.surface.toJson(),
    'theme': scenario.theme,
    'textScale': scenario.textScale,
    'locale': scenario.locale.toLanguageTag(),
    'reducedMotion': true,
    'sha256': hash,
    'bytes': png.length,
  };
}

/// Writes `flutter/manifest.json`: every scenario this run rendered, so the
/// comparison can tell a removed scenario from one that failed to render.
void writeManifest(List<Map<String, Object>> rows) {
  final dir = captureDir;
  if (dir == null) return;
  rows.sort((a, b) => (a['path'] as String).compareTo(b['path'] as String));
  final manifest = {
    'platform': 'flutter',
    'renderer': {
      'flutter': Platform.environment['FLUTTER_VERSION'] ?? 'unknown',
      'dart': Platform.version.split(' ').first,
      'os': Platform.operatingSystem,
      'osVersion': Platform.operatingSystemVersion,
    },
    'sourceSha': Platform.environment['VISUAL_SOURCE_SHA'] ?? 'unknown',
    'scenarios': rows,
  };
  File('$dir/flutter/manifest.json')
    ..createSync(recursive: true)
    ..writeAsStringSync(
      '${const JsonEncoder.withIndent('  ').convert(manifest)}\n',
    );
}
