import 'dart:async';
import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../bridge/ferro_bridge.dart';
import '../../bridge/models.dart';
import '../native/native_channels.dart';

String todayYmdLocal([DateTime? now]) {
  final d = now ?? DateTime.now();
  return '${d.year.toString().padLeft(4, '0')}-'
      '${d.month.toString().padLeft(2, '0')}-'
      '${d.day.toString().padLeft(2, '0')}';
}

/// Overridable repository provider (Rust FRB in app, InMemory in widget tests).
final ferroRepositoryProvider = Provider<FerroVaultRepository>((ref) {
  return InMemoryFerroVaultRepository();
});

final availableVaultsProvider = Provider<List<VaultInfo>>((ref) => const [
      VaultInfo(id: 'default', name: 'Personal', subtitle: 'Default Vault', colorHex: '#8b7cf6'),
      VaultInfo(id: 'work', name: 'Work / Dev', subtitle: 'Engineering', colorHex: '#5ea8f5'),
      VaultInfo(id: 'kaden', name: 'KADEN', subtitle: 'Home & Life', colorHex: '#e0a943'),
    ]);

class WorkspaceState {
  const WorkspaceState({
    required this.activeVault,
    this.projects = const [],
    this.lanesByProject = const {},
    this.tasks = const [],
    this.docs = const [],
    this.selectedProjectId,
    this.selectedTaskId,
    this.selectedBoardLane = 'todo',
    this.filterOverdueOnly = false,
    this.loading = true,
    this.activeTab = 0,
    this.selectedDocId,
  });

  final VaultInfo activeVault;
  final List<ProjectDto> projects;
  final Map<String, List<LaneDto>> lanesByProject;
  final List<TaskDto> tasks;
  final List<DocItem> docs;
  final String? selectedProjectId;
  final String? selectedTaskId;
  final String selectedBoardLane;
  final bool filterOverdueOnly;
  final bool loading;
  final int activeTab; // 0 Home, 1 Board, 2 Docs, 3 Focus
  final String? selectedDocId;

  ProjectDto? projectById(String id) {
    for (final p in projects) {
      if (p.id == id) return p;
    }
    return null;
  }

  ProjectDto? projectByKey(String key) {
    final k = key.toUpperCase();
    for (final p in projects) {
      if (p.key.toUpperCase() == k) return p;
    }
    return null;
  }

  String codeForTask(TaskDto t) {
    final p = projectById(t.projectId);
    return '${p?.key ?? 'TSK'}-${t.number}';
  }

  TaskDto? taskById(String? id) {
    if (id == null) return null;
    for (final t in tasks) {
      if (t.id == id) return t;
    }
    return null;
  }

  TaskDto? taskByCode(String code) {
    final normalized = code.trim().toUpperCase();
    for (final t in tasks) {
      if (codeForTask(t).toUpperCase() == normalized) return t;
    }
    return null;
  }

  List<TaskDto> get filteredTasks {
    final today = todayYmdLocal();
    return tasks.where((t) {
      if (selectedProjectId != null && t.projectId != selectedProjectId) {
        return false;
      }
      if (filterOverdueOnly && !t.isOverdue(today)) {
        return false;
      }
      return true;
    }).toList(growable: false);
  }

  List<TaskDto> get topThreeFocus {
    final open = filteredTasks.where((t) => !t.isDone).toList();
    int rank(String p) => switch (p) {
          'urgent' => 0,
          'high' => 1,
          'medium' => 2,
          'low' => 3,
          _ => 4,
        };
    open.sort((a, b) {
      final r = rank(a.priority).compareTo(rank(b.priority));
      if (r != 0) return r;
      if (a.status == 'doing' && b.status != 'doing') return -1;
      if (b.status == 'doing' && a.status != 'doing') return 1;
      return a.number.compareTo(b.number);
    });
    return open.take(3).toList(growable: false);
  }

  int get overdueCount {
    final today = todayYmdLocal();
    return tasks.where((t) => t.isOverdue(today)).length;
  }

  WorkspaceState copyWith({
    VaultInfo? activeVault,
    List<ProjectDto>? projects,
    Map<String, List<LaneDto>>? lanesByProject,
    List<TaskDto>? tasks,
    List<DocItem>? docs,
    Object? selectedProjectId = _wsSentinel,
    Object? selectedTaskId = _wsSentinel,
    String? selectedBoardLane,
    bool? filterOverdueOnly,
    bool? loading,
    int? activeTab,
    Object? selectedDocId = _wsSentinel,
  }) =>
      WorkspaceState(
        activeVault: activeVault ?? this.activeVault,
        projects: projects ?? this.projects,
        lanesByProject: lanesByProject ?? this.lanesByProject,
        tasks: tasks ?? this.tasks,
        docs: docs ?? this.docs,
        selectedProjectId: identical(selectedProjectId, _wsSentinel)
            ? this.selectedProjectId
            : selectedProjectId as String?,
        selectedTaskId: identical(selectedTaskId, _wsSentinel)
            ? this.selectedTaskId
            : selectedTaskId as String?,
        selectedBoardLane: selectedBoardLane ?? this.selectedBoardLane,
        filterOverdueOnly: filterOverdueOnly ?? this.filterOverdueOnly,
        loading: loading ?? this.loading,
        activeTab: activeTab ?? this.activeTab,
        selectedDocId: identical(selectedDocId, _wsSentinel)
            ? this.selectedDocId
            : selectedDocId as String?,
      );
}

const Object _wsSentinel = Object();

class WorkspaceController extends Notifier<WorkspaceState> {
  late FerroVaultRepository _repo;

  @override
  WorkspaceState build() {
    _repo = ref.watch(ferroRepositoryProvider);
    final firstVault = ref.read(availableVaultsProvider).first;
    final initial = WorkspaceState(
      activeVault: firstVault,
      docs: _seedDocs(firstVault.id),
      selectedDocId: 'doc-arch',
      loading: true,
    );
    Future.microtask(() => loadVault(firstVault));
    return initial;
  }

  static List<DocItem> _seedDocs(String vaultId) => [
        DocItem(
          id: 'doc-arch',
          relPath: 'mobile/architecture.md',
          title: 'Kiến trúc Mobile v1.0.0',
          updatedAt: DateTime(2027, 1, 2, 10, 30),
          content: '''---
title: Kiến trúc Mobile v1.0.0
owner: LMT
status: Active
vault: $vaultId
---
# Ferro Board Mobile

Ứng dụng kết nối trực tiếp `crates/ferro-core` qua `flutter_rust_bridge` v2 với SQLite WAL cục bộ và Impeller 120fps.

## Trọng tâm triển khai
- Hoàn thiện shell 3 ngưỡng tại [[FB-12]] trước khi chạy kiểm thử tablet.
- Xác thực chứng chỉ bằng SHA-256 fingerprint trong [[FB-13]].
- Kiểm chứng khôi phục Pomodoro sau khi tắt màn hình ở [[FB-14]].
- Đồng bộ trang changelog phát hành tại [[WEB-4]].
''',
        ),
        DocItem(
          id: 'doc-sync',
          relPath: 'sync/lan-protocol.md',
          title: 'Giao thức LAN Sync v1.4',
          updatedAt: DateTime(2027, 1, 1, 21, 15),
          content: '''---
title: Giao thức LAN Sync v1.4
protocol: HLC-OpLog-v2
port: 27443
---
# Đồng bộ LAN Pinned TLS

- Khám phá tự động qua `_ferroboard._tcp.local` (Android MulticastLock 6–8s).
- Mọi thao tác offline xếp hàng trong `ferro_sync_oplog`, tự flush khi nối lại.
- Tác vụ liên quan: [[FB-13]] và [[FB-15]].
''',
        ),
      ];

  Future<void> loadVault(VaultInfo vault, {String? dbPath}) async {
    state = state.copyWith(activeVault: vault, loading: true, selectedTaskId: null);
    await _repo.openVault(vault.id, dbPath ?? vault.dbPath ?? ':memory:');
    await _repo.seedIfEmpty(vault.id, todayYmdLocal());
    await refreshFromRepo(vault.id);
  }

  Future<void> refreshFromRepo([String? vaultId]) async {
    final vid = vaultId ?? state.activeVault.id;
    final projects = await _repo.listProjects(vid);
    final lanesMap = <String, List<LaneDto>>{};
    final allTasks = <TaskDto>[];
    for (final p in projects) {
      lanesMap[p.id] = await _repo.listLanes(vid, p.id);
      allTasks.addAll(await _repo.listTasks(vid, p.id));
    }
    state = state.copyWith(
      projects: projects,
      lanesByProject: lanesMap,
      tasks: allTasks,
      loading: false,
      docs: state.docs.isEmpty ? _seedDocs(vid) : state.docs,
    );
    _pushWidgetUpdate();
  }

  void _pushWidgetUpdate() {
    final top = state.topThreeFocus
        .map((t) => {'code': state.codeForTask(t), 'title': t.title, 'priority': t.priority})
        .toList(growable: false);
    NativeChannels.updateFocusWidget(top);
  }

  void setTab(int idx) => state = state.copyWith(activeTab: idx);

  void selectProjectFilter(String? projectId) =>
      state = state.copyWith(selectedProjectId: projectId, filterOverdueOnly: false);

  void toggleOverdueFilter() =>
      state = state.copyWith(filterOverdueOnly: !state.filterOverdueOnly);

  void selectBoardLane(String statusOrKey) =>
      state = state.copyWith(selectedBoardLane: statusOrKey);

  void selectTask(String? taskId) => state = state.copyWith(selectedTaskId: taskId);

  void selectDoc(String? docId) => state = state.copyWith(selectedDocId: docId);

  void updateDocContent(String docId, String content) {
    final next = state.docs
        .map((d) => d.id == docId ? d.copyWith(content: content, updatedAt: DateTime.now()) : d)
        .toList(growable: false);
    state = state.copyWith(docs: next);
  }

  Future<TaskDto?> quickCreateTask(String title, {String? notes}) async {
    final clean = title.trim();
    if (clean.isEmpty) return null;
    final targetProject = state.selectedProjectId != null
        ? state.projectById(state.selectedProjectId!)
        : state.projects.firstOrNull;
    if (targetProject == null) return null;
    final lanes = state.lanesByProject[targetProject.id] ?? const [];
    final todoLane = lanes.where((l) => l.status == 'todo').firstOrNull ?? lanes.firstOrNull;
    if (todoLane == null) return null;

    var created = await _repo.createTask(state.activeVault.id, todoLane.id, clean);
    if (notes != null && notes.trim().isNotEmpty) {
      created = await _repo.updateTaskPatch(state.activeVault.id, created.id, {'notes': notes.trim()});
    }
    await refreshFromRepo();
    return created;
  }

  Future<void> toggleTaskDone(TaskDto task) async {
    final nextStatus = task.isDone ? 'todo' : 'done';
    await _repo.updateTaskPatch(state.activeVault.id, task.id, {'status': nextStatus});
    await refreshFromRepo();
  }

  Future<void> updateTask(String taskId, Map<String, dynamic> patch) async {
    await _repo.updateTaskPatch(state.activeVault.id, taskId, patch);
    await refreshFromRepo();
  }

  Future<void> moveTaskToStatus(TaskDto task, String targetKey) async {
    final lanes = state.lanesByProject[task.projectId] ?? const [];
    final matched = lanes.where((l) {
      final n = l.name.toLowerCase();
      if (targetKey == 'review') return n == 'review';
      if (targetKey == 'doing') return l.status == 'doing' && n != 'review';
      return l.status == targetKey;
    }).firstOrNull;
    if (matched != null) {
      await _repo.moveTask(state.activeVault.id, task.id, matched.id, 0);
      if (targetKey == 'review') {
        await _repo.updateTaskPatch(state.activeVault.id, task.id, {'status': 'review'});
      }
    } else {
      await _repo.updateTaskPatch(state.activeVault.id, task.id, {'status': targetKey});
    }
    await refreshFromRepo();
  }

  Future<void> deleteTask(String taskId) async {
    await _repo.deleteTaskTombstone(state.activeVault.id, taskId);
    if (state.selectedTaskId == taskId) {
      state = state.copyWith(selectedTaskId: null);
    }
    await refreshFromRepo();
  }

  Future<void> applyRemoteOpsAndRefresh(String vaultId, List<SyncOpDto> ops) async {
    if (ops.isEmpty) return;
    await _repo.applyRemoteOplog(vaultId, ops);
    if (vaultId == state.activeVault.id) {
      await refreshFromRepo(vaultId);
    }
  }

  String exportVaultSnapshotDebugJson() => jsonEncode({
        'vault': state.activeVault.id,
        'taskCount': state.tasks.length,
      });
}

final workspaceProvider =
    NotifierProvider<WorkspaceController, WorkspaceState>(WorkspaceController.new);
