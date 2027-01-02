import 'dart:async';
import 'package:flutter/services.dart';

/// Typed wrappers around lightweight Kotlin native channels (avoids flaky third-party plugins).
class NativeChannels {
  static const _multicast = MethodChannel('com.ferroboard.mobile/multicast');
  static const _share = MethodChannel('com.ferroboard.mobile/share');
  static const _widget = MethodChannel('com.ferroboard.mobile/widget');

  static Future<void> acquireMulticastLock({int timeoutMs = 8000}) async {
    try {
      await _multicast.invokeMethod<void>('acquireLock', {'timeoutMs': timeoutMs});
    } catch (_) {
      // Safe no-op on iOS / widget tests / desktop.
    }
  }

  static Future<void> releaseMulticastLock() async {
    try {
      await _multicast.invokeMethod<void>('releaseLock');
    } catch (_) {
      // Safe no-op.
    }
  }

  static Future<Map<String, dynamic>?> consumeInitialShare() async {
    try {
      final res = await _share.invokeMapMethod<String, dynamic>('consumeInitialShare');
      return res;
    } catch (_) {
      return null;
    }
  }

  static void listenIncomingShares(void Function(Map<String, dynamic> payload) onShare) {
    _share.setMethodCallHandler((call) async {
      if (call.method == 'onShareReceived' && call.arguments is Map) {
        onShare(Map<String, dynamic>.from(call.arguments as Map));
      }
    });
  }

  /// Updates the Android Home Screen Widget with Top 3 Focus Today items.
  static Future<void> updateFocusWidget(List<Map<String, String>> topThree) async {
    try {
      await _widget.invokeMethod<void>('updateTopThree', {'items': topThree});
    } catch (_) {
      // Safe no-op on iOS / tests.
    }
  }
}
