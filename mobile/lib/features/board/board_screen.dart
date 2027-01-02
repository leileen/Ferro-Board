import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import '../workspace/workspace_controller.dart';

const List<String> kBoardColumnKeys = ['backlog', 'todo', 'doing', 'review', 'done'];

/// Adaptive Kanban board:
/// - Compact/Medium: Column filter chips + single-column task list + quick move button.
/// - Expanded (>= 840dp): 5 horizontal scrollable columns.
class BoardScreen extends ConsumerWidget {
  const BoardScreen({super.key, required this.isExpanded});
  final bool isExpanded;

  String _columnKeyForTask(TaskDto task, WorkspaceState ws) {
    final lanes = ws.lanesByProject[task.projectId] ?? const [];
    final lane = lanes.where((l) => l.id == task.laneId).firstOrNull;
    if (lane != null && lane.name.toLowerCase() == 'review') return 'review';
    if (task.status == 'review') return 'review';
    if (kBoardColumnKeys.contains(task.status)) return task.status;
    return 'todo';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final ws = ref.watch(workspaceProvider);
    final grouped = <String, List<TaskDto>>{
      for (final k in kBoardColumnKeys) k: <TaskDto>[],
    };
    for (final task in ws.filteredTasks) {
      grouped[_columnKeyForTask(task, ws)]!.add(task);
    }

    if (isExpanded) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final colKey in kBoardColumnKeys) ...[
                SizedBox(
                  width: 244,
                  child: _KanbanColumnPanel(
                    colKey: colKey,
                    tasks: grouped[colKey]!,
                    ws: ws,
                  ),
                ),
                const SizedBox(width: 12),
              ],
            ],
          ),
        ),
      );
    }

    final activeKey = grouped.containsKey(ws.selectedBoardLane) ? ws.selectedBoardLane : 'todo';
    final tasks = grouped[activeKey]!;

    return Column(
      children: [
        SizedBox(
          height: 48,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 7),
            itemCount: kBoardColumnKeys.length,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (context, i) {
              final k = kBoardColumnKeys[i];
              final selected = k == activeKey;
              final count = grouped[k]!.length;
              return InkWell(
                borderRadius: BorderRadius.circular(999),
                onTap: () => ref.read(workspaceProvider.notifier).selectBoardLane(k),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: selected ? t.accentSoft : t.cardSurface,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(
                      color: selected ? t.accent.withValues(alpha: 0.5) : t.border,
                      width: 0.9,
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        s.laneLabel(k),
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                          color: selected ? t.accent : t.textSecondary,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text('$count', style: t.mono(size: 11, color: t.textMuted)),
                    ],
                  ),
                ),
              );
            },
          ),
        ),
        Expanded(
          child: tasks.isEmpty
              ? Center(
                  child: Text(s.emptyTasks, style: TextStyle(color: t.textMuted, fontSize: 13.5)),
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 108),
                  itemCount: tasks.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 10),
                  itemBuilder: (context, i) => _KanbanCard(task: tasks[i], ws: ws),
                ),
        ),
      ],
    );
  }
}

class _KanbanColumnPanel extends ConsumerWidget {
  const _KanbanColumnPanel({
    required this.colKey,
    required this.tasks,
    required this.ws,
  });

  final String colKey;
  final List<TaskDto> tasks;
  final WorkspaceState ws;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    return FerroSurface(
      radius: t.panelRadius,
      color: t.panelSurface,
      padding: const EdgeInsets.all(10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 2, 4, 10),
            child: Row(
              children: [
                Text(
                  s.laneLabel(colKey),
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: t.textPrimary,
                  ),
                ),
                const SizedBox(width: 8),
                Text('${tasks.length}', style: t.mono(size: 11.5, color: t.textMuted)),
              ],
            ),
          ),
          Expanded(
            child: tasks.isEmpty
                ? Center(
                    child: Text(s.emptyTasks, style: TextStyle(fontSize: 12, color: t.textMuted)),
                  )
                : ListView.separated(
                    itemCount: tasks.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (context, i) => _KanbanCard(task: tasks[i], ws: ws),
                  ),
          ),
        ],
      ),
    );
  }
}

class _KanbanCard extends ConsumerWidget {
  const _KanbanCard({required this.task, required this.ws});
  final TaskDto task;
  final WorkspaceState ws;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final proj = ws.projectById(task.projectId);
    final pColor = FerroProjectColors.fromHex(proj?.color, key: proj?.key);
    final code = ws.codeForTask(task);
    final prioColor = t.priorityColor(task.priority);

    return FerroSurface(
      radius: t.cardRadius,
      padding: const EdgeInsets.all(12),
      borderColor: ws.selectedTaskId == task.id ? t.accent : t.border,
      child: InkWell(
        onTap: () => ref.read(workspaceProvider.notifier).selectTask(task.id),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  width: 6,
                  height: 6,
                  decoration: BoxDecoration(color: pColor, shape: BoxShape.circle),
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    code,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: t.mono(size: 11, color: pColor, weight: FontWeight.w600),
                  ),
                ),
                PopupMenuButton<String>(
                  tooltip: s.moveToColumn,
                  padding: EdgeInsets.zero,
                  iconSize: 15,
                  icon: Icon(LucideIcons.arrowRightLeft, size: 14, color: t.textMuted),
                  onSelected: (target) =>
                      ref.read(workspaceProvider.notifier).moveTaskToStatus(task, target),
                  itemBuilder: (_) => [
                    for (final k in kBoardColumnKeys)
                      PopupMenuItem(value: k, child: Text(s.laneLabel(k))),
                  ],
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              task.title,
              maxLines: 3,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w500,
                color: t.textPrimary,
                height: 1.3,
              ),
            ),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: prioColor.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  child: Text(
                    s.priorityLabel(task.priority),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: prioColor),
                  ),
                ),
                if (task.attachments.isNotEmpty)
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(LucideIcons.paperclip, size: 12, color: t.textMuted),
                      const SizedBox(width: 3),
                      Text('${task.attachments.length}', style: t.mono(size: 10.5, color: t.textMuted)),
                    ],
                  ),
                if (task.dueDate != null)
                  Text(task.dueDate!, style: t.mono(size: 10.5, color: t.textMuted)),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
