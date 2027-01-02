import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../../bridge/mobile_secret_store.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../sync/sync_controller.dart';
import '../../sync/tls_pinning.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import '../workspace/workspace_controller.dart';

/// Unified LAN Sync, QR Pairing (with Vault ACL & Manual IP:Port fallback),
/// 4-preset Theme switcher, VI/EN toggle, and BYOK API Keystore panel.
class LanSettingsContent extends ConsumerStatefulWidget {
  const LanSettingsContent({super.key, required this.onClose});
  final VoidCallback onClose;

  @override
  ConsumerState<LanSettingsContent> createState() => _LanSettingsContentState();
}

class _LanSettingsContentState extends ConsumerState<LanSettingsContent> {
  final _qrInputCtrl = TextEditingController();
  final _manualIpCtrl = TextEditingController(text: '192.168.1.10:27443');
  final _manualFpCtrl = TextEditingController();
  final _apiKeyCtrl = TextEditingController();
  final Set<String> _selectedVaultIds = {'default'};
  String? _statusMsg;

  @override
  void dispose() {
    _qrInputCtrl.dispose();
    _manualIpCtrl.dispose();
    _manualFpCtrl.dispose();
    _apiKeyCtrl.dispose();
    super.dispose();
  }

  Future<void> _pairFromJson(String raw) async {
    try {
      final qr = await ref.read(ferroRepositoryProvider).parseQrPairing(raw);
      final ok = await ref
          .read(syncControllerProvider.notifier)
          .pairWithQr(qr, _selectedVaultIds.toList());
      if (!mounted) return;
      setState(() => _statusMsg = ok ? 'Paired OK' : ref.read(syncControllerProvider).lastError);
    } catch (e) {
      if (!mounted) return;
      setState(() => _statusMsg = redactSecrets(e.toString()));
    }
  }

  Future<void> _manualProbeConnect() async {
    final ipPort = _manualIpCtrl.text.trim();
    final fp = _manualFpCtrl.text.trim().toLowerCase();
    if (ipPort.isEmpty || !fp.startsWith('sha256:')) {
      setState(() => _statusMsg = 'Enter IP:Port and sha256:<fingerprint>');
      return;
    }
    final url = 'https://$ipPort';
    try {
      final health = await probePinnedHealth(url, fp);
      final hubName = (health['hubName'] as String?) ?? 'Ferro PC';
      setState(() => _statusMsg = 'TLS Pin verified: $hubName ($url)');
    } catch (e) {
      if (!mounted) return;
      setState(() => _statusMsg = redactSecrets(e.toString()));
    }
  }

  Future<void> _openQrCamera() async {
    final raw = await showDialog<String>(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.black,
        child: SizedBox(
          width: 320,
          height: 360,
          child: Stack(
            children: [
              MobileScanner(
                onDetect: (capture) {
                  final value = capture.barcodes.firstOrNull?.rawValue;
                  if (value != null && value.isNotEmpty) {
                    Navigator.of(ctx).pop(value);
                  }
                },
              ),
              Positioned(
                top: 8,
                right: 8,
                child: IconButton(
                  onPressed: () => Navigator.of(ctx).pop(),
                  icon: const Icon(LucideIcons.x, color: Colors.white),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    if (raw != null && raw.isNotEmpty) {
      _qrInputCtrl.text = raw;
      await _pairFromJson(raw);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final sync = ref.watch(syncControllerProvider);
    final themeMode = ref.watch(themeModeProvider);
    final locale = ref.watch(localeProvider);
    final vaults = ref.watch(availableVaultsProvider);
    final bottomInset = MediaQuery.viewInsetsOf(context).bottom;

    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 10, 10),
            child: Row(
              children: [
                Icon(LucideIcons.wifi, size: 17, color: t.accent),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    s.navSettings,
                    style: TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w700,
                      color: t.textPrimary,
                    ),
                  ),
                ),
                IconButton(
                  onPressed: widget.onClose,
                  icon: Icon(LucideIcons.x, size: 18, color: t.textMuted),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
          ),
          Divider(height: 1, thickness: 0.7, color: t.hairline),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Connection status & mDNS scan
                  FerroSurface(
                    radius: t.cardRadius,
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 8,
                              height: 8,
                              decoration: BoxDecoration(
                                color: sync.wsConnected
                                    ? t.success
                                    : (sync.pendingOpsCount > 0 ? t.warning : t.textMuted),
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                sync.isPaired
                                    ? '${sync.pairedHub!.hubName} (${sync.wsConnected ? "Live <30ms" : s.syncOffline})'
                                    : s.syncOffline,
                                style: t.mono(size: 12, color: t.textPrimary, weight: FontWeight.w600),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            FilledButton.tonalIcon(
                              onPressed: sync.scanningMdns
                                  ? null
                                  : () => ref.read(syncControllerProvider.notifier).scanMdns(),
                              icon: const Icon(LucideIcons.radar, size: 14),
                              label: Text(sync.scanningMdns ? '...' : s.scanLan),
                            ),
                            if (sync.isPaired) ...[
                              OutlinedButton.icon(
                                onPressed: () => ref.read(syncControllerProvider.notifier).syncNow(),
                                icon: const Icon(LucideIcons.refreshCw, size: 14),
                                label: Text(s.syncNow),
                              ),
                              TextButton(
                                onPressed: () =>
                                    ref.read(syncControllerProvider.notifier).disconnect(),
                                child: Text(s.disconnect, style: TextStyle(color: t.urgent)),
                              ),
                            ],
                          ],
                        ),
                        if (sync.discoveredHubs.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          for (final h in sync.discoveredHubs)
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Text(
                                '${h.instanceName} · ${h.host}:${h.port} (${h.fpShort})',
                                style: t.mono(size: 11, color: t.accent),
                              ),
                            ),
                        ],
                      ],
                    ),
                  ),

                  const SizedBox(height: 14),
                  Text(s.selectVaults, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: t.textSecondary)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      for (final v in vaults)
                        FilterChip(
                          label: Text(v.name, style: const TextStyle(fontSize: 12)),
                          selected: _selectedVaultIds.contains(v.id),
                          onSelected: (on) {
                            setState(() {
                              if (on) {
                                _selectedVaultIds.add(v.id);
                              } else {
                                _selectedVaultIds.remove(v.id);
                              }
                            });
                          },
                        ),
                    ],
                  ),

                  const SizedBox(height: 14),
                  Text(s.scanQrTitle, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: t.textSecondary)),
                  const SizedBox(height: 6),
                  FerroSurface(
                    radius: 10,
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                    child: TextField(
                      controller: _qrInputCtrl,
                      maxLines: 2,
                      style: t.mono(size: 11.5, color: t.textPrimary),
                      decoration: InputDecoration(
                        hintText: '{"v":1,"urls":["https://192.168.1.x:27443"],"certFp":"sha256:..."}',
                        hintStyle: t.mono(size: 10.5, color: t.textMuted),
                        border: InputBorder.none,
                      ),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      FilledButton.tonalIcon(
                        onPressed: _openQrCamera,
                        icon: const Icon(LucideIcons.camera, size: 15),
                        label: Text(s.isVi ? 'Mở Camera QR' : 'Open QR Camera'),
                      ),
                      FilledButton.tonalIcon(
                        onPressed: () => _pairFromJson(_qrInputCtrl.text),
                        icon: const Icon(LucideIcons.qrCode, size: 15),
                        label: Text(s.connect),
                      ),
                    ],
                  ),

                  const SizedBox(height: 14),
                  Text(s.manualConnect, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: t.textSecondary)),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Expanded(
                        child: FerroSurface(
                          radius: 10,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: TextField(
                            controller: _manualIpCtrl,
                            style: t.mono(size: 12, color: t.textPrimary),
                            decoration: const InputDecoration(
                              border: InputBorder.none,
                              isDense: true,
                              contentPadding: EdgeInsets.symmetric(vertical: 10),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: FerroSurface(
                          radius: 10,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: TextField(
                            controller: _manualFpCtrl,
                            style: t.mono(size: 11.5, color: t.textPrimary),
                            decoration: InputDecoration(
                              hintText: 'sha256:...',
                              hintStyle: t.mono(size: 11, color: t.textMuted),
                              border: InputBorder.none,
                              isDense: true,
                              contentPadding: const EdgeInsets.symmetric(vertical: 10),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      IconButton.filledTonal(
                        onPressed: _manualProbeConnect,
                        icon: const Icon(LucideIcons.plugZap, size: 16),
                        tooltip: s.connect,
                      ),
                    ],
                  ),
                  if (_statusMsg != null) ...[
                    const SizedBox(height: 8),
                    Text(_statusMsg!, style: t.mono(size: 11, color: t.warning)),
                  ],

                  const SizedBox(height: 18),
                  Divider(height: 1, thickness: 0.7, color: t.hairline),
                  const SizedBox(height: 14),

                  // 4 Theme Presets
                  Text(s.themeTitle, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: t.textSecondary)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final (mode, label) in const [
                        (FerroThemeMode.glassDark, 'Glass Dark'),
                        (FerroThemeMode.glassLight, 'Glass Light'),
                        (FerroThemeMode.m3Dark, 'M3 Dark'),
                        (FerroThemeMode.m3Light, 'M3 Light'),
                      ])
                        ChoiceChip(
                          label: Text(label, style: const TextStyle(fontSize: 12)),
                          selected: themeMode == mode,
                          onSelected: (_) => ref.read(themeModeProvider.notifier).setMode(mode),
                        ),
                    ],
                  ),

                  const SizedBox(height: 14),
                  // Bilingual VI/EN
                  Text(s.languageTitle, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: t.textSecondary)),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 8,
                    children: [
                      ChoiceChip(
                        label: const Text('Tiếng Việt', style: TextStyle(fontSize: 12)),
                        selected: locale == AppLocale.vi,
                        onSelected: (_) => ref.read(localeProvider.notifier).setLocale(AppLocale.vi),
                      ),
                      ChoiceChip(
                        label: const Text('English', style: TextStyle(fontSize: 12)),
                        selected: locale == AppLocale.en,
                        onSelected: (_) => ref.read(localeProvider.notifier).setLocale(AppLocale.en),
                      ),
                    ],
                  ),

                  const SizedBox(height: 14),
                  // BYOK API Key (stored strictly in MobileSecretStore)
                  Text(s.byokTitle, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: t.textSecondary)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    children: [
                      for (final p in ['gemini', 'claude', 'openai'])
                        ChoiceChip(
                          label: Text(p.toUpperCase(), style: const TextStyle(fontSize: 11.5)),
                          selected: sync.byokProvider == p,
                          onSelected: (_) => ref.read(syncControllerProvider.notifier).setByokProvider(p),
                        ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: FerroSurface(
                          radius: 10,
                          padding: const EdgeInsets.symmetric(horizontal: 10),
                          child: TextField(
                            controller: _apiKeyCtrl,
                            obscureText: true,
                            style: t.mono(size: 12, color: t.textPrimary),
                            decoration: InputDecoration(
                              hintText: 'API key (${sync.byokProvider.toUpperCase()})',
                              hintStyle: t.mono(size: 11, color: t.textMuted),
                              border: InputBorder.none,
                              isDense: true,
                              contentPadding: const EdgeInsets.symmetric(vertical: 10),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton.tonal(
                        onPressed: () async {
                          final val = _apiKeyCtrl.text.trim();
                          if (val.isEmpty) return;
                          await ref
                              .read(secretStoreProvider)
                              .write(SecretKeys.apiKeyFor(sync.byokProvider), val);
                          _apiKeyCtrl.clear();
                          if (!mounted) return;
                          setState(() => _statusMsg = 'Saved ${sync.byokProvider.toUpperCase()} key to Keystore');
                        },
                        child: Text(s.save),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
