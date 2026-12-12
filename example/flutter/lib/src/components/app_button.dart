import 'package:flutter/material.dart';

/// The example's button: see design-system/contracts/components/button.json.
class AppButton extends StatelessWidget {
  const AppButton({super.key, required this.label, this.onPressed, this.padding});

  final String label;
  final VoidCallback? onPressed;

  /// Escape hatch: see the contract's exceptions.
  final EdgeInsets? padding;

  @override
  Widget build(BuildContext context) => FilledButton(
    onPressed: onPressed,
    style: padding == null ? null : FilledButton.styleFrom(padding: padding),
    child: Text(label),
  );
}
