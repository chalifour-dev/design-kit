// Flutter's `textContrastGuideline`, sampled at a resolution where a glyph's
// stems have solid pixels.
//
// `MinimumTextContrastGuideline` renders the screen at one pixel per logical
// pixel, takes the colours inside each label's paint bounds, splits them by
// lightness and compares the most frequent light colour with the most
// frequent dark one. At 12–13px a regular-weight stem is about one pixel
// wide, so whether any pixel is fully covered by ink depends on where the
// glyph falls on the pixel grid and on the rasteriser's antialiasing. With
// Linux's grayscale antialiasing the most frequent "ink" colour is often a
// half-covered edge pixel, and plain `ink` on `void_` (17.8:1) measures as
// low as 1.4:1; the same check on macOS passes. That is a sampling artefact,
// not the contrast a reader sees.
//
// This guideline is the same check (same nodes, same text lookup, same
// bounds, same mode-of-light-and-dark report, same WCAG thresholds) with one
// difference: it renders at [MinimumTextContrastSampledGuideline.samplesPerLogicalPixel]
// pixels per logical pixel, so each stem has fully covered pixels and the
// mode lands on the colour the text is painted in. It still reads only
// pixels, so opacity, overlays and the real background count.

import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';

/// [textContrastGuideline], sampled at [MinimumTextContrastSampledGuideline.samplesPerLogicalPixel].
const AccessibilityGuideline sampledTextContrastGuideline =
    MinimumTextContrastSampledGuideline();

class MinimumTextContrastSampledGuideline extends AccessibilityGuideline {
  const MinimumTextContrastSampledGuideline();

  /// Rendered pixels per logical pixel. At 4 a 12px regular stem is about
  /// four pixels wide, so its middle pixels are solid ink on every
  /// rasteriser and at every subpixel offset.
  static const double samplesPerLogicalPixel = 4;

  // Flutter's MinimumTextContrastGuideline thresholds, copied because they
  // are visible only to test files and this guideline ships in a package.
  static const int _largeTextMinimumSize = 18;
  static const int _boldTextMinimumSize = 14;
  static const double _minimumRatioNormalText = 4.5;
  static const double _minimumRatioLargeText = 3.0;
  static const double _defaultFontSize = 12;
  static const double _tolerance = -0.01;

  @override
  String get description => 'Text contrast should follow WCAG guidelines';

  @override
  Future<Evaluation> evaluate(WidgetTester tester) async {
    var result = const Evaluation.pass();
    for (final renderView in tester.binding.renderViews) {
      final layer = renderView.debugLayer! as OffsetLayer;
      final root = renderView.owner!.semanticsOwner!.rootSemanticsNode!;
      final pixels = await _render(tester, renderView, layer);
      result += _evaluateNode(root, renderView, pixels);
    }
    return result;
  }

  /// The light and dark colours this guideline reads for the text [finder]
  /// matches, for tests of the guideline itself.
  @visibleForTesting
  static Future<ContrastReport> sample(
    WidgetTester tester,
    Finder finder,
  ) async {
    final renderView = tester.binding.renderViews.first;
    final pixels = await _render(
      tester,
      renderView,
      renderView.debugLayer! as OffsetLayer,
    );
    final box = tester.renderObject<RenderBox>(finder);
    final bounds = MatrixUtils.transformRect(
      box.getTransformTo(null),
      box.paintBounds.inflate(4),
    );
    return ContrastReport.fromHistogram(pixels.histogram(_scale(bounds)));
  }

  static Rect _scale(Rect logical) => Rect.fromLTRB(
    logical.left * samplesPerLogicalPixel,
    logical.top * samplesPerLogicalPixel,
    logical.right * samplesPerLogicalPixel,
    logical.bottom * samplesPerLogicalPixel,
  );

  static Future<_Pixels> _render(
    WidgetTester tester,
    RenderView renderView,
    OffsetLayer layer,
  ) async {
    late final int width;
    late final int height;
    final bytes = await tester.binding.runAsync<ByteData?>(() async {
      final image = await layer.toImage(
        renderView.paintBounds,
        pixelRatio:
            samplesPerLogicalPixel / renderView.flutterView.devicePixelRatio,
      );
      width = image.width;
      height = image.height;
      final data = await image.toByteData();
      image.dispose();
      return data;
    });
    return _Pixels(bytes!, width, height);
  }

  Evaluation _evaluateNode(
    SemanticsNode node,
    RenderView renderView,
    _Pixels pixels,
  ) {
    var result = const Evaluation.pass();
    final disabled = node.flagsCollection.isEnabled == ui.Tristate.isFalse;
    if (node.isInvisible ||
        node.isMergedIntoParent ||
        node.flagsCollection.isHidden ||
        disabled) {
      return result;
    }
    node.visitChildren((child) {
      result += _evaluateNode(child, renderView, pixels);
      return true;
    });
    final data = node.getSemanticsData();
    if (data.flagsCollection.scopesRoute ||
        (data.label.trim().isEmpty && data.value.trim().isEmpty)) {
      return result;
    }
    final text = data.label.isEmpty ? data.value : data.label;
    for (final element in find.text(text).hitTestable().evaluate()) {
      result += _evaluateElement(node, element, renderView, pixels);
    }
    return result;
  }

  Evaluation _evaluateElement(
    SemanticsNode node,
    Element element,
    RenderView renderView,
    _Pixels pixels,
  ) {
    final renderBox = element.renderObject;
    if (renderBox is! RenderBox) {
      throw StateError('Unexpected renderObject type: $renderBox');
    }
    final globalTransform = renderBox.getTransformTo(null);
    final logicalBounds = MatrixUtils.transformRect(
      globalTransform,
      renderBox.paintBounds.inflate(4),
    );

    // Skip text that does not belong to this node, as Flutter's check does.
    final rootTransform = Matrix4.identity();
    renderView.applyPaintTransform(renderView.child!, rootTransform);
    rootTransform.multiply(globalTransform);
    final screenBounds = MatrixUtils.transformRect(
      rootTransform,
      renderBox.paintBounds,
    );
    var nodeBounds = node.rect;
    for (SemanticsNode? n = node; n != null; n = n.parent) {
      final transform = n.transform;
      if (transform != null) {
        nodeBounds = MatrixUtils.transformRect(transform, nodeBounds);
      }
    }
    final overlap = nodeBounds.intersect(screenBounds);
    if (overlap.width <= 0 || overlap.height <= 0) {
      return const Evaluation.pass();
    }

    final widget = element.widget;
    final TextStyle style;
    if (widget is Text) {
      final inherited = DefaultTextStyle.of(element).style;
      style = widget.style == null || widget.style!.inherit
          ? inherited.merge(widget.style)
          : widget.style!;
    } else if (widget is EditableText) {
      style = widget.style;
    } else {
      throw StateError('Unexpected widget type: ${widget.runtimeType}');
    }

    final view = renderView.flutterView;
    final logicalSize = view.physicalSize / view.devicePixelRatio;
    if (logicalBounds.top < -50 ||
        logicalBounds.left < -50 ||
        logicalBounds.bottom > logicalSize.height + 50 ||
        logicalBounds.right > logicalSize.width + 50) {
      return const Evaluation.pass();
    }

    final histogram = pixels.histogram(_scale(logicalBounds));
    if (histogram.isEmpty) return const Evaluation.pass();

    final report = ContrastReport.fromHistogram(histogram);
    final ratio = report.ratio;
    final target = targetRatio(
      style.fontSize,
      bold: style.fontWeight == FontWeight.bold,
    );
    if (ratio - target >= _tolerance) return const Evaluation.pass();
    return Evaluation.fail(
      '$node:\n'
      'Expected contrast ratio of at least $target '
      'but found ${ratio.toStringAsFixed(2)} '
      'for a font size of ${style.fontSize}.\n'
      'The computed colors was:\n'
      'light - ${report.light}, dark - ${report.dark}\n'
      'See also: '
      'https://www.w3.org/TR/UNDERSTANDING-WCAG20/visual-audio-contrast-contrast.html',
    );
  }

  /// The WCAG AA ratio for text of [fontSize], as Flutter's check uses.
  static double targetRatio(double? fontSize, {required bool bold}) {
    final size = fontSize ?? _defaultFontSize;
    return (bold && size >= _boldTextMinimumSize) ||
            size >= _largeTextMinimumSize
        ? _minimumRatioLargeText
        : _minimumRatioNormalText;
  }
}

/// The most frequent light and dark colours in a histogram, split at its
/// mean HSL lightness: Flutter's `_ContrastReport`.
class ContrastReport {
  const ContrastReport(this.light, this.dark);

  factory ContrastReport.fromHistogram(Map<Color, int> histogram) {
    var total = 0.0;
    var count = 0;
    histogram.forEach((color, n) {
      total += HSLColor.fromColor(color).lightness * n;
      count += n;
    });
    final mean = total / count;
    MapEntry<Color, int>? light;
    MapEntry<Color, int>? dark;
    for (final entry in histogram.entries) {
      if (HSLColor.fromColor(entry.key).lightness <= mean) {
        if (entry.value > (dark?.value ?? 0)) dark = entry;
      } else if (entry.value > (light?.value ?? 0)) {
        light = entry;
      }
    }
    return ContrastReport(light?.key ?? dark!.key, dark?.key ?? light!.key);
  }

  final Color light;
  final Color dark;

  double get ratio =>
      (light.computeLuminance() + 0.05) / (dark.computeLuminance() + 0.05);
}

class _Pixels {
  const _Pixels(this.data, this.width, this.height);

  final ByteData data;
  final int width;
  final int height;

  Map<Color, int> histogram(Rect bounds) {
    final clipped = bounds.intersect(
      Rect.fromLTWH(0, 0, width.toDouble(), height.toDouble()),
    );
    if (clipped.isEmpty) return const {};
    final counts = <int, int>{};
    for (var y = clipped.top.floor(); y < clipped.bottom.ceil(); y++) {
      for (var x = clipped.left.floor(); x < clipped.right.ceil(); x++) {
        final rgba = data.getUint32((y * width + x) * 4);
        counts.update(rgba, (n) => n + 1, ifAbsent: () => 1);
      }
    }
    return counts.map(
      (rgba, n) => MapEntry(Color((rgba << 24) | (rgba >> 8) & 0xFFFFFFFF), n),
    );
  }
}
