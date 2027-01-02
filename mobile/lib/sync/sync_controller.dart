import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../bridge/mobile_secret_store.dart';
import '../../bridge/models.dart';
import '../../l10n/strings.dart';
import '../../sync/lan_sync_client.dart';
import '../../sync/mdns_discovery.dart';
import '../../features/pet/byok_ai_client.dart';
import '../../features/workspace/workspace_controller.dart';

final secretStoreProvider = Provider<SecretStorePort>((ref) => MobileSecretStore());

final lanSyncClientProvider = Provider<LanSyncClient>((ref) {
  return LanSyncClient(
    repo: ref.watch(ferroRepositoryProvider),
    secrets: ref.watch(secretStoreProvider),
  );
});

final byokClientProvider = Provider<ByokAiClient>((ref) {
  return ByokAiClient(secrets: ref.watch(secretStoreProvider));
});

class SyncUiState {
  const SyncUiState({
    this.pairedHub,
    this.wsConnected = false,
    this.pendingOpsCount = 0,
    this.syncing = false,
    this.scanningMdns = false,
    this.discoveredHubs = const [],
    this.lastError,
    this.lastSyncAt,
    this.byokProvider = 'gemini',
  });

  final PairedHubInfo? pairedHub;
  final bool wsConnected;
  final int pendingOpsCount;
  final bool syncing;
  final bool scanningMdns;
  final List<DiscoveredHub> discoveredHubs;
  final String? lastError;
  final DateTime? lastSyncAt;
  final String byokProvider;

  bool get isPaired => pairedHub != null;

  SyncUiState copyWith({
    Object? pairedHub = _syncSentinel,
    bool? wsConnected,
    int? pendingOpsCount,
    bool? syncing,
    bool? scanningMdns,
    List<DiscoveredHub>? discoveredHubs,
    Object? lastError = _syncSentinel,
    Object? lastSyncAt = _syncSentinel,
    String? byokProvider,
  }) =>
      SyncUiState(
        pairedHub: identical(pairedHub, _syncSentinel)
            ? this.pairedHub
            : pairedHub as PairedHubInfo?,
        wsConnected: wsConnected ?? this.wsConnected,
        pendingOpsCount: pendingOpsCount ?? this.pendingOpsCount,
        syncing: syncing ?? this.syncing,
        scanningMdns: scanningMdns ?? this.scanningMdns,
        discoveredHubs: discoveredHubs ?? this.discoveredHubs,
        lastError: identical(lastError, _syncSentinel)
            ? this.lastError
            : lastError as String?,
        lastSyncAt: identical(lastSyncAt, _syncSentinel)
            ? this.lastSyncAt
            : lastSyncAt as DateTime?,
        byokProvider: byokProvider ?? this.byokProvider,
      );
}

const Object _syncSentinel = Object();

class SyncController extends Notifier<SyncUiState> with WidgetsBindingObserver {
  late LanSyncClient _client;
  Timer? _pollQueueTimer;

  @override
  SyncUiState build() {
    _client = ref.watch(lanSyncClientProvider);
    WidgetsBinding.instance.addObserver(this);
    ref.onDispose(() {
      WidgetsBinding.instance.removeObserver(this);
      _pollQueueTimer?.cancel();
      _client.disconnectWebSocket();
    });
    Future.microtask(_bootstrap);
    return const SyncUiState();
  }

  Future<void> _bootstrap() async {
    try {
      final hub = await _client.loadPairedHub();
      state = state.copyWith(pairedHub: hub);
      if (hub != null) {
        await _connectWs();
        await syncNow();
      }
      await refreshPendingCount();
    } catch (_) {
      // Safe fallback in headless test environments.
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && this.state.isPaired) {
      // Auto delta sync on resume (100-300ms LAN target).
      syncNow();
    }
  }

  Future<void> refreshPendingCount() async {
    final repo = ref.read(ferroRepositoryProvider);
    final vid = ref.read(workspaceProvider).activeVault.id;
    final ops = await repo.pullOplogSince(vid, 0, limit: 200);
    state = state.copyWith(pendingOpsCount: state.wsConnected ? 0 : ops.length);
  }

  Future<void> _connectWs() async {
    await _client.connectLiveWebSocket(
      onRemoteDelta: (vaultId, ops) {
        ref.read(workspaceProvider.notifier).applyRemoteOpsAndRefresh(vaultId, ops);
      },
      onPetAsk: (msg) {
        ref.read(petChatProvider.notifier).receiveMcpAsk(msg);
      },
      onFocusState: (_) {},
      onConnectionChanged: (connected) {
        state = state.copyWith(
          wsConnected: connected,
          pendingOpsCount: connected ? 0 : state.pendingOpsCount,
        );
      },
    );
  }

  Future<void> scanMdns() async {
    state = state.copyWith(scanningMdns: true, lastError: null);
    final hubs = await discoverFerroHubs(timeout: const Duration(seconds: 6));
    state = state.copyWith(scanningMdns: false, discoveredHubs: hubs);
  }

  Future<bool> pairWithQr(
    PairingQrPayload qr,
    List<String> selectedVaultIds, {
    String deviceName = 'Ferro Mobile',
    String deviceType = 'phone',
  }) async {
    state = state.copyWith(syncing: true, lastError: null);
    try {
      final hub = await _client.completePairing(
        qr: qr,
        selectedVaultIds: selectedVaultIds,
        deviceName: deviceName,
        deviceType: deviceType,
      );
      state = state.copyWith(pairedHub: hub, syncing: false);
      final activeVid = ref.read(workspaceProvider).activeVault.id;
      if (hub.allowedVaultIds.contains(activeVid)) {
        await _client.bootstrapSnapshot(activeVid);
        await ref.read(workspaceProvider.notifier).refreshFromRepo(activeVid);
      }
      await _connectWs();
      return true;
    } catch (e) {
      state = state.copyWith(syncing: false, lastError: redactSecrets(e.toString()));
      return false;
    }
  }

  Future<void> syncNow() async {
    if (!state.isPaired || state.syncing) return;
    state = state.copyWith(syncing: true, lastError: null);
    try {
      final vid = ref.read(workspaceProvider).activeVault.id;
      await _client.syncDelta(vid);
      await ref.read(workspaceProvider.notifier).refreshFromRepo(vid);
      state = state.copyWith(
        syncing: false,
        pendingOpsCount: 0,
        lastSyncAt: DateTime.now(),
      );
    } catch (e) {
      await refreshPendingCount();
      state = state.copyWith(syncing: false, lastError: redactSecrets(e.toString()));
    }
  }

  Future<void> disconnect() async {
    await _client.unpair();
    state = const SyncUiState();
    await refreshPendingCount();
  }

  void sendPetAskReply(String askId, String choice, String? taskCode) {
    _client.sendWsJson({
      'type': 'pet_ask_reply',
      'askId': askId,
      'choice': choice,
      'taskCode': taskCode,
    });
  }

  void setByokProvider(String provider) => state = state.copyWith(byokProvider: provider);
}

final syncControllerProvider =
    NotifierProvider<SyncController, SyncUiState>(SyncController.new);

class PetChatState {
  const PetChatState({
    this.messages = const [],
    this.busy = false,
  });

  final List<PetMessage> messages;
  final bool busy;

  bool get hasPendingAsk =>
      messages.any((m) => m.ask != null && !m.ask!.resolved);

  PetChatState copyWith({List<PetMessage>? messages, bool? busy}) =>
      PetChatState(messages: messages ?? this.messages, busy: busy ?? this.busy);
}

class PetChatController extends Notifier<PetChatState> {
  @override
  PetChatState build() {
    final now = DateTime.now();
    return PetChatState(
      messages: [
        PetMessage(
          id: 'msg-welcome',
          role: 'pet',
          source: 'local',
          createdAt: now.subtract(const Duration(minutes: 4)),
          text: 'Chào bạn! Mình giữ đồng bộ với MCP Agent trên PC và hỗ trợ BYOK API khi offline.',
        ),
        PetMessage(
          id: 'msg-ask-fb12',
          role: 'agent',
          source: 'mcp',
          createdAt: now.subtract(const Duration(minutes: 1)),
          text: 'Antigravity (PC) đã hoàn tất AdaptiveAppShell cho [[FB-12]] và pass widget test.',
          ask: const PetAskRequest(
            id: 'ask-fb12',
            agentName: 'Antigravity',
            question: 'Chuyển [[FB-12]] sang cột Review?',
            taskCode: 'FB-12',
            choices: ['Duyệt → Review', 'Giữ Đang làm'],
          ),
        ),
      ],
    );
  }

  void receiveMcpAsk(Map<String, dynamic> payload) {
    final askId = (payload['id'] as String?) ?? 'ask-${DateTime.now().millisecondsSinceEpoch}';
    final question = (payload['question'] as String?) ?? 'Xác nhận thao tác từ PC?';
    final agent = (payload['agentName'] as String?) ?? 'MCP Agent';
    final taskCode = payload['taskCode'] as String?;
    final choices = ((payload['choices'] as List<dynamic>?) ?? ['Duyệt', 'Bỏ qua'])
        .map((e) => e.toString())
        .toList();
    final msg = PetMessage(
      id: 'msg-$askId',
      role: 'agent',
      source: 'mcp',
      createdAt: DateTime.now(),
      text: '$agent: $question',
      ask: PetAskRequest(
        id: askId,
        agentName: agent,
        question: question,
        taskCode: taskCode,
        choices: choices,
      ),
    );
    state = state.copyWith(messages: [...state.messages, msg]);
  }

  Future<void> respondToAsk(String messageId, String choice) async {
    final updated = <PetMessage>[];
    PetAskRequest? targetAsk;
    for (final m in state.messages) {
      if (m.id == messageId && m.ask != null) {
        targetAsk = m.ask!;
        updated.add(m.copyWith(ask: m.ask!.resolve(choice)));
      } else {
        updated.add(m);
      }
    }
    state = state.copyWith(messages: updated);

    if (targetAsk != null) {
      ref.read(syncControllerProvider.notifier).sendPetAskReply(
            targetAsk.id,
            choice,
            targetAsk.taskCode,
          );
      // If approved to Review, update task live so Docs Hub [[FB-12]] chip updates immediately!
      if (targetAsk.taskCode != null && choice.toLowerCase().contains('review')) {
        final ws = ref.read(workspaceProvider);
        final task = ws.taskByCode(targetAsk.taskCode!);
        if (task != null) {
          await ref.read(workspaceProvider.notifier).moveTaskToStatus(task, 'review');
        }
      }
    }
  }

  Future<void> sendUserMessage(String raw) async {
    final text = raw.trim();
    if (text.isEmpty || state.busy) return;
    final userMsg = PetMessage(
      id: 'u-${DateTime.now().millisecondsSinceEpoch}',
      role: 'user',
      text: text,
      createdAt: DateTime.now(),
    );
    state = state.copyWith(messages: [...state.messages, userMsg], busy: true);

    final byok = ref.read(byokClientProvider);
    final provider = ref.read(syncControllerProvider).byokProvider;
    final locale = ref.read(localeProvider).code;
    final openTasks = ref.read(workspaceProvider).tasks.where((t) => !t.isDone).toList();

    final reply = await byok.sendMessage(
      provider: provider,
      message: text,
      openTasks: openTasks,
      localeCode: locale,
    );

    final petMsg = PetMessage(
      id: 'p-${DateTime.now().millisecondsSinceEpoch}',
      role: 'pet',
      source: reply.source,
      text: reply.text,
      createdAt: DateTime.now(),
      ask: reply.suggestedTaskTitle != null
          ? PetAskRequest(
              id: 'create-${DateTime.now().millisecondsSinceEpoch}',
              agentName: 'Ferro Pet',
              question: 'Tạo thẻ: ${reply.suggestedTaskTitle}',
              choices: ['Tạo ngay', 'Hủy'],
            )
          : null,
    );
    state = state.copyWith(messages: [...state.messages, petMsg], busy: false);
  }
}

final petChatProvider =
    NotifierProvider<PetChatController, PetChatState>(PetChatController.new);
