import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../sync/sync_controller.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import '../board/board_screen.dart';
import '../focus/pomodoro_engine.dart';
import '../workspace/workspace_controller.dart';

/// Adaptive TaskDetail content used inside BOTH:
/// - Bottom Sheet (Compact < 600dp & Medium 600–839dp)
/// - Right Slide-over Panel 340dp (Expanded >= 840dp)
/// Always driven by `workspaceProvider.selectedTaskId` so rotation never loses state.
class TaskDetailContent extends ConsumerStatefulWidget {
  const TaskDetailContent({
    super.key,
    required this.task,
    required this.onClose,
    this.isSheet = false,
  });

  final TaskDto task;
  final VoidCallback onClose;
  final bool isSheet;

  @override
  ConsumerState<TaskDetailContent> createState() => _TaskDetailContentState();
}

class _TaskDetailContentState extends ConsumerState<TaskDetailContent> {
  late TextEditingController _titleCtrl;
  late TextEditingController _notesCtrl;
  String? _loadedId;
  bool _downloadingBlob = false;
  String? _blobStatus;

  @override
  void initState() {
    super.initState();
    _titleCtrl = TextEditingController();
    _notesCtrl = TextEditingController();
    _syncControllers(widget.task);
  }

  @override
  void didUpdateWidget(covariant TaskDetailContent oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.task.id != widget.task.id) {
      _syncControllers(widget.task);
    }
  }

  void _syncControllers(TaskDto task) {
    _loadedId = task.id;
    _titleCtrl.text = task.title;
    _notesCtrl.text = task.notes;
    _blobStatus = null;
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveEdits() async {
    await ref.read(workspaceProvider.notifier).updateTask(widget.task.id, {
      'title': _titleCtrl.text.trim().isEmpty ? widget.task.title : _titleCtrl.text.trim(),
      'notes': _notesCtrl.text,
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final ws = ref.watch(workspaceProvider);
    final task = ws.taskById(widget.task.id) ?? widget.task;
    if (_loadedId != task.id) _syncControllers(task);
    final proj = ws.projectById(task.projectId);
    final pColor = FerroProjectColors.fromHex(proj?.color, key: proj?.key);
    final code = ws.codeForTask(task);

    final bottomInset = widget.isSheet ? MediaQuery.viewInsetsOf(context).bottom : 0.0;

    return Padding(
      padding: EdgeInsets.only(bottom: bottomInset),
      child: Column(
        mainAxisSize: widget.isSheet ? MainAxisSize.min : MainAxisSize.max,
        children: [
          // Header
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 10, 10),
            child: Row(
              children: [
                Container(
                  width: 8,
                  height: 8,
                  decoration: BoxDecoration(color: pColor, shape: BoxShape.circle),
                ),
                const SizedBox(width: 8),
                Text(code, style: t.mono(size: 13, weight: FontWeight.w600, color: pColor)),
                const Spacer(),
                IconButton(
                  onPressed: () {
                    ref.read(pomodoroProvider.notifier).startFocus(
                          taskId: task.id,
                          taskCode: code,
                          taskTitle: task.title,
                        );
                    ref.read(workspaceProvider.notifier).setTab(3);
                    widget.onClose();
                  },
                  icon: Icon(LucideIcons.play, size: 16, color: t.accent),
                  tooltip: s.focusAction,
                  visualDensity: VisualDensity.compact,
                ),
                IconButton(
                  onPressed: widget.onClose,
                  icon: Icon(LucideIcons.x, size: 18, color: t.textMuted),
                  tooltip: s.close,
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
          ),
          Divider(height: 1, thickness: 0.7, color: t.hairline),

          // Scrollable body
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  TextField(
                    controller: _titleCtrl,
                    onEditingComplete: _saveEdits,
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      color: t.textPrimary,
                    ),
                    decoration: const InputDecoration(
                      border: InputBorder.none,
                      isDense: true,
                      contentPadding: EdgeInsets.zero,
                    ),
                  ),
                  const SizedBox(height: 14),

                  // Status selector
                  Text(s.statusLabel, style: TextStyle(fontSize: 11.5, color: t.textMuted)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final k in kBoardColumnKeys)
                        _MetaChip(
                          label: s.laneLabel(k),
                          selected: task.status == k,
                          color: t.accent,
                          onTap: () => ref.read(workspaceProvider.notifier).moveTaskToStatus(task, k),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // Priority selector
                  Text(s.priorityTitle, style: TextStyle(fontSize: 11.5, color: t.textMuted)),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final p in ['urgent', 'high', 'medium', 'low'])
                        _MetaChip(
                          label: s.priorityLabel(p),
                          selected: task.priority == p,
                          color: t.priorityColor(p),
                          onTap: () => ref
                              .read(workspaceProvider.notifier)
                              .updateTask(task.id, {'priority': p}),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),

                  // Due date
                  if (task.dueDate != null) ...[
                    Row(
                      children: [
                        Icon(LucideIcons.calendar, size: 14, color: t.textMuted),
                        const SizedBox(width: 6),
                        Text(
                          '${s.dueDateLabel}: ${task.dueDate}',
                          style: t.mono(size: 12, color: t.textSecondary),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                  ],

                  // Notes
                  Text(s.notesLabel, style: TextStyle(fontSize: 11.5, color: t.textMuted)),
                  const SizedBox(height: 6),
                  FerroSurface(
                    radius: 10,
                    padding: const EdgeInsets.all(10),
                    child: TextField(
                      controller: _notesCtrl,
                      maxLines: 5,
                      onChanged: (_) => _saveEdits(),
                      style: TextStyle(fontSize: 13, color: t.textSecondary, height: 1.45),
                      decoration: InputDecoration(
                        hintText: s.notesHint,
                        hintStyle: TextStyle(fontSize: 12.5, color: t.textMuted),
                        border: InputBorder.none,
                        isDense: true,
                        contentPadding: EdgeInsets.zero,
                      ),
                    ),
                  ),

                  // Custom fields (compact inline pills)
                  const SizedBox(height: 14),
                  Text(
                    s.isVi ? 'Trường tùy chỉnh' : 'Custom Fields',
                    style: TextStyle(fontSize: 11.5, color: t.textMuted),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      _MetaChip(
                        label: s.isVi ? 'Nền tảng: Mobile' : 'Platform: Mobile',
                        selected: true,
                        color: pColor,
                        onTap: () {},
                      ),
                      _MetaChip(
                        label: s.isVi ? 'Ưu tiên sync: Cao' : 'Sync: Real-time',
                        selected: false,
                        color: t.accent,
                        onTap: () {},
                      ),
                    ],
                  ),

                  // Lazy WebP Blob attachments
                  if (task.attachments.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    Text(s.attachmentsLabel, style: TextStyle(fontSize: 11.5, color: t.textMuted)),
                    const SizedBox(height: 6),
                    for (final att in task.attachments)
                      FerroSurface(
                        radius: 10,
                        padding: const EdgeInsets.all(10),
                        child: Row(
                          children: [
                            Icon(LucideIcons.image, size: 16, color: t.accent),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(att.filename,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w500,
                                          color: t.textPrimary)),
                                  Text(
                                    '${(att.sizeBytes / 1024).toStringAsFixed(1)} KB · ${att.sha256.substring(0, 10)}',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: t.mono(size: 10, color: t.textMuted),
                                  ),
                                ],
                              ),
                            ),
                            TextButton(
                              style: TextButton.styleFrom(
                                padding: const EdgeInsets.symmetric(horizontal: 8),
                                minimumSize: Size.zero,
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                              ),
                              onPressed: _downloadingBlob
                                  ? null
                                  : () async {
                                      setState(() {
                                        _downloadingBlob = true;
                                        _blobStatus = null;
                                      });
                                      try {
                                        final vault = ws.activeVault;
                                        final exists = await ref
                                            .read(ferroRepositoryProvider)
                                            .blobExists(vault.id, att.sha256);
                                        if (!exists && ref.read(syncControllerProvider).isPaired) {
                                          await ref
                                              .read(lanSyncClientProvider)
                                              .downloadBlobLazy(
                                                vaultId: vault.id,
                                                vaultRoot: vault.id,
                                                sha256Hex: att.sha256,
                                              );
                                        }
                                        if (!mounted) return;
                                        setState(() {
                                          _downloadingBlob = false;
                                          _blobStatus = exists
                                              ? (s.isVi ? 'Đã cache' : 'Cached')
                                              : (ref.read(syncControllerProvider).isPaired
                                                  ? (s.isVi ? 'Đã tải & xác thực' : 'Downloaded')
                                                  : (s.isVi ? 'Cần kết nối LAN' : 'Offline'));
                                        });
                                      } catch (_) {
                                        if (!mounted) return;
                                        setState(() {
                                          _downloadingBlob = false;
                                          _blobStatus = s.isVi ? 'Lỗi tải' : 'Failed';
                                        });
                                      }
                                    },
                              child: Text(_blobStatus ?? s.downloadBlob, style: const TextStyle(fontSize: 11.5)),
                            ),
                          ],
                        ),
                      ),
                  ],

                  const SizedBox(height: 18),
                  SizedBox(
                    width: double.infinity,
                    child: Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        TextButton.icon(
                          onPressed: () async {
                            await ref.read(workspaceProvider.notifier).deleteTask(task.id);
                            widget.onClose();
                          },
                          icon: Icon(LucideIcons.trash2, size: 15, color: t.urgent),
                          label: Text(s.deleteTask, style: TextStyle(color: t.urgent, fontSize: 12.5)),
                        ),
                        FilledButton.tonal(
                          onPressed: () async {
                            await _saveEdits();
                            widget.onClose();
                          },
                          child: Text(s.save),
                        ),
                      ],
                    ),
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

class _MetaChip extends StatelessWidget {
  const _MetaChip({
    required this.label,
    required this.selected,
    required this.color,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: selected ? color.withValues(alpha: 0.2) : t.cardSurface,
          borderRadius: BorderRadius.circular(8),
          border: Border.all(
            color: selected ? color.withValues(alpha: 0.65) : t.border,
            width: 0.85,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11.5,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
            color: selected ? color : t.textSecondary,
          ),
        ),
      ),
    );
  }
}
