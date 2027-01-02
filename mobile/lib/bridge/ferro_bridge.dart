import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:crypto/crypto.dart';
import 'package:uuid/uuid.dart';
import 'frb_generated/api.dart' as frb;
import 'models.dart';

/// Unified vault repository contract allowing async Rust FRB execution in production
/// and deterministic in-memory execution in fast Flutter widget/unit tests.
abstract class FerroVaultRepository {
  Future<String> openVault(String vaultId, String dbPath);
  Future<void> seedIfEmpty(String vaultId, String todayYmd);
  Future<List<ProjectDto>> listProjects(String vaultId, {bool includeArchived = false});
  Future<List<LaneDto>> listLanes(String vaultId, String projectId);
  Future<List<TaskDto>> listTasks(String vaultId, String projectId);
  Future<TaskDto> createTask(String vaultId, String laneId, String title);
  Future<TaskDto> updateTaskPatch(String vaultId, String taskId, Map<String, dynamic> patch);
  Future<TaskDto> moveTask(String vaultId, String taskId, String laneId, int index);
  Future<void> deleteTaskTombstone(String vaultId, String taskId);
  Future<PairingQrPayload> parseQrPairing(String rawJson);
  Future<int> latestSyncSeq(String vaultId);
  Future<String> exportSnapshotJson(String vaultId);
  Future<void> importSnapshotJson(String vaultId, String bundleJson);
  Future<List<SyncOpDto>> pullOplogSince(String vaultId, int sinceSeq, {int limit = 500});
  Future<int> applyRemoteOplog(String vaultId, List<SyncOpDto> ops);
  Future<String> verifyAndStoreBlob(String vaultRoot, String expectedSha256, Uint8List bytes);
  Future<Uint8List?> readBlob(String vaultRoot, String sha256Hex);
  Future<bool> blobExists(String vaultRoot, String sha256Hex);
  Future<String> applyRemoteDoc({
    required String docsRoot,
    required String relPath,
    required String content,
    String? baseSha256,
    required String deviceName,
    required String dateYmd,
  });
}

/// Fast in-memory repository with realistic demo data + HLC Op-Log simulation for tests & web/fallback.
class InMemoryFerroVaultRepository implements FerroVaultRepository {
  static const _uuid = Uuid();

  final Map<String, String> _deviceIds = {};
  final Map<String, List<ProjectDto>> _projects = {};
  final Map<String, List<LaneDto>> _lanes = {};
  final Map<String, List<TaskDto>> _tasks = {};
  final Map<String, List<SyncOpDto>> _oplogs = {};
  final Map<String, int> _seq = {};
  final Map<String, Map<String, Uint8List>> _blobs = {};

  int _nextSeq(String vaultId) {
    final n = (_seq[vaultId] ?? 0) + 1;
    _seq[vaultId] = n;
    return n;
  }

  void _recordOp(
    String vaultId,
    String entityType,
    String entityId,
    String fieldName,
    Object? value, {
    bool deleted = false,
  }) {
    final dev = _deviceIds[vaultId] ?? 'mobile-local';
    final nowMs = DateTime.now().toUtc().millisecondsSinceEpoch;
    final seq = _nextSeq(vaultId);
    final hlc = '${nowMs.toString().padLeft(13, '0')}-${(seq & 0xFFFF).toRadixString(16).padLeft(4, '0')}-$dev';
    _oplogs.putIfAbsent(vaultId, () => []).add(
          SyncOpDto(
            syncSeq: seq,
            opId: _uuid.v4(),
            deviceId: dev,
            hlcTs: hlc,
            entityType: entityType,
            entityId: entityId,
            fieldName: fieldName,
            valueJson: jsonEncode(value),
            deleted: deleted,
            appliedAt: nowMs,
          ),
        );
  }

  @override
  Future<String> openVault(String vaultId, String dbPath) async {
    return _deviceIds.putIfAbsent(vaultId, () => 'mob-${vaultId.hashCode.abs().toRadixString(16)}');
  }

  @override
  Future<void> seedIfEmpty(String vaultId, String todayYmd) async {
    if ((_projects[vaultId] ?? const []).isNotEmpty) return;
    final specs = const [
      ('p-fb', 'FB', 'FerroBoard App', 'smartphone', '#8b7cf6'),
      ('p-web', 'WEB', 'Personal Website', 'globe', '#5ea8f5'),
      ('p-home', 'HOME', 'Home Renovation', 'home', '#e0a943'),
      ('p-jp', 'JP', 'Learning Japanese', 'book', '#e06c85'),
    ];
    final projects = <ProjectDto>[];
    final lanes = <LaneDto>[];
    for (var i = 0; i < specs.length; i++) {
      final (pid, key, name, icon, color) = specs[i];
      projects.add(ProjectDto(id: pid, key: key, name: name, icon: icon, color: color, sortOrder: i));
      lanes.addAll([
        LaneDto(id: '$pid-backlog', projectId: pid, name: 'Backlog', status: 'backlog', sortOrder: 0),
        LaneDto(id: '$pid-todo', projectId: pid, name: 'To Do', status: 'todo', sortOrder: 1),
        LaneDto(id: '$pid-doing', projectId: pid, name: 'In Progress', status: 'doing', sortOrder: 2),
        LaneDto(id: '$pid-review', projectId: pid, name: 'Review', status: 'review', sortOrder: 3),
        LaneDto(id: '$pid-done', projectId: pid, name: 'Done', status: 'done', sortOrder: 4),
      ]);
    }
    _projects[vaultId] = projects;
    _lanes[vaultId] = lanes;

    final now = DateTime.now().toUtc().millisecondsSinceEpoch;
    final yesterday = _shiftDay(todayYmd, -1);
    final tomorrow = _shiftDay(todayYmd, 1);
    final inTwoDays = _shiftDay(todayYmd, 2);

    _tasks[vaultId] = [
      TaskDto(
        id: 't-fb-12',
        projectId: 'p-fb',
        laneId: 'p-fb-doing',
        number: 12,
        title: 'Hoàn thiện AdaptiveAppShell 3 ngưỡng',
        notes: 'Đối chiếu 390dp / 768dp / 1080dp trên cả 4 theme. Tham chiếu [[FB-13]] và [[WEB-4]].',
        status: 'doing',
        priority: 'urgent',
        dueDate: todayYmd,
        sortOrder: 0,
        createdAt: now - 86400000,
        attachments: const [
          BlobAttachmentRef(
            sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
            filename: 'shell-preview.webp',
            sizeBytes: 42180,
          ),
        ],
      ),
      TaskDto(
        id: 't-fb-13',
        projectId: 'p-fb',
        laneId: 'p-fb-review',
        number: 13,
        title: 'Tích hợp TLS SPKI Pinning & mDNS',
        notes: 'Xác thực SHA-256 cert DER từ QR PC Hub v1.4.0, fallback nhập IP thủ công.',
        status: 'review',
        priority: 'high',
        dueDate: todayYmd,
        sortOrder: 1,
        createdAt: now - 72000000,
      ),
      TaskDto(
        id: 't-fb-14',
        projectId: 'p-fb',
        laneId: 'p-fb-todo',
        number: 14,
        title: 'Viết unit test Pomodoro recovery',
        notes: 'Lưu started_at_utc, kiểm chứng sau khi ngủ 10 phút.',
        status: 'todo',
        priority: 'medium',
        dueDate: tomorrow,
        sortOrder: 2,
        createdAt: now - 54000000,
      ),
      TaskDto(
        id: 't-fb-15',
        projectId: 'p-fb',
        laneId: 'p-fb-backlog',
        number: 15,
        title: 'Đóng gói release APK split-per-abi',
        notes: 'Bật lto, opt-level = z, strip = true cho libferro_mobile_bridge.so.',
        status: 'backlog',
        priority: 'low',
        dueDate: inTwoDays,
        sortOrder: 3,
        createdAt: now - 36000000,
      ),
      TaskDto(
        id: 't-fb-11',
        projectId: 'p-fb',
        laneId: 'p-fb-done',
        number: 11,
        title: 'Tách sạch crate ferro-core',
        notes: '0 phụ thuộc tauri/windows/openssl.',
        status: 'done',
        priority: 'high',
        dueDate: yesterday,
        sortOrder: 4,
        createdAt: now - 172800000,
        completedAt: now - 20000000,
      ),
      TaskDto(
        id: 't-web-4',
        projectId: 'p-web',
        laneId: 'p-web-doing',
        number: 4,
        title: 'Cập nhật trang changelog v1.4.0',
        notes: 'Thêm ảnh chụp đồng bộ LAN 3 thiết bị.',
        status: 'doing',
        priority: 'high',
        dueDate: todayYmd,
        sortOrder: 0,
        createdAt: now - 60000000,
      ),
      TaskDto(
        id: 't-home-2',
        projectId: 'p-home',
        laneId: 'p-home-todo',
        number: 2,
        title: 'Chọn màu sơn phòng làm việc',
        notes: 'Ưu tiên tông xanh rêu dịu #0e2422.',
        status: 'todo',
        priority: 'low',
        dueDate: yesterday,
        sortOrder: 0,
        createdAt: now - 190000000,
      ),
      TaskDto(
        id: 't-jp-7',
        projectId: 'p-jp',
        laneId: 'p-jp-todo',
        number: 7,
        title: 'Ôn 25 Kanji N3 tuần này',
        notes: 'Luyện đọc flashcards buổi tối.',
        status: 'todo',
        priority: 'medium',
        dueDate: tomorrow,
        sortOrder: 0,
        createdAt: now - 40000000,
      ),
    ];
  }

  static String _shiftDay(String ymd, int deltaDays) {
    final dt = DateTime.tryParse(ymd) ?? DateTime.now();
    final shifted = dt.add(Duration(days: deltaDays));
    return '${shifted.year.toString().padLeft(4, '0')}-'
        '${shifted.month.toString().padLeft(2, '0')}-'
        '${shifted.day.toString().padLeft(2, '0')}';
  }

  @override
  Future<List<ProjectDto>> listProjects(String vaultId, {bool includeArchived = false}) async {
    final list = _projects[vaultId] ?? const [];
    return list.where((p) => includeArchived || !p.archived).toList(growable: false);
  }

  @override
  Future<List<LaneDto>> listLanes(String vaultId, String projectId) async {
    final list = _lanes[vaultId] ?? const [];
    return list.where((l) => l.projectId == projectId).toList(growable: false);
  }

  @override
  Future<List<TaskDto>> listTasks(String vaultId, String projectId) async {
    final list = _tasks[vaultId] ?? const [];
    return list.where((t) => t.projectId == projectId && t.archivedAt == null).toList(growable: false);
  }

  @override
  Future<TaskDto> createTask(String vaultId, String laneId, String title) async {
    final lanes = _lanes[vaultId] ?? const [];
    final lane = lanes.firstWhere(
      (l) => l.id == laneId,
      orElse: () => lanes.first,
    );
    final tasks = _tasks.putIfAbsent(vaultId, () => []);
    final nextNum = tasks
            .where((t) => t.projectId == lane.projectId)
            .fold<int>(0, (acc, t) => t.number > acc ? t.number : acc) +
        1;
    final task = TaskDto(
      id: _uuid.v4(),
      projectId: lane.projectId,
      laneId: lane.id,
      number: nextNum,
      title: title.trim(),
      status: lane.status,
      priority: 'medium',
      dueDate: _shiftDay(DateTime.now().toIso8601String().substring(0, 10), 0),
      sortOrder: tasks.length,
      createdAt: DateTime.now().toUtc().millisecondsSinceEpoch,
    );
    tasks.insert(0, task);
    _recordOp(vaultId, 'task', task.id, '__create__', task.toJson());
    return task;
  }

  @override
  Future<TaskDto> updateTaskPatch(String vaultId, String taskId, Map<String, dynamic> patch) async {
    final tasks = _tasks[vaultId] ?? [];
    final idx = tasks.indexWhere((t) => t.id == taskId);
    if (idx < 0) throw StateError('Task not found: $taskId');
    var t = tasks[idx];
    if (patch.containsKey('title')) {
      t = t.copyWith(title: patch['title'] as String);
      _recordOp(vaultId, 'task', taskId, 'title', t.title);
    }
    if (patch.containsKey('notes')) {
      t = t.copyWith(notes: patch['notes'] as String);
      _recordOp(vaultId, 'task', taskId, 'notes', t.notes);
    }
    if (patch.containsKey('priority')) {
      t = t.copyWith(priority: patch['priority'] as String);
      _recordOp(vaultId, 'task', taskId, 'priority', t.priority);
    }
    if (patch.containsKey('dueDate')) {
      t = t.copyWith(dueDate: patch['dueDate'] as String?);
      _recordOp(vaultId, 'task', taskId, 'due_date', t.dueDate);
    }
    if (patch.containsKey('status')) {
      final st = patch['status'] as String;
      final lanes = _lanes[vaultId] ?? const [];
      final targetLane = lanes.where((l) => l.projectId == t.projectId && l.status == st).firstOrNull;
      t = t.copyWith(
        status: st,
        laneId: targetLane?.id ?? t.laneId,
        completedAt: st == 'done' ? DateTime.now().toUtc().millisecondsSinceEpoch : null,
      );
      _recordOp(vaultId, 'task', taskId, 'status', st);
    }
    if (patch.containsKey('laneId')) {
      final lid = patch['laneId'] as String;
      final lane = (_lanes[vaultId] ?? const []).where((l) => l.id == lid).firstOrNull;
      t = t.copyWith(
        laneId: lid,
        status: lane?.status ?? t.status,
      );
      _recordOp(vaultId, 'task', taskId, 'lane_id', lid);
    }
    tasks[idx] = t;
    return t;
  }

  @override
  Future<TaskDto> moveTask(String vaultId, String taskId, String laneId, int index) =>
      updateTaskPatch(vaultId, taskId, {'laneId': laneId});

  @override
  Future<void> deleteTaskTombstone(String vaultId, String taskId) async {
    (_tasks[vaultId] ?? []).removeWhere((t) => t.id == taskId);
    _recordOp(vaultId, 'task', taskId, '__delete__', null, deleted: true);
  }

  @override
  Future<PairingQrPayload> parseQrPairing(String rawJson) async {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final qr = PairingQrPayload.fromJson(map);
    if (qr.v != 1 || qr.urls.isEmpty || qr.token.isEmpty || qr.certFp.isEmpty) {
      throw const FormatException('Invalid QR pairing payload');
    }
    return qr;
  }

  @override
  Future<int> latestSyncSeq(String vaultId) async => _seq[vaultId] ?? 0;

  @override
  Future<String> exportSnapshotJson(String vaultId) async => jsonEncode({
        'vaultId': vaultId,
        'snapshotSeq': _seq[vaultId] ?? 0,
        'projects': (_projects[vaultId] ?? const []).map((p) => p.toJson()).toList(),
        'lanes': (_lanes[vaultId] ?? const []).map((l) => l.toJson()).toList(),
        'tasks': (_tasks[vaultId] ?? const []).map((t) => t.toJson()).toList(),
      });

  @override
  Future<void> importSnapshotJson(String vaultId, String bundleJson) async {
    final map = jsonDecode(bundleJson) as Map<String, dynamic>;
    if (map['projects'] is List) {
      _projects[vaultId] = (map['projects'] as List)
          .cast<Map<String, dynamic>>()
          .map(ProjectDto.fromJson)
          .toList();
    }
    if (map['lanes'] is List) {
      _lanes[vaultId] = (map['lanes'] as List)
          .cast<Map<String, dynamic>>()
          .map(LaneDto.fromJson)
          .toList();
    }
    if (map['tasks'] is List) {
      _tasks[vaultId] = (map['tasks'] as List)
          .cast<Map<String, dynamic>>()
          .map(TaskDto.fromJson)
          .toList();
    }
    _seq[vaultId] = (map['snapshotSeq'] as num?)?.toInt() ?? 0;
  }

  @override
  Future<List<SyncOpDto>> pullOplogSince(String vaultId, int sinceSeq, {int limit = 500}) async {
    final ops = _oplogs[vaultId] ?? const [];
    return ops.where((o) => o.syncSeq > sinceSeq).take(limit).toList(growable: false);
  }

  @override
  Future<int> applyRemoteOplog(String vaultId, List<SyncOpDto> ops) async {
    var applied = 0;
    final tasks = _tasks.putIfAbsent(vaultId, () => []);
    final seen = (_oplogs.putIfAbsent(vaultId, () => [])).map((e) => e.opId).toSet();
    for (final op in ops) {
      if (seen.contains(op.opId)) continue;
      seen.add(op.opId);
      _oplogs[vaultId]!.add(op);
      if (op.syncSeq > (_seq[vaultId] ?? 0)) _seq[vaultId] = op.syncSeq;

      if (op.entityType == 'task') {
        if (op.deleted || op.fieldName == '__delete__') {
          tasks.removeWhere((t) => t.id == op.entityId);
          applied++;
          continue;
        }
        final decoded = jsonDecode(op.valueJson);
        if (op.fieldName == '__create__' && decoded is Map<String, dynamic>) {
          if (!tasks.any((t) => t.id == op.entityId)) {
            tasks.add(TaskDto.fromJson(decoded));
            applied++;
          }
          continue;
        }
        final idx = tasks.indexWhere((t) => t.id == op.entityId);
        if (idx >= 0) {
          var t = tasks[idx];
          switch (op.fieldName) {
            case 'title':
              if (decoded is String) t = t.copyWith(title: decoded);
            case 'notes':
              if (decoded is String) t = t.copyWith(notes: decoded);
            case 'status':
              if (decoded is String) t = t.copyWith(status: decoded);
            case 'priority':
              if (decoded is String) t = t.copyWith(priority: decoded);
            case 'due_date':
              t = t.copyWith(dueDate: decoded as String?);
          }
          tasks[idx] = t;
          applied++;
        }
      }
    }
    return applied;
  }

  @override
  Future<String> verifyAndStoreBlob(String vaultRoot, String expectedSha256, Uint8List bytes) async {
    final actual = sha256.convert(bytes).toString().toLowerCase();
    final expected = expectedSha256.trim().toLowerCase();
    if (actual != expected) {
      throw FormatException('Blob SHA-256 mismatch: expected $expected, got $actual');
    }
    _blobs.putIfAbsent(vaultRoot, () => {})[actual] = bytes;
    return actual;
  }

  @override
  Future<Uint8List?> readBlob(String vaultRoot, String sha256Hex) async =>
      _blobs[vaultRoot]?[sha256Hex.trim().toLowerCase()];

  @override
  Future<bool> blobExists(String vaultRoot, String sha256Hex) async =>
      _blobs[vaultRoot]?.containsKey(sha256Hex.trim().toLowerCase()) ?? false;

  @override
  Future<String> applyRemoteDoc({
    required String docsRoot,
    required String relPath,
    required String content,
    String? baseSha256,
    required String deviceName,
    required String dateYmd,
  }) async {
    final sha = sha256.convert(utf8.encode(content)).toString();
    return jsonEncode({'status': 'updated', 'relPath': relPath, 'newSha256': sha});
  }
}

/// Production repository backed by `crates/ferro-core` over `flutter_rust_bridge` v2.
/// Every method executes asynchronously on FRB's Rust worker thread pool (zero UI isolate blocking).
class RustFerroVaultRepository implements FerroVaultRepository {
  RustFerroVaultRepository({required this.rootDir});

  final String rootDir;

  String _dbPathFor(String vaultId, String requested) {
    if (requested == ':memory:' || requested.endsWith('.sqlite')) {
      return requested;
    }
    final dir = Directory('$rootDir/vaults/$vaultId');
    if (!dir.existsSync()) dir.createSync(recursive: true);
    return '${dir.path}/OpenBoard.sqlite';
  }

  String _vaultRootFor(String vaultRoot) {
    if (vaultRoot.startsWith('/') || vaultRoot.contains(':')) return vaultRoot;
    return '$rootDir/vaults/$vaultRoot';
  }

  @override
  Future<String> openVault(String vaultId, String dbPath) =>
      frb.openVault(vaultId: vaultId, dbPath: _dbPathFor(vaultId, dbPath));

  @override
  Future<void> seedIfEmpty(String vaultId, String todayYmd) async {
    await frb.seedDemoVaultIfEmpty(vaultId: vaultId, todayYmd: todayYmd);
  }

  @override
  Future<List<ProjectDto>> listProjects(String vaultId, {bool includeArchived = false}) async {
    final raw = await frb.listProjects(vaultId: vaultId, includeArchived: includeArchived);
    return (jsonDecode(raw) as List<dynamic>)
        .cast<Map<String, dynamic>>()
        .map(ProjectDto.fromJson)
        .toList(growable: false);
  }

  @override
  Future<List<LaneDto>> listLanes(String vaultId, String projectId) async {
    final raw = await frb.listLanes(vaultId: vaultId, projectId: projectId);
    return (jsonDecode(raw) as List<dynamic>)
        .cast<Map<String, dynamic>>()
        .map(LaneDto.fromJson)
        .toList(growable: false);
  }

  @override
  Future<List<TaskDto>> listTasks(String vaultId, String projectId) async {
    final raw = await frb.listTasks(vaultId: vaultId, projectId: projectId);
    return (jsonDecode(raw) as List<dynamic>)
        .cast<Map<String, dynamic>>()
        .map(TaskDto.fromJson)
        .toList(growable: false);
  }

  @override
  Future<TaskDto> createTask(String vaultId, String laneId, String title) async {
    final raw = await frb.createTask(vaultId: vaultId, laneId: laneId, title: title);
    return TaskDto.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  @override
  Future<TaskDto> updateTaskPatch(String vaultId, String taskId, Map<String, dynamic> patch) async {
    final raw = await frb.updateTaskPatch(
      vaultId: vaultId,
      taskId: taskId,
      patchJson: jsonEncode(patch),
    );
    return TaskDto.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  @override
  Future<TaskDto> moveTask(String vaultId, String taskId, String laneId, int index) async {
    final raw = await frb.moveTask(
      vaultId: vaultId,
      taskId: taskId,
      laneId: laneId,
      index: index,
    );
    return TaskDto.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  @override
  Future<void> deleteTaskTombstone(String vaultId, String taskId) =>
      frb.deleteTaskTombstone(vaultId: vaultId, taskId: taskId);

  @override
  Future<PairingQrPayload> parseQrPairing(String rawJson) async {
    final raw = await frb.parseQrPairing(rawJson: rawJson);
    return PairingQrPayload.fromJson(jsonDecode(raw) as Map<String, dynamic>);
  }

  @override
  Future<int> latestSyncSeq(String vaultId) => frb.latestSyncSeq(vaultId: vaultId);

  @override
  Future<String> exportSnapshotJson(String vaultId) =>
      frb.exportSyncSnapshotJson(vaultId: vaultId);

  @override
  Future<void> importSnapshotJson(String vaultId, String bundleJson) =>
      frb.importSyncSnapshotJson(vaultId: vaultId, bundleJson: bundleJson);

  @override
  Future<List<SyncOpDto>> pullOplogSince(String vaultId, int sinceSeq, {int limit = 500}) async {
    final raw = await frb.pullOplogSinceJson(
      vaultId: vaultId,
      sinceSeq: sinceSeq,
      limit: limit,
    );
    return (jsonDecode(raw) as List<dynamic>)
        .cast<Map<String, dynamic>>()
        .map(SyncOpDto.fromJson)
        .toList(growable: false);
  }

  @override
  Future<int> applyRemoteOplog(String vaultId, List<SyncOpDto> ops) async {
    final raw = await frb.applyRemoteOplogJson(
      vaultId: vaultId,
      opsJson: jsonEncode(ops.map((o) => o.toJson()).toList()),
    );
    final map = jsonDecode(raw) as Map<String, dynamic>;
    return (map['applied'] as num?)?.toInt() ?? 0;
  }

  @override
  Future<String> verifyAndStoreBlob(String vaultRoot, String expectedSha256, Uint8List bytes) =>
      frb.verifyAndStoreBlob(
        vaultRoot: _vaultRootFor(vaultRoot),
        expectedSha256: expectedSha256,
        bytes: bytes,
      );

  @override
  Future<Uint8List?> readBlob(String vaultRoot, String sha256Hex) =>
      frb.readBlob(vaultRoot: _vaultRootFor(vaultRoot), sha256: sha256Hex);

  @override
  Future<bool> blobExists(String vaultRoot, String sha256Hex) =>
      frb.blobExists(vaultRoot: _vaultRootFor(vaultRoot), sha256: sha256Hex);

  @override
  Future<String> applyRemoteDoc({
    required String docsRoot,
    required String relPath,
    required String content,
    String? baseSha256,
    required String deviceName,
    required String dateYmd,
  }) =>
      frb.applyRemoteDoc(
        docsRoot: docsRoot,
        relPath: relPath,
        content: content,
        baseSha256: baseSha256,
        deviceName: deviceName,
        dateYmd: dateYmd,
      );
}
