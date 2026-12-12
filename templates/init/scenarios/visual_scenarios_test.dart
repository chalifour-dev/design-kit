// The app's visual scenarios: `design visual --platforms flutter` runs this
// file with VISUAL_CAPTURE_DIR set and collects the PNGs and manifest.
//
// Every registry scenario with `flutter` in its platforms needs a specimen
// here, keyed by its id; a missing one fails the capture. Screens are full
// pages pumped with their fakes, captured on a phone and a desktop surface.
import 'package:design_capture/design_capture.dart';
import 'package:flutter/material.dart';

void main() {
  runVisualCapture(
    // The app's theme for each brightness.
    theme: (brightness) => ThemeData(brightness: brightness),
    specimens: {
      // 'button/primary': (context) => const AppButton(label: 'Save'),
    },
    screens: const [
      // VisualScreen(
      //   id: 'screen/home',
      //   pump: (tester, surface, brightness) => tester.pumpWidget(
      //     MaterialApp(home: captureBoundary(const HomeScreen())),
      //   ),
      // ),
    ],
  );
}
