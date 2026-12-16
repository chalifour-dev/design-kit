import 'package:flutter/material.dart';
import 'package:widgetbook/widgetbook.dart';

import 'app_button.dart';

void main() {
  runApp(
    Widgetbook.material(
      directories: [
        WidgetbookFolder(
          name: 'Patterns',
          children: [
            WidgetbookComponent(
              name: 'One primary action',
              useCases: [
                WidgetbookUseCase(
                  name: 'Profile settings',
                  builder: (context) => Scaffold(
                    body: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            'Profile settings',
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 4,
                            children: [
                              AppButton(
                                label: 'Save changes',
                                onPressed: () {},
                              ),
                              OutlinedButton(
                                onPressed: () {},
                                child: const Text('Cancel'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ],
      addons: [
        MaterialThemeAddon(
          themes: [
            WidgetbookTheme(name: 'Light', data: ThemeData.light()),
            WidgetbookTheme(name: 'Dark', data: ThemeData.dark()),
          ],
        ),
      ],
    ),
  );
}
