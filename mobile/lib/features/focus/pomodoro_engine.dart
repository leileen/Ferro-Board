import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/data/latest_all.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;
import '../../bridge/models.dart';

const String _kPomodoroPrefsKey = 'ferro.pomodoro.state.v1';

typedef UtcNowMsFn = int Function();

/// Pure, testable timestamp-backed Pomodoro timer engine (Guardrail #3).
/// NEVER uses `seconds -= 1` as source of truth — always derives remaining time from
/// `startedAtUtcMs + durationSecs * 1000 - nowUtcMs()` so OS Doze / lock screen never freezes it.
class PomodoroEngine {
  PomodoroEngine({UtcNowMsFn? clock})
      : _clock = clock ?? (() => DateTime.now().toUtc().millisecondsSinceEpoch);

  final UtcNowMsFn _clock;
  PomodoroSessionState _state = const PomodoroSessionState();

  PomodoroSessionState get state => _state;
  int get nowUtcMs => _clock();

  int remainingSeconds() => _state.remainingSecondsAt(_clock());

  void restoreFromState(PomodoroSessionState loaded) {
    _state = loaded;
    reconcileOnResume();
  }

  void start({
    int? durationSecs,
    String phase = 'focus',
    String? taskId,
    String? taskCode,
    String? taskTitle,
  }) {
    final total = durationSecs ?? _state.durationSecs;
    _state = _state.copyWith(
      startedAtUtcMs: _clock(),
      durationSecs: total,
      pausedRemainingSecs: total,
      isRunning: true,
      phase: phase,
      taskId: taskId ?? _state.taskId,
      taskCode: taskCode ?? _state.taskCode,
      taskTitle: taskTitle ?? _state.taskTitle,
    );
  }

  void pause() {
    if (!_state.isRunning) return;
    final rem = remainingSeconds();
    _state = _state.copyWith(
      startedAtUtcMs: null,
      pausedRemainingSecs: rem,
      isRunning: false,
    );
  }

  void resume() {
    if (_state.isRunning) return;
    final rem = _state.pausedRemainingSecs;
    if (rem <= 0) return;
    _state = _state.copyWith(
      startedAtUtcMs: _clock(),
      durationSecs: rem,
      isRunning: true,
    );
  }

  void reset({int? durationSecs, String? phase}) {
    final total = durationSecs ?? _state.durationSecs;
    _state = _state.copyWith(
      startedAtUtcMs: null,
      durationSecs: total,
      pausedRemainingSecs: total,
      isRunning: false,
      phase: phase ?? _state.phase,
    );
  }

  /// Returns `true` if a running session elapsed while the app was backgrounded/locked.
  bool reconcileOnResume() {
    if (!_state.isRunning) return false;
    final rem = remainingSeconds();
    if (rem <= 0) {
      _state = _state.copyWith(
        startedAtUtcMs: null,
        pausedRemainingSecs: 0,
        isRunning: false,
        completedCountToday: _state.phase == 'focus'
            ? _state.completedCountToday + 1
            : _state.completedCountToday,
      );
      return true;
    }
    return false;
  }

  void bindTask(String? taskId, String? taskCode, String? taskTitle) {
    _state = _state.copyWith(taskId: taskId, taskCode: taskCode, taskTitle: taskTitle);
  }
}

class PomodoroUiState {
  const PomodoroUiState({required this.session, required this.remainingSecs});
  final PomodoroSessionState session;
  final int remainingSecs;

  String get formattedTime {
    final m = (remainingSecs ~/ 60).toString().padLeft(2, '0');
    final s = (remainingSecs % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  double get progress {
    if (session.durationSecs <= 0) return 0;
    return (1.0 - (remainingSecs / session.durationSecs)).clamp(0.0, 1.0);
  }
}

class PomodoroController extends Notifier<PomodoroUiState> with WidgetsBindingObserver {
  final PomodoroEngine _engine = PomodoroEngine();
  final FlutterLocalNotificationsPlugin _notifications = FlutterLocalNotificationsPlugin();
  Timer? _uiTicker;
  bool _notifReady = false;

  @override
  PomodoroUiState build() {
    WidgetsBinding.instance.addObserver(this);
    ref.onDispose(() {
      WidgetsBinding.instance.removeObserver(this);
      _uiTicker?.cancel();
    });
    Future.microtask(_init);
    return PomodoroUiState(session: _engine.state, remainingSecs: _engine.remainingSeconds());
  }

  Future<void> _init() async {
    try {
      tzdata.initializeTimeZones();
      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      const darwinInit = DarwinInitializationSettings();
      await _notifications.initialize(
        settings: const InitializationSettings(android: androidInit, iOS: darwinInit),
      );
      _notifReady = true;
    } catch (_) {
      // Safe no-op in headless widget tests.
    }

    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_kPomodoroPrefsKey);
      if (raw != null && raw.isNotEmpty) {
        final decoded = jsonDecode(raw) as Map<String, dynamic>;
        _engine.restoreFromState(PomodoroSessionState.fromJson(decoded));
      }
    } catch (_) {}

    _emit();
    _ensureTicker();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      final completed = _engine.reconcileOnResume();
      _emit();
      if (completed) _persist();
    }
  }

  void _emit() {
    state = PomodoroUiState(
      session: _engine.state,
      remainingSecs: _engine.remainingSeconds(),
    );
  }

  void _ensureTicker() {
    _uiTicker?.cancel();
    if (!_engine.state.isRunning) return;
    _uiTicker = Timer.periodic(const Duration(seconds: 1), (_) {
      final finished = _engine.reconcileOnResume();
      _emit();
      if (finished) {
        _uiTicker?.cancel();
        _persist();
        _cancelNotification();
      }
    });
  }

  Future<void> _persist() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_kPomodoroPrefsKey, jsonEncode(_engine.state.toJson()));
    } catch (_) {}
  }

  Future<void> _scheduleEndNotification() async {
    if (!_notifReady || !_engine.state.isRunning || _engine.state.startedAtUtcMs == null) return;
    final endMs = _engine.state.startedAtUtcMs! + _engine.state.durationSecs * 1000;
    final target = tz.TZDateTime.fromMillisecondsSinceEpoch(tz.UTC, endMs);
    if (target.isBefore(tz.TZDateTime.now(tz.UTC))) return;
    try {
      await _notifications.zonedSchedule(
        id: 1042,
        title: 'Ferro Focus',
        body: _engine.state.taskCode != null
            ? 'Hoàn thành phiên tập trung ${_engine.state.taskCode}'
            : 'Phiên tập trung đã kết thúc',
        scheduledDate: target,
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails(
            'ferro_focus_channel',
            'Ferro Focus Timer',
            importance: Importance.high,
            priority: Priority.high,
          ),
          iOS: DarwinNotificationDetails(),
        ),
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
      );
    } catch (_) {}
  }

  Future<void> _cancelNotification() async {
    if (!_notifReady) return;
    try {
      await _notifications.cancel(id: 1042);
    } catch (_) {}
  }

  Future<void> startFocus({
    int minutes = 25,
    String phase = 'focus',
    String? taskId,
    String? taskCode,
    String? taskTitle,
  }) async {
    _engine.start(
      durationSecs: minutes * 60,
      phase: phase,
      taskId: taskId,
      taskCode: taskCode,
      taskTitle: taskTitle,
    );
    _emit();
    _ensureTicker();
    await _persist();
    await _scheduleEndNotification();
  }

  Future<void> togglePauseResume() async {
    if (_engine.state.isRunning) {
      _engine.pause();
      _uiTicker?.cancel();
      await _cancelNotification();
    } else {
      _engine.resume();
      _ensureTicker();
      await _scheduleEndNotification();
    }
    _emit();
    await _persist();
  }

  Future<void> reset({int? minutes, String? phase}) async {
    _engine.reset(
      durationSecs: minutes != null ? minutes * 60 : null,
      phase: phase,
    );
    _uiTicker?.cancel();
    _emit();
    await _persist();
    await _cancelNotification();
  }

  Future<void> completeNow() async {
    _engine.start(durationSecs: 0, phase: _engine.state.phase);
    _engine.reconcileOnResume();
    _uiTicker?.cancel();
    _emit();
    await _persist();
    await _cancelNotification();
  }
}

final pomodoroProvider =
    NotifierProvider<PomodoroController, PomodoroUiState>(PomodoroController.new);
