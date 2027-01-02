import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';
import 'bridge/ferro_bridge.dart';
import 'bridge/frb_generated/frb_generated.dart';
import 'features/native/native_channels.dart';
import 'features/shell/adaptive_shell.dart';
import 'features/workspace/workspace_controller.dart';
import 'theme/ferro_theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  FerroVaultRepository repo = InMemoryFerroVaultRepository();
  try {
    await RustLib.init();
    final appDir = await getApplicationDocumentsDirectory();
    repo = RustFerroVaultRepository(rootDir: appDir.path);
  } catch (_) {
    // Graceful fallback if native library is unavailable on host preview.
  }

  runApp(
    ProviderScope(
      overrides: [
        ferroRepositoryProvider.overrideWithValue(repo),
      ],
      child: const _ShareIntakeHost(child: FerroBoardApp()),
    ),
  );
}

class _ShareIntakeHost extends ConsumerStatefulWidget {
  const _ShareIntakeHost({required this.child});
  final Widget child;

  @override
  ConsumerState<_ShareIntakeHost> createState() => _ShareIntakeHostState();
}

class _ShareIntakeHostState extends ConsumerState<_ShareIntakeHost> {
  @override
  void initState() {
    super.initState();
    Future.microtask(_bindShares);
  }

  Future<void> _bindShares() async {
    final initial = await NativeChannels.consumeInitialShare();
    if (initial != null) await _handleShare(initial);
    NativeChannels.listenIncomingShares(_handleShare);
  }

  Future<void> _handleShare(Map<String, dynamic> payload) async {
    final kind = payload['kind'] as String?;
    if (kind == 'text') {
      final text = (payload['text'] as String?)?.trim() ?? '';
      if (text.isNotEmpty) {
        final firstLine = text.split('\n').first.trim();
        await ref.read(workspaceProvider.notifier).quickCreateTask(
              firstLine.length > 80 ? firstLine.substring(0, 80) : firstLine,
              notes: text,
            );
      }
    } else if (kind == 'image') {
      final path = payload['path'] as String?;
      if (path != null && path.isNotEmpty) {
        await ref.read(workspaceProvider.notifier).quickCreateTask(
              'Shared image',
              notes: 'WebP attachment cached at: $path',
            );
      }
    }
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class FerroBoardApp extends ConsumerWidget {
  const FerroBoardApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final mode = ref.watch(themeModeProvider);
    return MaterialApp(
      title: 'Ferro Board',
      debugShowCheckedModeBanner: false,
      theme: buildFerroTheme(mode),
      home: const AdaptiveAppShell(),
    );
  }
}
