# Flutter: tokens, scenarios and capture

`design visual --platforms flutter` runs the kit's `visual/capture/flutter.sh`
on `platforms.flutter.project` and `platforms.flutter.scenarios`: a
`flutter test` of the scenarios file with `VISUAL_CAPTURE_DIR` set. The
harness is the `design_capture` package (the kit's `flutter/` directory).

## Dependencies

In the project's `pubspec.yaml` (the app, the package that holds the
scenarios file), pinned to the same tag as the npm install:

```yaml
dev_dependencies:
  flutter_test:
    sdk: flutter
  design_capture:
    git:
      url: https://github.com/chalifour-dev/design-kit.git
      ref: vX.Y.Z
      path: flutter
```

Then `flutter pub get`. Set `platforms.flutter.version` in
`design.config.json` to the Flutter version the app builds with, so CI's
capture matches.

## Tokens

`design generate` writes the Dart tokens to `platforms.flutter.tokens`
(inside the component library). It defines `ColorTokens<Theme>`
(`ColorTokensDark`, `ColorTokensLight`), `ElevationTokens<Theme>`,
`SpaceTokens`, `RadiusTokens`, `TypeTokens`, `DurationTokens` and
`EasingTokens`, all `static const`.

Build the app's theme from them once, in the library (a `ThemeData` per
brightness, or a `ThemeExtension` carrying the semantic colours), and have
widgets read `Theme.of(context)`. In the adoption pull request the token
values equal the old theme's values, so swapping the theme's literals for
the token constants is a no-op visually; leave the widgets themselves for
later pull requests.

Commit the generated Dart. `design check` fails when it is stale.

## The scenarios file

`design init` wrote a stub at `platforms.flutter.scenarios`. Fill it in:

```dart
import 'package:design_capture/design_capture.dart';
import 'package:flutter/material.dart';
import 'package:acme_ui/acme_ui.dart';
import 'package:acme_app/settings/settings_screen.dart';

import '../fakes.dart';

void main() {
  runVisualCapture(
    // The same theme the app uses, for each brightness.
    theme: (brightness) => AcmeTheme.of(brightness),
    // One entry per registry scenario that lists flutter. A missing one fails.
    specimens: {
      'button/primary': (context) => AppButton(label: 'Save', variant: ButtonVariant.primary, onPressed: () {}),
      'button/secondary': (context) => AppButton(label: 'Cancel', onPressed: () {}),
    },
    screens: [
      VisualScreen(
        id: 'screen/settings',
        pump: (tester, surface, brightness) => tester.pumpWidget(
          MaterialApp(
            debugShowCheckedModeBanner: false,
            theme: AcmeTheme.of(brightness),
            home: captureBoundary(SettingsScreen(repository: FakeSettingsRepository())),
          ),
        ),
      ),
    ],
    // Only when the app's own text styles name no font family:
    // fonts: (theme) => theme.copyWith(textTheme: theme.textTheme.apply(fontFamily: 'Roboto')),
    // Known accessibility failures, keyed '<scenario id> <guideline>', with the reason.
    exceptions: const {},
  );
}
```

- **Specimens** are drawn at the top left on their own size, in light and
  dark. Give them real, short content and an `onPressed` (null renders
  disabled, which is a different scenario).
- **Screens** must wrap the screen in `captureBoundary(...)` inside the app
  shell, and use fakes: no network, no platform channels, no real clock.
  A widget that calls `DateTime.now()` needs an injected clock; a
  `CircularProgressIndicator` or other endless animation never settles and
  fails after ten seconds, so capture loading states with a static frame.
- **Themes.** The Flutter harness captures `Brightness.light` and
  `Brightness.dark` always. If the app has one theme, return it for both
  and tell the user the dark capture duplicates it.
- **Fonts.** The test engine has no system fonts. The harness loads Roboto
  and the Material and Lucide icon fonts. If the app bundles its own font in
  `pubspec.yaml`, it is available; if its text styles name no family, pass
  `fonts` so text isn't drawn as Ahem boxes.
- **Accessibility.** Each scenario is also checked for labelled tap
  targets, text contrast (WCAG AA), and 48dp tap targets on the phone and
  specimen surfaces. Fix failures in the component if it is a one-line
  change; otherwise add an `exceptions` entry with the reason and list it
  for the user as debt. Never add one silently.

## Contracts on Flutter

For each contracted widget, `platforms.flutter` in the contract is
`implemented` with `path` (the widget's file), `symbol` (the class) and
`catalogue` (its Widgetbook path, `<folder>/<component>` such as
`controls/appbutton`; write the path it would have if there's no
Widgetbook yet). Props the app passes to override styling are escape
hatches; `design check`'s usage step scans `platforms.flutter.app` for
calls that pass them.

## Check it locally

```bash
(cd <project> && flutter pub get)
npx design visual --platforms flutter --out /tmp/design-head
ls /tmp/design-head/flutter
```

Open `flutter/button/primary/specimen-light.png` and a screen's
`phone-dark.png`. Look for Ahem boxes (black rectangles instead of text),
a wrong theme, or an empty frame.
