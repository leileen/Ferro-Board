import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import '../bridge/ferro_bridge.dart';
import '../bridge/mobile_secret_store.dart';
import '../bridge/models.dart';
import 'tls_pinning.dart';

const int kMaxWsFrameBytes = 64 * 1024;

class PairedHubInfo {
  final String hubDeviceId;
  final String hubName;
  final String baseUrl;
  final String certFingerprint;
  final List<String> allowedVaultIds;

  const PairedHubInfo({
    required this.hubDeviceId,
    required this.hubName,
    required this.baseUrl,
    required this.certFingerprint,
    required this.allowedVaultIds,
  });
}

class LanSyncResult {
  final int pushedOps;
  final int pulledOps;
  final int latestSyncSeq;
  final Duration elapsed;

  const LanSyncResult({
    required this.pushedOps,
    required this.pulledOps,
    required this.latestSyncSeq,
    required this.elapsed,
  });
}

/// Pinned HTTPS/WSS LAN Sync Client speaking PC Hub v1.4.0 `/api/v1/*` protocol verbatim.
class LanSyncClient {
  LanSyncClient({
    required this.repo,
    required this.secrets,
  });

  final FerroVaultRepository repo;
  final SecretStorePort secrets;

  WebSocket? _ws;
  StreamSubscription<dynamic>? _wsSub;
  int _lastPushedSeq = 0;

  bool get isWebSocketOpen => _ws != null && _ws!.readyState == WebSocket.open;

  Future<PairedHubInfo?> loadPairedHub() async {
    final fp = await secrets.read(SecretKeys.hubCertFingerprint);
    final token = await secrets.read(SecretKeys.hubDeviceToken);
    final url = await secrets.read(SecretKeys.hubUrl);
    if (fp == null || token == null || url == null || fp.isEmpty || token.isEmpty) {
      return null;
    }
    final vaultsRaw = await secrets.read(SecretKeys.allowedVaultIds) ?? '[]';
    final vaults = (jsonDecode(vaultsRaw) as List<dynamic>).map((e) => e.toString()).toList();
    return PairedHubInfo(
      hubDeviceId: await secrets.read(SecretKeys.hubDeviceId) ?? '',
      hubName: await secrets.read(SecretKeys.hubName) ?? 'DESKTOP-LMT',
      baseUrl: url,
      certFingerprint: fp,
      allowedVaultIds: vaults,
    );
  }

  /// Completes single-use QR pairing, pins `cert_fp` & stores `deviceToken` in Keystore/Keychain.
  Future<PairedHubInfo> completePairing({
    required PairingQrPayload qr,
    required List<String> selectedVaultIds,
    required String deviceName,
    required String deviceType,
  }) async {
    if (qr.urls.isEmpty) {
      throw const FormatException('QR payload contains no candidate URLs.');
    }
    final client = createPinnedHttpClient(qr.certFp);
    Object? lastErr;
    try {
      for (final rawUrl in qr.urls) {
        final baseUrl = rawUrl.replaceAll(RegExp(r'/$'), '');
        try {
          final uri = Uri.parse('$baseUrl/api/v1/pair/complete');
          final req = await client.postUrl(uri);
          req.headers.contentType = ContentType.json;
          final localDevId = await secrets.read(SecretKeys.localDeviceId);
          req.write(jsonEncode({
            'token': qr.token,
            if (localDevId != null && localDevId.isNotEmpty) 'deviceId': localDevId,
            'deviceName': deviceName,
            'deviceType': deviceType,
          }));
          final resp = await req.close();
          final body = await resp.transform(utf8.decoder).join();
          if (resp.statusCode != 200) {
            throw HttpException('Pairing refused (${resp.statusCode}): ${redactSecrets(body)}');
          }
          final map = jsonDecode(body) as Map<String, dynamic>;
          final deviceToken = map['deviceToken'] as String;
          final deviceId = map['deviceId'] as String;
          final serverVaults = (map['allowedVaultIds'] as List<dynamic>?)
                  ?.map((e) => e.toString())
                  .toList() ??
              selectedVaultIds;
          final effectiveVaults = selectedVaultIds.isEmpty
              ? serverVaults
              : serverVaults.where(selectedVaultIds.contains).toList();

          await secrets.write(SecretKeys.hubCertFingerprint, qr.certFp);
          await secrets.write(SecretKeys.hubDeviceToken, deviceToken);
          await secrets.write(SecretKeys.localDeviceId, deviceId);
          await secrets.write(SecretKeys.hubDeviceId, (map['hubDeviceId'] as String?) ?? qr.hubDeviceId);
          await secrets.write(SecretKeys.hubName, (map['hubName'] as String?) ?? qr.hubName);
          await secrets.write(SecretKeys.hubUrl, baseUrl);
          await secrets.write(SecretKeys.allowedVaultIds, jsonEncode(effectiveVaults));

          return PairedHubInfo(
            hubDeviceId: (map['hubDeviceId'] as String?) ?? qr.hubDeviceId,
            hubName: (map['hubName'] as String?) ?? qr.hubName,
            baseUrl: baseUrl,
            certFingerprint: qr.certFp,
            allowedVaultIds: effectiveVaults,
          );
        } catch (e) {
          lastErr = e;
        }
      }
      throw StateError('Unable to reach PC Hub: ${redactSecrets(lastErr.toString())}');
    } finally {
      client.close(force: true);
    }
  }

  /// Downloads initial full Vault Snapshot + `sync_seq` watermark from PC Hub.
  Future<void> bootstrapSnapshot(String vaultId) async {
    final hub = await loadPairedHub();
    final token = await secrets.read(SecretKeys.hubDeviceToken);
    if (hub == null || token == null) throw StateError('Not paired with a PC Hub.');
    final client = createPinnedHttpClient(hub.certFingerprint);
    try {
      final uri = Uri.parse('${hub.baseUrl}/api/v1/sync/snapshot/$vaultId');
      final req = await client.getUrl(uri);
      req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
      final resp = await req.close();
      final body = await resp.transform(utf8.decoder).join();
      if (resp.statusCode != 200) {
        throw HttpException('Snapshot failed (${resp.statusCode}): ${redactSecrets(body)}');
      }
      await repo.importSnapshotJson(vaultId, body);
      _lastPushedSeq = await repo.latestSyncSeq(vaultId);
    } finally {
      client.close(force: true);
    }
  }

  /// Two-way delta sync (`POST /api/v1/sync/delta`) flushing local HLC Op-Log queue.
  Future<LanSyncResult> syncDelta(String vaultId) async {
    final sw = Stopwatch()..start();
    final hub = await loadPairedHub();
    final token = await secrets.read(SecretKeys.hubDeviceToken);
    if (hub == null || token == null) throw StateError('Not paired with a PC Hub.');

    final pendingOps = await repo.pullOplogSince(vaultId, _lastPushedSeq, limit: 500);
    final client = createPinnedHttpClient(hub.certFingerprint);
    try {
      final uri = Uri.parse('${hub.baseUrl}/api/v1/sync/delta');
      final req = await client.postUrl(uri);
      req.headers.contentType = ContentType.json;
      req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
      req.write(jsonEncode({
        'vaultId': vaultId,
        'sinceSeq': _lastPushedSeq,
        'ops': pendingOps.map((o) => o.toJson()).toList(),
      }));
      final resp = await req.close();
      final body = await resp.transform(utf8.decoder).join();
      if (resp.statusCode != 200) {
        throw HttpException('Delta sync failed (${resp.statusCode}): ${redactSecrets(body)}');
      }
      final map = jsonDecode(body) as Map<String, dynamic>;
      final pulledRaw = (map['ops'] as List<dynamic>?) ?? const [];
      final pulled = pulledRaw
          .cast<Map<String, dynamic>>()
          .map(SyncOpDto.fromJson)
          .toList(growable: false);
      final applied = pulled.isEmpty ? 0 : await repo.applyRemoteOplog(vaultId, pulled);
      final latestSeq = (map['latestSyncSeq'] as num?)?.toInt() ?? _lastPushedSeq;
      if (pendingOps.isNotEmpty) {
        final maxLocal = pendingOps.last.syncSeq;
        if (maxLocal > _lastPushedSeq) _lastPushedSeq = maxLocal;
      }
      if (latestSeq > _lastPushedSeq) _lastPushedSeq = latestSeq;
      sw.stop();
      return LanSyncResult(
        pushedOps: pendingOps.length,
        pulledOps: applied,
        latestSyncSeq: latestSeq,
        elapsed: sw.elapsed,
      );
    } finally {
      client.close(force: true);
    }
  }

  /// Lazy HTTPS blob download verified against expected SHA-256 before writing local cache.
  Future<Uint8List> downloadBlobLazy({
    required String vaultId,
    required String vaultRoot,
    required String sha256Hex,
  }) async {
    final cached = await repo.readBlob(vaultRoot, sha256Hex);
    if (cached != null) return cached;

    final hub = await loadPairedHub();
    final token = await secrets.read(SecretKeys.hubDeviceToken);
    if (hub == null || token == null) throw StateError('Not paired with a PC Hub.');

    final client = createPinnedHttpClient(hub.certFingerprint);
    try {
      final uri = Uri.parse('${hub.baseUrl}/api/v1/blobs/$vaultId/$sha256Hex');
      final req = await client.getUrl(uri);
      req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
      final resp = await req.close();
      if (resp.statusCode != 200) {
        throw HttpException('Blob download failed (${resp.statusCode})');
      }
      final builder = BytesBuilder(copy: false);
      await for (final chunk in resp) {
        builder.add(chunk);
      }
      final bytes = builder.takeBytes();
      await repo.verifyAndStoreBlob(vaultRoot, sha256Hex, bytes);
      return bytes;
    } finally {
      client.close(force: true);
    }
  }

  /// Opens pinned real-time WebSocket (`< 30ms`, `< 64KB` JSON text frames only).
  Future<void> connectLiveWebSocket({
    required void Function(String vaultId, List<SyncOpDto> ops) onRemoteDelta,
    required void Function(Map<String, dynamic> petAsk) onPetAsk,
    required void Function(Map<String, dynamic> focusState) onFocusState,
    required void Function(bool connected) onConnectionChanged,
  }) async {
    final hub = await loadPairedHub();
    final token = await secrets.read(SecretKeys.hubDeviceToken);
    if (hub == null || token == null) return;

    await disconnectWebSocket();
    final wsUrl = hub.baseUrl
        .replaceFirst(RegExp(r'^https://'), 'wss://')
        .replaceFirst(RegExp(r'^http://'), 'ws://');
    final client = createPinnedHttpClient(hub.certFingerprint);
    try {
      final socket = await WebSocket.connect(
        '$wsUrl/api/v1/sync/live',
        headers: {HttpHeaders.authorizationHeader: 'Bearer $token'},
        customClient: client,
      );
      _ws = socket;
      socket.pingInterval = const Duration(seconds: 20);
      onConnectionChanged(true);

      _wsSub = socket.listen(
        (raw) {
          if (raw is! String || raw.length > kMaxWsFrameBytes) return;
          try {
            final msg = jsonDecode(raw) as Map<String, dynamic>;
            final type = msg['type'] as String? ?? '';
            if (type == 'delta') {
              final vid = (msg['vaultId'] as String?) ?? 'default';
              final ops = ((msg['ops'] as List<dynamic>?) ?? const [])
                  .cast<Map<String, dynamic>>()
                  .map(SyncOpDto.fromJson)
                  .toList(growable: false);
              onRemoteDelta(vid, ops);
            } else if (type == 'pet_ask') {
              onPetAsk(msg);
            } else if (type == 'focus_state') {
              onFocusState(msg);
            }
          } catch (_) {
            // Ignore malformed frames safely.
          }
        },
        onDone: () {
          _ws = null;
          onConnectionChanged(false);
        },
        onError: (_) {
          _ws = null;
          onConnectionChanged(false);
        },
      );
    } catch (_) {
      onConnectionChanged(false);
    }
  }

  void sendWsJson(Map<String, dynamic> payload) {
    final socket = _ws;
    if (socket == null || socket.readyState != WebSocket.open) return;
    final encoded = jsonEncode(payload);
    if (utf8.encode(encoded).length > kMaxWsFrameBytes) return;
    socket.add(encoded);
  }

  Future<void> disconnectWebSocket() async {
    await _wsSub?.cancel();
    _wsSub = null;
    await _ws?.close();
    _ws = null;
  }

  Future<void> unpair() async {
    await disconnectWebSocket();
    await secrets.delete(SecretKeys.hubCertFingerprint);
    await secrets.delete(SecretKeys.hubDeviceToken);
    await secrets.delete(SecretKeys.hubDeviceId);
    await secrets.delete(SecretKeys.hubName);
    await secrets.delete(SecretKeys.hubUrl);
    await secrets.delete(SecretKeys.allowedVaultIds);
  }
}
