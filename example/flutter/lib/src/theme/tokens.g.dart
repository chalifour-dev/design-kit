// GENERATED FILE. DO NOT EDIT.
// Source: design-system/tokens/src. Regenerate with `design generate`.
// Source hash: cbd2a744d7647e336b9cd895e05a2dbd0012bf319695a4baae9b972c35407619
//
// Lengths are logical pixels; letter spacing is in logical pixels (the
// source fraction times the font size); durations are milliseconds.
// Read these through the theme classes, never directly from a component.

import 'package:flutter/widgets.dart';

abstract final class DurationTokens {
  static const Duration fast = Duration(milliseconds: 120);
  static const Duration medium = Duration(milliseconds: 220);
}

abstract final class EasingTokens {
  static const Cubic standard = Cubic(0.2, 0.0, 0.0, 1.0);
}

abstract final class RadiusTokens {
  static const double sm = 4.0;
  static const double md = 8.0;
  static const double full = 999.0;
}

abstract final class SpaceTokens {
  static const double xs = 4.0;
  static const double sm = 8.0;
  static const double md = 12.0;
  static const double lg = 16.0;
  static const double xl = 24.0;
  static const double xxl = 32.0;
}

abstract final class TypeTokens {
  static const TextStyle title = TextStyle(
    fontSize: 20.0,
    fontWeight: FontWeight.w600,
    height: 1.25,
    letterSpacing: -0.2,
  );
  static const TextStyle body = TextStyle(
    fontSize: 16.0,
    fontWeight: FontWeight.w400,
    height: 1.5,
    letterSpacing: 0.0,
  );
  static const TextStyle label = TextStyle(
    fontSize: 14.0,
    fontWeight: FontWeight.w600,
    height: 1.25,
    letterSpacing: 0.0,
  );
}

abstract final class ColorTokensDark {
  static const Color canvas = Color(0xFF0C0E10);
  static const Color surface = Color(0xFF16191D);
  static const Color ink = Color(0xFFF5F6F7);
  static const Color ink2 = Color(0xFFB4B9C0);
  static const Color stroke = Color(0xFF3A3F47);
  static const Color accent = Color(0xFF5AA2FF);
  static const Color onAccent = Color(0xFF0C0E10);
  static const Color danger = Color(0xFFFF7A7A);
  static const Color success = Color(0xFF4FD18B);
  static const Color scrim = Color(0x99000000);
}

abstract final class ElevationTokensDark {
  static const List<BoxShadow> floating = <BoxShadow>[
    BoxShadow(
      blurRadius: 2.0,
      offset: Offset(0.0, 1.0),
      color: Color(0x66000000),
    ),
    BoxShadow(
      blurRadius: 32.0,
      offset: Offset(0.0, 12.0),
      spreadRadius: -10.0,
      color: Color(0xA6000000),
    ),
  ];
}

abstract final class ColorTokensLight {
  static const Color canvas = Color(0xFFFFFFFF);
  static const Color surface = Color(0xFFF5F6F7);
  static const Color ink = Color(0xFF16191D);
  static const Color ink2 = Color(0xFF6B727D);
  static const Color stroke = Color(0xFFE8EAED);
  static const Color accent = Color(0xFF1F5FD1);
  static const Color onAccent = Color(0xFFFFFFFF);
  static const Color danger = Color(0xFFC62828);
  static const Color success = Color(0xFF1B7F4B);
  static const Color scrim = Color(0x6609090B);
}

abstract final class ElevationTokensLight {
  static const List<BoxShadow> floating = <BoxShadow>[
    BoxShadow(
      blurRadius: 2.0,
      offset: Offset(0.0, 1.0),
      color: Color(0x0F09090B),
    ),
    BoxShadow(
      blurRadius: 32.0,
      offset: Offset(0.0, 12.0),
      spreadRadius: -10.0,
      color: Color(0x2E09090B),
    ),
  ];
}
