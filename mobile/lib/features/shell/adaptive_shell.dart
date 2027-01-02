import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../sync/sync_controller.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import '../board/board_screen.dart';
import '../docs/docs_screen.dart';
import '../focus/focus_screen.dart';
import '../home/home_screen.dart';
import '../pet/pet_chat_sheet.dart';
import '../settings/lan_settings_sheet.dart';
import '../task_detail/task_detail_panel.dart';
import '../workspace/workspace_controller.dart';

/// 3-threshold AdaptiveAppShell matching the PC v1.4.0 parity & approved demo:
/// - Compact (< 600dp): Floating Glass Bottom Nav / Docked M3 Bar + Pet FAB.
/// - Medium (600–839dp): Left 72dp Navigation Rail + Pet anchored at bottom.
/// - Expanded (>= 840dp): Left 224dp full PC Sidebar + Right 340dp TaskDetail slide-over.
class AdaptiveAppShell extends ConsumerStatefulWidget {
  const AdaptiveAppShell({super.key});

  @override
  ConsumerState<AdaptiveAppShell> createState() => _AdaptiveAppShellState();
}

class _AdaptiveAppShellState extends ConsumerState<AdaptiveAppShell> {
  bool _petOpen = false;
  bool _settingsOpen = false;

  void _openVaultSwitcher(BuildContext context) {
    final vaults = ref.read(availableVaultsProvider);
    final active = ref.read(workspaceProvider).activeVault;
    final s = ref.read(stringsProvider);
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        final t = ctx.ferro;
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: FerroSurface(
              useRealBlur: true,
              color: t.sheetSurface,
              radius: 20,
              padding: const EdgeInsets.all(14),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(s.switchVault,
                      style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: t.textPrimary)),
                  const SizedBox(height: 10),
                  for (final v in vaults)
                    ListTile(
                      contentPadding: const EdgeInsets.symmetric(horizontal: 8),
                      leading: Container(
                        width: 10,
                        height: 10,
                        decoration: BoxDecoration(
                          color: FerroProjectColors.fromHex(v.colorHex),
                          shape: BoxShape.circle,
                        ),
                      ),
                      title: Text(v.name, style: TextStyle(fontSize: 13.5, color: t.textPrimary)),
                      subtitle: Text(v.subtitle, style: TextStyle(fontSize: 11.5, color: t.textMuted)),
                      trailing: v.id == active.id
                          ? Icon(LucideIcons.check, size: 16, color: t.accent)
                          : null,
                      onTap: () {
                        Navigator.of(ctx).pop();
                        ref.read(workspaceProvider.notifier).loadVault(v);
                      },
                    ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final ws = ref.watch(workspaceProvider);
    final sync = ref.watch(syncControllerProvider);
    final pet = ref.watch(petChatProvider);

    return FerroBackdrop(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final width = constraints.maxWidth;
          final isExpanded = width >= 840;
          final isMedium = width >= 600 && width < 840;
          final isCompact = width < 600;

          final selectedTask = ws.taskById(ws.selectedTaskId);

          final bodyContent = switch (ws.activeTab) {
            0 => HomeScreen(isMedium: isMedium, isExpanded: isExpanded),
            1 => BoardScreen(isExpanded: isExpanded),
            2 => DocsScreen(isExpanded: isExpanded),
            _ => const FocusScreen(),
          };

          final navItems = <(IconData, String)>[
            (LucideIcons.home, s.navHome),
            (LucideIcons.kanban, s.navBoard),
            (LucideIcons.fileText, s.navDocs),
            (LucideIcons.timer, s.navFocus),
          ];

          return Scaffold(
            backgroundColor: Colors.transparent,
            resizeToAvoidBottomInset: true,
            body: SafeArea(
              child: Stack(
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      // Expanded: 224dp PC Sidebar
                      if (isExpanded)
                        SizedBox(
                          width: 224,
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(12, 10, 0, 10),
                            child: _ExpandedSidebar(
                              ws: ws,
                              sync: sync,
                              navItems: navItems,
                              hasPendingAsk: pet.hasPendingAsk,
                              onSwitchVault: () => _openVaultSwitcher(context),
                              onOpenSettings: () => setState(() => _settingsOpen = true),
                              onTogglePet: () => setState(() => _petOpen = !_petOpen),
                            ),
                          ),
                        ),

                      // Medium: 72dp NavigationRail
                      if (isMedium)
                        SizedBox(
                          width: 72,
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(8, 10, 0, 10),
                            child: _MediumRail(
                              activeTab: ws.activeTab,
                              navItems: navItems,
                              hasPendingAsk: pet.hasPendingAsk,
                              onSelectTab: (i) => ref.read(workspaceProvider.notifier).setTab(i),
                              onOpenSettings: () => setState(() => _settingsOpen = true),
                              onTogglePet: () => setState(() => _petOpen = !_petOpen),
                            ),
                          ),
                        ),

                      // Main stage + optional compact top bar
                      Expanded(
                        child: Column(
                          children: [
                            if (!isExpanded)
                              _CompactTopBar(
                                vault: ws.activeVault,
                                sync: sync,
                                onSwitchVault: () => _openVaultSwitcher(context),
                                onOpenSettings: () => setState(() => _settingsOpen = true),
                              ),
                            Expanded(child: bodyContent),
                          ],
                        ),
                      ),

                      // Expanded: 340dp Right Slide-over TaskDetail Panel
                      if (isExpanded && selectedTask != null)
                        SizedBox(
                          width: 340,
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(0, 10, 12, 10),
                            child: FerroSurface(
                              useRealBlur: true,
                              color: t.sheetSurface,
                              radius: t.panelRadius,
                              child: TaskDetailContent(
                                task: selectedTask,
                                onClose: () => ref.read(workspaceProvider.notifier).selectTask(null),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),

                  // Compact: Floating Glass Bottom Nav / Docked M3 Bar
                  if (isCompact)
                    Positioned(
                      left: t.isGlass ? 14 : 0,
                      right: t.isGlass ? 14 : 0,
                      bottom: t.isGlass ? 10 : 0,
                      child: FerroSurface(
                        useRealBlur: t.isGlass,
                        color: t.navSurface,
                        radius: t.isGlass ? 22 : 0,
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceAround,
                          children: [
                            for (var i = 0; i < navItems.length; i++)
                              Expanded(
                                child: _BottomNavButton(
                                  icon: navItems[i].$1,
                                  label: navItems[i].$2,
                                  selected: ws.activeTab == i,
                                  onTap: () => ref.read(workspaceProvider.notifier).setTab(i),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),

                  // Compact: Ferro Pet FAB bottom-right
                  if (isCompact && !_petOpen && !_settingsOpen && selectedTask == null)
                    Positioned(
                      right: 16,
                      bottom: 78,
                      child: GestureDetector(
                        onTap: () => setState(() => _petOpen = true),
                        child: FerroSurface(
                          useRealBlur: t.isGlass,
                          color: t.navSurface,
                          radius: 999,
                          padding: const EdgeInsets.all(6),
                          child: FerroPetAvatar(size: 38, hasPendingAsk: pet.hasPendingAsk),
                        ),
                      ),
                    ),

                  // Compact / Medium: TaskDetail Bottom Sheet Overlay driven by Riverpod `selectedTaskId`
                  if (!isExpanded && selectedTask != null)
                    _ScrimSheetOverlay(
                      onDismiss: () => ref.read(workspaceProvider.notifier).selectTask(null),
                      child: TaskDetailContent(
                        task: selectedTask,
                        isSheet: true,
                        onClose: () => ref.read(workspaceProvider.notifier).selectTask(null),
                      ),
                    ),

                  // Pet Chat Overlay (Popover bottom-right on Expanded, Sheet on Compact/Medium)
                  if (_petOpen)
                    if (isExpanded)
                      Positioned(
                        right: 18,
                        bottom: 18,
                        width: 344,
                        height: 450,
                        child: FerroSurface(
                          useRealBlur: true,
                          color: t.sheetSurface,
                          radius: 20,
                          child: PetChatContent(
                            onClose: () => setState(() => _petOpen = false),
                          ),
                        ),
                      )
                    else
                      _ScrimSheetOverlay(
                        onDismiss: () => setState(() => _petOpen = false),
                        child: PetChatContent(
                          isSheet: true,
                          onClose: () => setState(() => _petOpen = false),
                        ),
                      ),

                  // LAN Settings & QR Modal Overlay
                  if (_settingsOpen)
                    _ScrimSheetOverlay(
                      onDismiss: () => setState(() => _settingsOpen = false),
                      child: LanSettingsContent(
                        onClose: () => setState(() => _settingsOpen = false),
                      ),
                    ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _ScrimSheetOverlay extends StatelessWidget {
  const _ScrimSheetOverlay({required this.onDismiss, required this.child});
  final VoidCallback onDismiss;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return Positioned.fill(
      child: Material(
        color: Colors.black.withValues(alpha: t.isDark ? 0.45 : 0.25),
        child: Stack(
          children: [
            GestureDetector(onTap: onDismiss, behavior: HitTestBehavior.opaque),
            Align(
              alignment: Alignment.bottomCenter,
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 580, maxHeight: 620),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(10, 24, 10, 10),
                  child: FerroSurface(
                    useRealBlur: t.isGlass,
                    color: t.sheetSurface,
                    radius: 22,
                    child: child,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CompactTopBar extends ConsumerWidget {
  const _CompactTopBar({
    required this.vault,
    required this.sync,
    required this.onSwitchVault,
    required this.onOpenSettings,
  });

  final VaultInfo vault;
  final SyncUiState sync;
  final VoidCallback onSwitchVault;
  final VoidCallback onOpenSettings;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final pillLabel = sync.wsConnected
        ? sync.pairedHub!.hubName
        : (sync.pendingOpsCount > 0 ? s.syncQueued(sync.pendingOpsCount) : s.syncOffline);
    final dotColor = sync.wsConnected
        ? t.success
        : (sync.pendingOpsCount > 0 ? t.warning : t.textMuted);

    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 2),
      child: FerroSurface(
        useRealBlur: t.isGlass,
        color: t.navSurface,
        radius: 14,
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Flexible(
              child: InkWell(
                onTap: onSwitchVault,
                borderRadius: BorderRadius.circular(8),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          color: FerroProjectColors.fromHex(vault.colorHex),
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 7),
                      Flexible(
                        child: Text(
                          vault.name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w600,
                            color: t.textPrimary,
                          ),
                        ),
                      ),
                      const SizedBox(width: 3),
                      Icon(LucideIcons.chevronDown, size: 14, color: t.textMuted),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(width: 8),
            Flexible(
              child: InkWell(
                onTap: onOpenSettings,
                borderRadius: BorderRadius.circular(999),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                  decoration: BoxDecoration(
                    color: t.cardSurface,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: t.border, width: 0.7),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 6.5,
                        height: 6.5,
                        decoration: BoxDecoration(color: dotColor, shape: BoxShape.circle),
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          pillLabel,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: t.mono(size: 10.5, color: t.textSecondary),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _BottomNavButton extends StatelessWidget {
  const _BottomNavButton({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
        decoration: BoxDecoration(
          color: selected ? t.accentSoft : Colors.transparent,
          borderRadius: BorderRadius.circular(14),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 18, color: selected ? t.accent : t.textMuted),
            const SizedBox(height: 2),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 10.5,
                fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                color: selected ? t.accent : t.textMuted,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _MediumRail extends StatelessWidget {
  const _MediumRail({
    required this.activeTab,
    required this.navItems,
    required this.hasPendingAsk,
    required this.onSelectTab,
    required this.onOpenSettings,
    required this.onTogglePet,
  });

  final int activeTab;
  final List<(IconData, String)> navItems;
  final bool hasPendingAsk;
  final ValueChanged<int> onSelectTab;
  final VoidCallback onOpenSettings;
  final VoidCallback onTogglePet;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return FerroSurface(
      useRealBlur: t.isGlass,
      color: t.navSurface,
      radius: t.panelRadius,
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Column(
        children: [
          for (var i = 0; i < navItems.length; i++) ...[
            InkWell(
              borderRadius: BorderRadius.circular(12),
              onTap: () => onSelectTab(i),
              child: Container(
                width: 48,
                height: 44,
                decoration: BoxDecoration(
                  color: activeTab == i ? t.accentSoft : Colors.transparent,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(navItems[i].$1,
                    size: 20, color: activeTab == i ? t.accent : t.textMuted),
              ),
            ),
            const SizedBox(height: 6),
          ],
          const Spacer(),
          IconButton(
            onPressed: onOpenSettings,
            icon: Icon(LucideIcons.settings2, size: 19, color: t.textMuted),
          ),
          const SizedBox(height: 8),
          GestureDetector(
            onTap: onTogglePet,
            child: FerroPetAvatar(size: 36, hasPendingAsk: hasPendingAsk),
          ),
        ],
      ),
    );
  }
}

class _ExpandedSidebar extends ConsumerWidget {
  const _ExpandedSidebar({
    required this.ws,
    required this.sync,
    required this.navItems,
    required this.hasPendingAsk,
    required this.onSwitchVault,
    required this.onOpenSettings,
    required this.onTogglePet,
  });

  final WorkspaceState ws;
  final SyncUiState sync;
  final List<(IconData, String)> navItems;
  final bool hasPendingAsk;
  final VoidCallback onSwitchVault;
  final VoidCallback onOpenSettings;
  final VoidCallback onTogglePet;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);

    return FerroSurface(
      useRealBlur: t.isGlass,
      color: t.navSurface,
      radius: t.panelRadius,
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Vault switcher
          InkWell(
            onTap: onSwitchVault,
            borderRadius: BorderRadius.circular(10),
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: t.cardSurface,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: t.border, width: 0.7),
              ),
              child: Row(
                children: [
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: FerroProjectColors.fromHex(ws.activeVault.colorHex),
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      ws.activeVault.name,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w600,
                        color: t.textPrimary,
                      ),
                    ),
                  ),
                  Icon(LucideIcons.chevronsUpDown, size: 14, color: t.textMuted),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),

          // Primary nav
          for (var i = 0; i < navItems.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 3),
              child: InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: () => ref.read(workspaceProvider.notifier).setTab(i),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  decoration: BoxDecoration(
                    color: ws.activeTab == i ? t.accentSoft : Colors.transparent,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Row(
                    children: [
                      Icon(navItems[i].$1,
                          size: 17, color: ws.activeTab == i ? t.accent : t.textMuted),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          navItems[i].$2,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: ws.activeTab == i ? FontWeight.w600 : FontWeight.w500,
                            color: ws.activeTab == i ? t.accent : t.textSecondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),

          const SizedBox(height: 14),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Text(
              s.projectsLabel,
              style: t.mono(size: 10, color: t.textMuted, weight: FontWeight.w600),
            ),
          ),
          const SizedBox(height: 6),
          Expanded(
            child: ListView(
              padding: EdgeInsets.zero,
              children: [
                for (final p in ws.projects)
                  InkWell(
                    borderRadius: BorderRadius.circular(8),
                    onTap: () {
                      ref.read(workspaceProvider.notifier).selectProjectFilter(p.id);
                      ref.read(workspaceProvider.notifier).setTab(0);
                    },
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                      child: Row(
                        children: [
                          Container(
                            width: 7,
                            height: 7,
                            decoration: BoxDecoration(
                              color: FerroProjectColors.fromHex(p.color, key: p.key),
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 9),
                          Expanded(
                            child: Text(
                              p.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 12.5, color: t.textSecondary),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),

          // Sync pill + Settings
          InkWell(
            borderRadius: BorderRadius.circular(10),
            onTap: onOpenSettings,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: t.cardSurface,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: t.border, width: 0.7),
              ),
              child: Row(
                children: [
                  Container(
                    width: 7,
                    height: 7,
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
                      sync.wsConnected ? sync.pairedHub!.hubName : s.navSettings,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: t.mono(size: 11, color: t.textSecondary),
                    ),
                  ),
                  Icon(LucideIcons.settings2, size: 14, color: t.textMuted),
                ],
              ),
            ),
          ),
          const SizedBox(height: 10),
          // Pet dock
          InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: onTogglePet,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
              child: Row(
                children: [
                  FerroPetAvatar(size: 32, hasPendingAsk: hasPendingAsk),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Text(
                      s.petTitle,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: t.textPrimary,
                      ),
                    ),
                  ),
                  if (hasPendingAsk)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: t.accentSoft,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text('1', style: t.mono(size: 10, color: t.accent)),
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
