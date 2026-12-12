import 'package:flutter/material.dart';

import 'src/components/app_button.dart';

/// A dense toolbar: the one listed exception to the button's padding.
class Toolbar extends StatelessWidget {
  const Toolbar({super.key});

  @override
  Widget build(BuildContext context) => Row(
    children: [
      AppButton(label: 'Undo', padding: EdgeInsets.zero),
    ],
  );
}
