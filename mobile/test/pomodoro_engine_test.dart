import 'package:ferro_board_mobile/features/focus/pomodoro_engine.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('Pomodoro recovers exact remaining seconds after 10-minute OS sleep', () {
    var nowMs = DateTime.utc(2027, 1, 2, 10, 0, 0).millisecondsSinceEpoch;
    final engine = PomodoroEngine(clock: () => nowMs);

    engine.start(durationSecs: 25 * 60, phase: 'focus', taskCode: 'FB-12', taskTitle: 'Shell');
    expect(engine.remainingSeconds(), 1500);

    // Simulate OS lock screen / Doze sleep for 10 minutes (600,000 ms).
    nowMs += 10 * 60 * 1000;
    final completed = engine.reconcileOnResume();
    expect(completed, isFalse);
    expect(engine.remainingSeconds(), 900); // 15:00 remaining exactly
    expect(engine.state.isRunning, isTrue);

    // Simulate pause & resume holding remaining seconds invariant across sleep.
    engine.pause();
    nowMs += 5 * 60 * 1000;
    expect(engine.remainingSeconds(), 900);
    engine.resume();

    // Advance past completion (15m + 10s).
    nowMs += (15 * 60 + 10) * 1000;
    expect(engine.reconcileOnResume(), isTrue);
    expect(engine.remainingSeconds(), 0);
    expect(engine.state.isRunning, isFalse);
    expect(engine.state.completedCountToday, 1);
  });

  test('Pomodoro reset restores full duration cleanly', () {
    var nowMs = 1000000;
    final engine = PomodoroEngine(clock: () => nowMs);
    engine.start(durationSecs: 5 * 60, phase: 'shortBreak');
    nowMs += 120000;
    expect(engine.remainingSeconds(), 180);

    engine.reset(durationSecs: 15 * 60, phase: 'longBreak');
    expect(engine.state.isRunning, isFalse);
    expect(engine.state.phase, 'longBreak');
    expect(engine.remainingSeconds(), 900);
  });
}
