import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import '../focus/pomodoro_engine.dart';
import '../workspace/workspace_controller.dart';

/// Home view implementing the approved layout:
/// Greeting, Quick Add, Project chips, Overdue bar, Top 3 Focus Today, Flat Hairline List,
/// plus the 292dp Right Bento column on Expanded (>= 840dp).
class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key, required this.isMedium, required this.isExpanded});

  final bool isMedium;
  final bool isExpanded;

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  final _quickAddCtrl = TextEditingController();

  @override
  void dispose() {
    _quickAddCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitQuickAdd() async {
    final text = _quickAddCtrl.text.trim();
    if (text.isEmpty) return;
    _quickAddCtrl.clear();
    await ref.read(workspaceProvider.notifier).quickCreateTask(text);
  }

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final ws = ref.watch(workspaceProvider);
    final today = todayYmdLocal();

    return LayoutBuilder(
      builder: (context, constraints) {
        final availW = constraints.maxWidth;
        final showBentoRight = widget.isExpanded && availW >= 740;
        final mainAvailW = showBentoRight ? availW - 292 : availW;

        final mainColumn = ListView(
          padding: EdgeInsets.fromLTRB(
            widget.isExpanded ? 24 : 16,
            14,
            widget.isExpanded ? 18 : 16,
            widget.isExpanded ? 28 : 104,
          ),
          children: [
            // Greeting
            Text(
              s.greetingForHour(DateTime.now().hour),
              style: TextStyle(
                fontSize: widget.isExpanded ? 26 : 22,
                fontWeight: FontWeight.w700,
                letterSpacing: -0.4,
                color: t.textPrimary,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              '${ws.activeVault.name} · $today',
              style: t.mono(size: 12, color: t.textMuted),
            ),
            const SizedBox(height: 14),

            // Quick Add bar (no BackdropFilter inside scroll view — Guardrail #1)
            FerroSurface(
              radius: t.cardRadius,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
              child: Row(
                children: [
                  Icon(LucideIcons.plus, size: 17, color: t.textMuted),
                  const SizedBox(width: 10),
                  Expanded(
                    child: TextField(
                      controller: _quickAddCtrl,
                      onSubmitted: (_) => _submitQuickAdd(),
                      style: TextStyle(fontSize: 14, color: t.textPrimary),
                      decoration: InputDecoration(
                        hintText: s.quickAddHint,
                        hintStyle: TextStyle(fontSize: 14, color: t.textMuted),
                        border: InputBorder.none,
                        isDense: true,
                        contentPadding: const EdgeInsets.symmetric(vertical: 10),
                      ),
                    ),
                  ),
                  IconButton(
                    onPressed: _submitQuickAdd,
                    icon: Icon(LucideIcons.cornerDownLeft, size: 16, color: t.accent),
                    visualDensity: VisualDensity.compact,
                    tooltip: s.save,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),

            // Project filter chips
            SizedBox(
              height: 34,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  _FilterChipPill(
                    label: s.allProjects,
                    selected: ws.selectedProjectId == null && !ws.filterOverdueOnly,
                    onTap: () => ref.read(workspaceProvider.notifier).selectProjectFilter(null),
                  ),
                  for (final p in ws.projects) ...[
                    const SizedBox(width: 8),
                    _FilterChipPill(
                      label: p.name,
                      dotColor: FerroProjectColors.fromHex(p.color, key: p.key),
                      selected: ws.selectedProjectId == p.id,
                      onTap: () => ref.read(workspaceProvider.notifier).selectProjectFilter(p.id),
                    ),
                  ],
                ],
              ),
            ),

            // Muted compact Overdue bar
            if (ws.overdueCount > 0) ...[
              const SizedBox(height: 12),
              InkWell(
                borderRadius: BorderRadius.circular(10),
                onTap: () => ref.read(workspaceProvider.notifier).toggleOverdueFilter(),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(
                    color: t.overdueBg,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: t.overdueBorder, width: 0.8),
                  ),
                  child: Row(
                    children: [
                      Icon(LucideIcons.clockAlert, size: 15, color: t.overdueFg),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          s.overdueBanner(ws.overdueCount),
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w500,
                            color: t.overdueFg,
                          ),
                        ),
                      ),
                      Icon(
                        ws.filterOverdueOnly ? LucideIcons.x : LucideIcons.chevronRight,
                        size: 15,
                        color: t.overdueFg,
                      ),
                    ],
                  ),
                ),
              ),
            ],

            const SizedBox(height: 18),
            // Top 3 Focus Today
            Text(
              s.top3Title,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
                color: t.textPrimary,
              ),
            ),
            const SizedBox(height: 10),
            _buildTopThree(ws, s, useRowLayout: mainAvailW >= 520),

            const SizedBox(height: 22),
            // Today / Upcoming Flat Hairline List (never nested boxed cards)
            _buildFlatSection(
              title: s.todaySection,
              tasks: ws.filteredTasks
                  .where((task) => !task.isDone && (task.dueDate == today || task.isOverdue(today)))
                  .toList(),
              ws: ws,
              s: s,
            ),
            const SizedBox(height: 18),
            _buildFlatSection(
              title: s.upcomingSection,
              tasks: ws.filteredTasks
                  .where((task) => !task.isDone && task.dueDate != today && !task.isOverdue(today))
                  .toList(),
              ws: ws,
              s: s,
            ),
          ],
        );

        if (!showBentoRight) return mainColumn;

        return Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(child: mainColumn),
            SizedBox(
              width: 292,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(0, 14, 20, 28),
                children: const [
                  _FocusBentoCard(),
                  SizedBox(height: 12),
                  _ScheduleBentoCard(),
                  SizedBox(height: 12),
                  _RhythmBentoCard(),
                ],
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _buildTopThree(WorkspaceState ws, FerroStrings s, {required bool useRowLayout}) {
    final top = ws.topThreeFocus;
    if (top.isEmpty) {
      return FerroSurface(
        padding: const EdgeInsets.all(16),
        child: Text(s.emptyTasks, style: TextStyle(color: context.ferro.textMuted, fontSize: 13)),
      );
    }

    if (useRowLayout) {
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < top.length; i++) ...[
            if (i > 0) const SizedBox(width: 10),
            Expanded(child: _TopFocusCard(task: top[i], ws: ws)),
          ],
        ],
      );
    }

    return SizedBox(
      height: 136,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        itemCount: top.length,
        separatorBuilder: (_, _) => const SizedBox(width: 10),
        itemBuilder: (context, i) => SizedBox(
          width: 248,
          child: _TopFocusCard(task: top[i], ws: ws),
        ),
      ),
    );
  }

  Widget _buildFlatSection({
    required String title,
    required List<TaskDto> tasks,
    required WorkspaceState ws,
    required FerroStrings s,
  }) {
    final t = context.ferro;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(
              title,
              style: TextStyle(
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
                color: t.textPrimary,
              ),
            ),
            const SizedBox(width: 8),
            Text('${tasks.length}', style: t.mono(size: 11.5, color: t.textMuted)),
          ],
        ),
        const SizedBox(height: 8),
        FerroSurface(
          radius: t.panelRadius,
          padding: EdgeInsets.zero,
          child: tasks.isEmpty
              ? Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(s.emptyTasks, style: TextStyle(fontSize: 13, color: t.textMuted)),
                )
              : Column(
                  children: [
                    for (var i = 0; i < tasks.length; i++) ...[
                      if (i > 0)
                        Divider(height: 1, thickness: 0.7, color: t.hairline, indent: 44),
                      _TaskHairlineRow(task: tasks[i], ws: ws),
                    ],
                  ],
                ),
        ),
      ],
    );
  }
}

class _FilterChipPill extends StatelessWidget {
  const _FilterChipPill({
    required this.label,
    required this.selected,
    required this.onTap,
    this.dotColor,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final Color? dotColor;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: selected ? t.accentSoft : t.cardSurface,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: selected ? t.accent.withValues(alpha: 0.55) : t.border,
            width: 0.9,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (dotColor != null) ...[
              Container(
                width: 7,
                height: 7,
                decoration: BoxDecoration(color: dotColor, shape: BoxShape.circle),
              ),
              const SizedBox(width: 6),
            ],
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                color: selected ? t.accent : t.textSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TopFocusCard extends ConsumerWidget {
  const _TopFocusCard({required this.task, required this.ws});
  final TaskDto task;
  final WorkspaceState ws;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final proj = ws.projectById(task.projectId);
    final color = FerroProjectColors.fromHex(proj?.color, key: proj?.key);
    final code = ws.codeForTask(task);

    return FerroSurface(
      radius: t.cardRadius,
      padding: EdgeInsets.zero,
      child: InkWell(
        onTap: () => ref.read(workspaceProvider.notifier).selectTask(task.id),
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(width: 3.5, color: color),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 12, 12, 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              code,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: t.mono(size: 11, weight: FontWeight.w600, color: color),
                            ),
                          ),
                          const SizedBox(width: 6),
                          _PriorityDotLabel(priority: task.priority),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        task.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: t.textPrimary,
                          height: 1.25,
                        ),
                      ),
                      const SizedBox(height: 10),
                      InkWell(
                        borderRadius: BorderRadius.circular(8),
                        onTap: () {
                          ref.read(pomodoroProvider.notifier).startFocus(
                                taskId: task.id,
                                taskCode: code,
                                taskTitle: task.title,
                              );
                          ref.read(workspaceProvider.notifier).setTab(3);
                        },
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                          decoration: BoxDecoration(
                            color: t.accentSoft,
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(LucideIcons.play, size: 12, color: t.accent),
                              const SizedBox(width: 5),
                              Flexible(
                                child: Text(
                                  s.focusAction,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w600,
                                    color: t.accent,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _TaskHairlineRow extends ConsumerWidget {
  const _TaskHairlineRow({required this.task, required this.ws});
  final TaskDto task;
  final WorkspaceState ws;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final proj = ws.projectById(task.projectId);
    final pColor = FerroProjectColors.fromHex(proj?.color, key: proj?.key);
    final code = ws.codeForTask(task);
    final selected = ws.selectedTaskId == task.id;

    return InkWell(
      onTap: () => ref.read(workspaceProvider.notifier).selectTask(task.id),
      child: Container(
        color: selected ? t.accentSoft.withValues(alpha: 0.45) : Colors.transparent,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        child: Row(
          children: [
            InkWell(
              onTap: () => ref.read(workspaceProvider.notifier).toggleTaskDone(task),
              borderRadius: BorderRadius.circular(999),
              child: Padding(
                padding: const EdgeInsets.all(2),
                child: Icon(
                  task.isDone ? LucideIcons.checkCircle2 : LucideIcons.circle,
                  size: 18,
                  color: task.isDone ? t.success : t.textMuted,
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    task.title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w500,
                      color: task.isDone ? t.textMuted : t.textPrimary,
                      decoration: task.isDone ? TextDecoration.lineThrough : null,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Row(
                    children: [
                      Flexible(
                        child: Text(code,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: t.mono(size: 11, color: pColor)),
                      ),
                      if (task.dueDate != null) ...[
                        const SizedBox(width: 8),
                        Flexible(
                          child: Text(task.dueDate!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: t.mono(size: 11, color: t.textMuted)),
                        ),
                      ],
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            _PriorityDotLabel(priority: task.priority),
          ],
        ),
      ),
    );
  }
}

class _PriorityDotLabel extends ConsumerWidget {
  const _PriorityDotLabel({required this.priority});
  final String priority;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final c = t.priorityColor(priority);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        s.priorityLabel(priority),
        style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: c),
      ),
    );
  }
}

class _FocusBentoCard extends ConsumerWidget {
  const _FocusBentoCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final pomo = ref.watch(pomodoroProvider);

    return FerroSurface(
      radius: t.panelRadius,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(LucideIcons.timer, size: 15, color: t.accent),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  s.focusClock,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: t.textPrimary),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Center(
            child: Text(
              pomo.formattedTime,
              style: t.mono(size: 32, weight: FontWeight.w600, color: t.textPrimary),
            ),
          ),
          if (pomo.session.taskCode != null) ...[
            const SizedBox(height: 4),
            Center(
              child: Text(
                '${pomo.session.taskCode}',
                style: t.mono(size: 11.5, color: t.accent),
              ),
            ),
          ],
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: FilledButton.tonalIcon(
              onPressed: () {
                if (!pomo.session.isRunning && pomo.session.pausedRemainingSecs == pomo.session.durationSecs) {
                  ref.read(pomodoroProvider.notifier).startFocus();
                } else {
                  ref.read(pomodoroProvider.notifier).togglePauseResume();
                }
              },
              icon: Icon(pomo.session.isRunning ? LucideIcons.pause : LucideIcons.play, size: 14),
              label: Text(pomo.session.isRunning ? s.pause : s.start),
            ),
          ),
        ],
      ),
    );
  }
}

class _ScheduleBentoCard extends ConsumerWidget {
  const _ScheduleBentoCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final entries = const [
      ('09:00', 'Sync Sprint & PR'),
      ('11:00', 'Deep Work · Core'),
      ('14:30', 'QA Tablet Layout'),
      ('17:00', 'Release Check'),
    ];
    return FerroSurface(
      radius: t.panelRadius,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(LucideIcons.calendarDays, size: 15, color: t.textSecondary),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  s.todaySchedule,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: t.textPrimary),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          for (final (time, label) in entries)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                children: [
                  Text(time, style: t.mono(size: 11.5, color: t.textMuted)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 12.5, color: t.textSecondary)),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _RhythmBentoCard extends ConsumerWidget {
  const _RhythmBentoCard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final values = const [0.42, 0.78, 0.65, 0.90, 0.54, 0.72, 0.84];
    final days = const ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

    return FerroSurface(
      radius: t.panelRadius,
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(LucideIcons.activity, size: 15, color: t.textSecondary),
              const SizedBox(width: 7),
              Expanded(
                child: Text(
                  s.rhythm7Days,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: t.textPrimary),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          SizedBox(
            height: 68,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                for (var i = 0; i < values.length; i++)
                  Expanded(
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        Container(
                          width: 14,
                          height: 44 * values[i],
                          decoration: BoxDecoration(
                            color: i == values.length - 1 ? t.accent : t.accentSoft,
                            borderRadius: BorderRadius.circular(4),
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(days[i], style: t.mono(size: 9.5, color: t.textMuted)),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
