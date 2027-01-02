import 'package:ferro_board_mobile/bridge/ferro_bridge.dart';
import 'package:ferro_board_mobile/bridge/mobile_secret_store.dart';
import 'package:ferro_board_mobile/bridge/models.dart';
import 'package:ferro_board_mobile/features/workspace/workspace_controller.dart';
import 'package:ferro_board_mobile/l10n/strings.dart';
import 'package:ferro_board_mobile/main.dart';
import 'package:ferro_board_mobile/sync/sync_controller.dart';
import 'package:ferro_board_mobile/theme/ferro_theme.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

ProviderContainer _createContainer({
  FerroThemeMode mode = FerroThemeMode.glassDark,
  AppLocale locale = AppLocale.vi,
}) {
  final c = ProviderContainer(
    overrides: [
      ferroRepositoryProvider.overrideWithValue(InMemoryFerroVaultRepository()),
      secretStoreProvider.overrideWithValue(InMemorySecretStore()),
    ],
  );
  c.read(themeModeProvider.notifier).setMode(mode);
  c.read(localeProvider.notifier).setLocale(locale);
  return c;
}

/// Bounded pump helper (FerroPetAvatar uses a repeating blink animation so pumpAndSettle never terminates).
Future<void> _settleFrames(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 120));
  await tester.pump(const Duration(milliseconds: 120));
}

void main() {
  final viewports = const <Size>[
    Size(390, 812), // Compact Phone
    Size(768, 1024), // Medium Tablet Portrait
    Size(1080, 760), // Expanded Tablet Landscape
  ];

  for (final mode in FerroThemeMode.values) {
    for (final vp in viewports) {
      testWidgets(
        '0 overflow across 4 tabs & overlays on ${mode.name} @ ${vp.width.toInt()}x${vp.height.toInt()}',
        (tester) async {
          final errors = <String>[];
          final prevOnError = FlutterError.onError;
          String phase = 'init';
          FlutterError.onError = (details) {
            errors.add('[$phase] ${details.exceptionAsString()}');
            prevOnError?.call(details);
          };

          tester.view.physicalSize = vp;
          tester.view.devicePixelRatio = 1.0;
          addTearDown(() {
            tester.view.resetPhysicalSize();
            tester.view.resetDevicePixelRatio();
            FlutterError.onError = prevOnError;
          });

          final container = _createContainer(mode: mode);
          addTearDown(container.dispose);

          await tester.pumpWidget(
            UncontrolledProviderScope(
              container: container,
              child: const FerroBoardApp(),
            ),
          );
          await _settleFrames(tester);

          // Cycle all 4 tabs: Home, Board, Docs, Focus
          for (final tab in [0, 1, 2, 3]) {
            phase = 'tab-$tab';
            container.read(workspaceProvider.notifier).setTab(tab);
            await _settleFrames(tester);
          }

          // Open TaskDetail via Riverpod state on all viewports
          phase = 'task-detail';
          final firstTask = container.read(workspaceProvider).tasks.first;
          container.read(workspaceProvider.notifier).selectTask(firstTask.id);
          await _settleFrames(tester);
          container.read(workspaceProvider.notifier).selectTask(null);
          await _settleFrames(tester);

          // Open LAN Settings overlay
          phase = 'lan-settings';
          final settingsBtn = find.byIcon(LucideIcons.settings2);
          if (settingsBtn.evaluate().isNotEmpty) {
            await tester.tap(settingsBtn.first);
            await _settleFrames(tester);
            final closeBtn = find.byIcon(LucideIcons.x);
            if (closeBtn.evaluate().isNotEmpty) {
              await tester.tap(closeBtn.first);
              await _settleFrames(tester);
            }
          }

          FlutterError.onError = prevOnError;
          expect(
            errors.where((e) => e.contains('RenderFlex overflowed')).toList(),
            isEmpty,
            reason: 'RenderFlex overflow:\n${errors.join('\n')}',
          );
          expect(errors, isEmpty, reason: 'Unexpected Flutter errors:\n${errors.join('\n')}');
        },
      );
    }
  }

  testWidgets('Tablet rotation preserves selectedTaskId between Medium and Expanded',
      (tester) async {
    tester.view.physicalSize = const Size(768, 1024);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final container = _createContainer();
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(container: container, child: const FerroBoardApp()),
    );
    await _settleFrames(tester);

    final fb12 = container.read(workspaceProvider).taskByCode('FB-12')!;
    container.read(workspaceProvider.notifier).selectTask(fb12.id);
    await _settleFrames(tester);
    expect(find.text('FB-12'), findsWidgets);

    // Rotate to Expanded 1080x760
    tester.view.physicalSize = const Size(1080, 760);
    await _settleFrames(tester);
    expect(container.read(workspaceProvider).selectedTaskId, fb12.id);
    expect(find.text('FB-12'), findsWidgets);

    // Rotate back to Medium 768x1024
    tester.view.physicalSize = const Size(768, 1024);
    await _settleFrames(tester);
    expect(container.read(workspaceProvider).selectedTaskId, fb12.id);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Approving ferro_pet_ask moves FB-12 to Review and updates Docs chip live',
      (tester) async {
    tester.view.physicalSize = const Size(1080, 760);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final container = _createContainer();
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(container: container, child: const FerroBoardApp()),
    );
    await _settleFrames(tester);

    // Open Docs tab -> verify FB-12 live chip shows 'doing'
    container.read(workspaceProvider.notifier).setTab(2);
    await _settleFrames(tester);
    expect(
      find.byWidgetPredicate((w) => w is Text && (w.data ?? '').contains('FB-12 · doing')),
      findsWidgets,
    );

    // Approve Pet Ask for FB-12 -> Review
    await container.read(petChatProvider.notifier).respondToAsk('msg-ask-fb12', 'Duyệt → Review');
    await _settleFrames(tester);
    expect(
      find.byWidgetPredicate((w) => w is Text && (w.data ?? '').contains('FB-12 · review')),
      findsWidgets,
    );
    expect(tester.takeException(), isNull);
  });
}
