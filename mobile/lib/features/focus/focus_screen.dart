import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../l10n/strings.dart';
import '../../theme/ferro_theme.dart';
import '../../theme/glass_surface.dart';
import 'pomodoro_engine.dart';

class FocusScreen extends ConsumerWidget {
  const FocusScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = context.ferro;
    final s = ref.watch(stringsProvider);
    final pomo = ref.watch(pomodoroProvider);
    final ctrl = ref.read(pomodoroProvider.notifier);

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 108),
      children: [
        Center(
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            alignment: WrapAlignment.center,
            children: [
              _PhaseChip(
                label: '${s.phaseFocus} · 25m',
                selected: pomo.session.phase == 'focus',
                onTap: () => ctrl.reset(minutes: 25, phase: 'focus'),
              ),
              _PhaseChip(
                label: '${s.phaseShortBreak} · 5m',
                selected: pomo.session.phase == 'shortBreak',
                onTap: () => ctrl.reset(minutes: 5, phase: 'shortBreak'),
              ),
              _PhaseChip(
                label: '${s.phaseLongBreak} · 15m',
                selected: pomo.session.phase == 'longBreak',
                onTap: () => ctrl.reset(minutes: 15, phase: 'longBreak'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 28),
        Center(
          child: SizedBox(
            width: 240,
            height: 240,
            child: Stack(
              alignment: Alignment.center,
              children: [
                CustomPaint(
                  size: const Size.square(240),
                  painter: _CountdownRingPainter(
                    progress: pomo.progress,
                    trackColor: t.hairline,
                    progressColor: t.accent,
                  ),
                ),
                Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      pomo.formattedTime,
                      style: t.mono(size: 46, weight: FontWeight.w600, color: t.textPrimary),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      pomo.session.taskCode ?? s.phaseFocus,
                      style: t.mono(size: 12.5, color: t.accent),
                    ),
                    if (pomo.session.taskTitle != null) ...[
                      const SizedBox(height: 4),
                      SizedBox(
                        width: 170,
                        child: Text(
                          pomo.session.taskTitle!,
                          maxLines: 2,
                          textAlign: TextAlign.center,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 12, color: t.textMuted),
                        ),
                      ),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 28),
        Center(
          child: Wrap(
            spacing: 12,
            runSpacing: 10,
            alignment: WrapAlignment.center,
            children: [
              FilledButton.icon(
                onPressed: () {
                  if (!pomo.session.isRunning &&
                      pomo.session.pausedRemainingSecs == pomo.session.durationSecs) {
                    final mins = pomo.session.durationSecs ~/ 60;
                    ctrl.startFocus(
                      minutes: mins == 0 ? 25 : mins,
                      phase: pomo.session.phase,
                    );
                  } else {
                    ctrl.togglePauseResume();
                  }
                },
                icon: Icon(
                  pomo.session.isRunning ? LucideIcons.pause : LucideIcons.play,
                  size: 16,
                ),
                label: Text(
                  pomo.session.isRunning
                      ? s.pause
                      : (pomo.session.pausedRemainingSecs < pomo.session.durationSecs
                          ? s.resume
                          : s.start),
                ),
              ),
              OutlinedButton.icon(
                onPressed: () => ctrl.reset(),
                icon: const Icon(LucideIcons.rotateCcw, size: 15),
                label: Text(s.reset),
              ),
              OutlinedButton.icon(
                onPressed: () => ctrl.completeNow(),
                icon: const Icon(LucideIcons.check, size: 15),
                label: Text(s.complete),
              ),
            ],
          ),
        ),
        const SizedBox(height: 28),
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: FerroSurface(
              radius: t.panelRadius,
              padding: const EdgeInsets.all(16),
              child: Row(
                children: [
                  Icon(LucideIcons.shieldCheck, size: 18, color: t.success),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          s.isVi
                              ? 'Chống đóng băng bằng UTC Timestamp'
                              : 'Freeze-proof UTC Timestamp Engine',
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: t.textPrimary,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '${s.completedToday}: ${pomo.session.completedCountToday}',
                          style: t.mono(size: 11.5, color: t.textMuted),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _PhaseChip extends StatelessWidget {
  const _PhaseChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = context.ferro;
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7),
        decoration: BoxDecoration(
          color: selected ? t.accentSoft : t.cardSurface,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: selected ? t.accent.withValues(alpha: 0.5) : t.border,
            width: 0.9,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
            color: selected ? t.accent : t.textSecondary,
          ),
        ),
      ),
    );
  }
}

class _CountdownRingPainter extends CustomPainter {
  const _CountdownRingPainter({
    required this.progress,
    required this.trackColor,
    required this.progressColor,
  });

  final double progress;
  final Color trackColor;
  final Color progressColor;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = size.width / 2 - 12;
    canvas.drawCircle(
      center,
      radius,
      Paint()
        ..color = trackColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 7,
    );
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      -math.pi / 2,
      math.pi * 2 * progress.clamp(0.0, 1.0),
      false,
      Paint()
        ..color = progressColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 7
        ..strokeCap = StrokeCap.round,
    );
  }

  @override
  bool shouldRepaint(covariant _CountdownRingPainter oldDelegate) =>
      oldDelegate.progress != progress || oldDelegate.progressColor != progressColor;
}
