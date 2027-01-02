import 'package:flutter/foundation.dart';

/// Supported UI design systems × brightness combinations (100% parity with PC v1.4.0).
enum FerroThemeMode {
  glassDark,
  glassLight,
  m3Dark,
  m3Light;

  bool get isGlass => this == glassDark || this == glassLight;
  bool get isDark => this == glassDark || this == m3Dark;
  String get storageKey => name;

  static FerroThemeMode fromKey(String? raw) {
    return FerroThemeMode.values.firstWhere(
      (m) => m.name == raw,
      orElse: () => FerroThemeMode.glassDark,
    );
  }
}

enum AppLocale {
  vi,
  en;

  String get code => name;
  static AppLocale fromCode(String? raw) =>
      raw == 'en' ? AppLocale.en : AppLocale.vi;
}

class ProjectDto {
  final String id;
  final String key;
  final String name;
  final String icon;
  final String color;
  final bool archived;
  final int sortOrder;

  const ProjectDto({
    required this.id,
    required this.key,
    required this.name,
    this.icon = 'folder',
    required this.color,
    this.archived = false,
    this.sortOrder = 0,
  });

  factory ProjectDto.fromJson(Map<String, dynamic> j) => ProjectDto(
        id: j['id'] as String,
        key: j['key'] as String,
        name: j['name'] as String,
        icon: (j['icon'] as String?) ?? 'folder',
        color: (j['color'] as String?) ?? '#8b7cf6',
        archived: (j['archived'] as bool?) ?? false,
        sortOrder: (j['sortOrder'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'key': key,
        'name': name,
        'icon': icon,
        'color': color,
        'archived': archived,
        'sortOrder': sortOrder,
      };
}

class LaneDto {
  final String id;
  final String projectId;
  final String name;
  final String status;
  final int sortOrder;

  const LaneDto({
    required this.id,
    required this.projectId,
    required this.name,
    required this.status,
    this.sortOrder = 0,
  });

  factory LaneDto.fromJson(Map<String, dynamic> j) => LaneDto(
        id: j['id'] as String,
        projectId: j['projectId'] as String,
        name: j['name'] as String,
        status: (j['status'] as String?) ?? 'todo',
        sortOrder: (j['sortOrder'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'projectId': projectId,
        'name': name,
        'status': status,
        'sortOrder': sortOrder,
      };
}

@immutable
class TaskDto {
  final String id;
  final String projectId;
  final String laneId;
  final int number;
  final String title;
  final String notes;
  final String status;
  final String priority;
  final String? dueDate;
  final int sortOrder;
  final int createdAt;
  final int? completedAt;
  final int? archivedAt;
  final List<String> labelIds;
  final String? parentId;
  final List<BlobAttachmentRef> attachments;

  const TaskDto({
    required this.id,
    required this.projectId,
    required this.laneId,
    required this.number,
    required this.title,
    this.notes = '',
    this.status = 'todo',
    this.priority = 'medium',
    this.dueDate,
    this.sortOrder = 0,
    this.createdAt = 0,
    this.completedAt,
    this.archivedAt,
    this.labelIds = const [],
    this.parentId,
    this.attachments = const [],
  });

  bool get isDone => status == 'done';

  String codeFor(String projectKey) => '$projectKey-$number';

  bool isOverdue(String todayYmd) =>
      !isDone && dueDate != null && dueDate!.isNotEmpty && dueDate!.compareTo(todayYmd) < 0;

  bool isDueToday(String todayYmd) =>
      !isDone && dueDate == todayYmd;

  TaskDto copyWith({
    String? laneId,
    String? title,
    String? notes,
    String? status,
    String? priority,
    Object? dueDate = _sentinel,
    int? sortOrder,
    Object? completedAt = _sentinel,
    List<BlobAttachmentRef>? attachments,
  }) {
    return TaskDto(
      id: id,
      projectId: projectId,
      laneId: laneId ?? this.laneId,
      number: number,
      title: title ?? this.title,
      notes: notes ?? this.notes,
      status: status ?? this.status,
      priority: priority ?? this.priority,
      dueDate: identical(dueDate, _sentinel) ? this.dueDate : dueDate as String?,
      sortOrder: sortOrder ?? this.sortOrder,
      createdAt: createdAt,
      completedAt: identical(completedAt, _sentinel) ? this.completedAt : completedAt as int?,
      archivedAt: archivedAt,
      labelIds: labelIds,
      parentId: parentId,
      attachments: attachments ?? this.attachments,
    );
  }

  factory TaskDto.fromJson(Map<String, dynamic> j) => TaskDto(
        id: j['id'] as String,
        projectId: j['projectId'] as String,
        laneId: j['laneId'] as String,
        number: (j['number'] as num?)?.toInt() ?? 0,
        title: (j['title'] as String?) ?? '',
        notes: (j['notes'] as String?) ?? '',
        status: (j['status'] as String?) ?? 'todo',
        priority: (j['priority'] as String?) ?? 'none',
        dueDate: j['dueDate'] as String?,
        sortOrder: (j['sortOrder'] as num?)?.toInt() ?? 0,
        createdAt: (j['createdAt'] as num?)?.toInt() ?? 0,
        completedAt: (j['completedAt'] as num?)?.toInt(),
        archivedAt: (j['archivedAt'] as num?)?.toInt(),
        labelIds: (j['labelIds'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? const [],
        parentId: j['parentId'] as String?,
      );

  Map<String, dynamic> toJson() => {
        'id': id,
        'projectId': projectId,
        'laneId': laneId,
        'number': number,
        'title': title,
        'notes': notes,
        'status': status,
        'priority': priority,
        'dueDate': dueDate,
        'sortOrder': sortOrder,
        'createdAt': createdAt,
        'completedAt': completedAt,
        'archivedAt': archivedAt,
        'labelIds': labelIds,
        'parentId': parentId,
      };
}

const Object _sentinel = Object();

class BlobAttachmentRef {
  final String sha256;
  final String filename;
  final String mimeType;
  final int sizeBytes;

  const BlobAttachmentRef({
    required this.sha256,
    required this.filename,
    this.mimeType = 'image/webp',
    this.sizeBytes = 0,
  });

  factory BlobAttachmentRef.fromJson(Map<String, dynamic> j) => BlobAttachmentRef(
        sha256: j['sha256'] as String,
        filename: (j['filename'] as String?) ?? 'image.webp',
        mimeType: (j['mimeType'] as String?) ?? 'image/webp',
        sizeBytes: (j['sizeBytes'] as num?)?.toInt() ?? 0,
      );
}

class CustomFieldDefDto {
  final String id;
  final String projectId;
  final String name;
  final String fieldType;
  final String optionsJson;

  const CustomFieldDefDto({
    required this.id,
    required this.projectId,
    required this.name,
    required this.fieldType,
    this.optionsJson = '[]',
  });

  factory CustomFieldDefDto.fromJson(Map<String, dynamic> j) => CustomFieldDefDto(
        id: j['id'] as String,
        projectId: j['projectId'] as String,
        name: j['name'] as String,
        fieldType: (j['fieldType'] as String?) ?? 'select',
        optionsJson: (j['optionsJson'] as String?) ?? '[]',
      );
}

class PairingQrPayload {
  final int v;
  final String hubDeviceId;
  final String hubName;
  final List<String> urls;
  final int port;
  final String certFp;
  final String token;
  final int expiresAtMs;
  final List<String> allowedVaultIds;

  const PairingQrPayload({
    required this.v,
    required this.hubDeviceId,
    required this.hubName,
    required this.urls,
    required this.port,
    required this.certFp,
    required this.token,
    required this.expiresAtMs,
    required this.allowedVaultIds,
  });

  factory PairingQrPayload.fromJson(Map<String, dynamic> j) => PairingQrPayload(
        v: (j['v'] as num?)?.toInt() ?? 1,
        hubDeviceId: (j['hubDeviceId'] as String?) ?? '',
        hubName: (j['hubName'] as String?) ?? 'Ferro PC',
        urls: (j['urls'] as List<dynamic>?)?.map((e) => e.toString()).toList() ?? const [],
        port: (j['port'] as num?)?.toInt() ?? 27443,
        certFp: (j['certFp'] as String?) ?? '',
        token: (j['token'] as String?) ?? '',
        expiresAtMs: (j['expiresAtMs'] as num?)?.toInt() ?? 0,
        allowedVaultIds: (j['allowedVaultIds'] as List<dynamic>?)
                ?.map((e) => e.toString())
                .toList() ??
            const [],
      );
}

class SyncOpDto {
  final int syncSeq;
  final String opId;
  final String deviceId;
  final String hlcTs;
  final String entityType;
  final String entityId;
  final String fieldName;
  final String valueJson;
  final bool deleted;
  final int appliedAt;

  const SyncOpDto({
    required this.syncSeq,
    required this.opId,
    required this.deviceId,
    required this.hlcTs,
    required this.entityType,
    required this.entityId,
    required this.fieldName,
    required this.valueJson,
    this.deleted = false,
    this.appliedAt = 0,
  });

  factory SyncOpDto.fromJson(Map<String, dynamic> j) => SyncOpDto(
        syncSeq: (j['syncSeq'] as num?)?.toInt() ?? 0,
        opId: j['opId'] as String,
        deviceId: j['deviceId'] as String,
        hlcTs: j['hlcTs'] as String,
        entityType: j['entityType'] as String,
        entityId: j['entityId'] as String,
        fieldName: j['fieldName'] as String,
        valueJson: (j['valueJson'] as String?) ?? 'null',
        deleted: (j['deleted'] as bool?) ?? false,
        appliedAt: (j['appliedAt'] as num?)?.toInt() ?? 0,
      );

  Map<String, dynamic> toJson() => {
        'syncSeq': syncSeq,
        'opId': opId,
        'deviceId': deviceId,
        'hlcTs': hlcTs,
        'entityType': entityType,
        'entityId': entityId,
        'fieldName': fieldName,
        'valueJson': valueJson,
        'deleted': deleted,
        'appliedAt': appliedAt,
      };
}

class VaultInfo {
  final String id;
  final String name;
  final String subtitle;
  final String colorHex;
  final String? dbPath;

  const VaultInfo({
    required this.id,
    required this.name,
    this.subtitle = '',
    this.colorHex = '#8ea5dc',
    this.dbPath,
  });
}

class DocItem {
  final String id;
  final String relPath;
  final String title;
  final String content;
  final String? baseSha256;
  final DateTime updatedAt;

  const DocItem({
    required this.id,
    required this.relPath,
    required this.title,
    required this.content,
    this.baseSha256,
    required this.updatedAt,
  });

  DocItem copyWith({String? title, String? content, String? baseSha256, DateTime? updatedAt}) =>
      DocItem(
        id: id,
        relPath: relPath,
        title: title ?? this.title,
        content: content ?? this.content,
        baseSha256: baseSha256 ?? this.baseSha256,
        updatedAt: updatedAt ?? this.updatedAt,
      );
}

class PetAskRequest {
  final String id;
  final String agentName;
  final String question;
  final String? taskCode;
  final List<String> choices;
  final bool resolved;
  final String? selectedChoice;

  const PetAskRequest({
    required this.id,
    required this.agentName,
    required this.question,
    this.taskCode,
    required this.choices,
    this.resolved = false,
    this.selectedChoice,
  });

  PetAskRequest resolve(String choice) => PetAskRequest(
        id: id,
        agentName: agentName,
        question: question,
        taskCode: taskCode,
        choices: choices,
        resolved: true,
        selectedChoice: choice,
      );
}

class PetMessage {
  final String id;
  final String role; // 'user' | 'pet' | 'agent'
  final String text;
  final String source; // 'local' | 'ai' | 'mcp'
  final DateTime createdAt;
  final PetAskRequest? ask;

  const PetMessage({
    required this.id,
    required this.role,
    required this.text,
    this.source = 'local',
    required this.createdAt,
    this.ask,
  });

  PetMessage copyWith({PetAskRequest? ask}) => PetMessage(
        id: id,
        role: role,
        text: text,
        source: source,
        createdAt: createdAt,
        ask: ask ?? this.ask,
      );
}

class PomodoroSessionState {
  final int? startedAtUtcMs;
  final int durationSecs;
  final int pausedRemainingSecs;
  final bool isRunning;
  final String phase; // 'focus' | 'shortBreak' | 'longBreak'
  final String? taskId;
  final String? taskCode;
  final String? taskTitle;
  final int completedCountToday;

  const PomodoroSessionState({
    this.startedAtUtcMs,
    this.durationSecs = 25 * 60,
    this.pausedRemainingSecs = 25 * 60,
    this.isRunning = false,
    this.phase = 'focus',
    this.taskId,
    this.taskCode,
    this.taskTitle,
    this.completedCountToday = 0,
  });

  /// Always computes remaining time from absolute UTC timestamps so OS sleep never freezes it.
  int remainingSecondsAt(int nowUtcMs) {
    if (!isRunning || startedAtUtcMs == null) {
      return pausedRemainingSecs.clamp(0, durationSecs);
    }
    final endAtMs = startedAtUtcMs! + durationSecs * 1000;
    final diffMs = endAtMs - nowUtcMs;
    if (diffMs <= 0) return 0;
    return (diffMs / 1000).ceil();
  }

  double progressAt(int nowUtcMs) {
    if (durationSecs <= 0) return 0;
    final rem = remainingSecondsAt(nowUtcMs);
    return (1.0 - (rem / durationSecs)).clamp(0.0, 1.0);
  }

  PomodoroSessionState copyWith({
    Object? startedAtUtcMs = _sentinel,
    int? durationSecs,
    int? pausedRemainingSecs,
    bool? isRunning,
    String? phase,
    Object? taskId = _sentinel,
    Object? taskCode = _sentinel,
    Object? taskTitle = _sentinel,
    int? completedCountToday,
  }) =>
      PomodoroSessionState(
        startedAtUtcMs: identical(startedAtUtcMs, _sentinel)
            ? this.startedAtUtcMs
            : startedAtUtcMs as int?,
        durationSecs: durationSecs ?? this.durationSecs,
        pausedRemainingSecs: pausedRemainingSecs ?? this.pausedRemainingSecs,
        isRunning: isRunning ?? this.isRunning,
        phase: phase ?? this.phase,
        taskId: identical(taskId, _sentinel) ? this.taskId : taskId as String?,
        taskCode: identical(taskCode, _sentinel) ? this.taskCode : taskCode as String?,
        taskTitle: identical(taskTitle, _sentinel) ? this.taskTitle : taskTitle as String?,
        completedCountToday: completedCountToday ?? this.completedCountToday,
      );

  Map<String, dynamic> toJson() => {
        'startedAtUtcMs': startedAtUtcMs,
        'durationSecs': durationSecs,
        'pausedRemainingSecs': pausedRemainingSecs,
        'isRunning': isRunning,
        'phase': phase,
        'taskId': taskId,
        'taskCode': taskCode,
        'taskTitle': taskTitle,
        'completedCountToday': completedCountToday,
      };

  factory PomodoroSessionState.fromJson(Map<String, dynamic> j) => PomodoroSessionState(
        startedAtUtcMs: (j['startedAtUtcMs'] as num?)?.toInt(),
        durationSecs: (j['durationSecs'] as num?)?.toInt() ?? 25 * 60,
        pausedRemainingSecs: (j['pausedRemainingSecs'] as num?)?.toInt() ?? 25 * 60,
        isRunning: (j['isRunning'] as bool?) ?? false,
        phase: (j['phase'] as String?) ?? 'focus',
        taskId: j['taskId'] as String?,
        taskCode: j['taskCode'] as String?,
        taskTitle: j['taskTitle'] as String?,
        completedCountToday: (j['completedCountToday'] as num?)?.toInt() ?? 0,
      );
}

class DiscoveredHub {
  final String instanceName;
  final String host;
  final int port;
  final String deviceId;
  final String fpShort;
  final String protocolVersion;

  const DiscoveredHub({
    required this.instanceName,
    required this.host,
    required this.port,
    required this.deviceId,
    required this.fpShort,
    this.protocolVersion = '1',
  });

  String get url => 'https://$host:$port';
}
