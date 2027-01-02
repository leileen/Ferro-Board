import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open, save } from '@tauri-apps/plugin-dialog';

import type {
  ActiveAgentClaim,
  ActivityHeatmapReport,
  AgentActivityEntry,
  AiBreakdownResult,
  AiSummaryResult,
  AppSettings,
  Attachment,
  AttachmentImageData,
  AutomationExecutedEvent,
  AutomationLogEntry,
  AutomationRule,
  AutostartStatus,
  BackupEntry,
  ClearSampleDataResult,
  CliPathStatus,
  CommitDetails,
  CompanionBriefingRequest,
  CompanionBriefingResponse,
  CompanionCorner,
  CompanionNudgeEvent,
  CompanionPrefs,
  CompanionStatusDto,
  ConnectorAnswer,
  ConnectorInfo,
  ConnectorProjectInfo,
  ConnectorProposal,
  CriticalPathResult,
  Cycle,
  CycleBurndownReport,
  DbChangedPayload,
  DesignSystem,
  ExternalImportFormat,
  ExternalImportPreview,
  ExternalImportResult,
  FolderBundleExportResult,
  FolderBundleImportResult,
  FocusSyncPayload,
  GitCommit,
  GraphEdge,
  GraphNode,
  HealthStatus,
  ImportMode,
  ImportSummary,
  InboxNotification,
  InsightsBundle,
  IntegrityCheckReport,
  ItemLink,
  Lane,
  LinkKind,
  LoadedSettings,
  LocalAiConnectionResult,
  LocalAiSettings,
  McpClient,
  McpConfigPreview,
  McpEnvironment,
  McpInstallResult,
  Module,
  NodePosition,
  OrphanCleanupReport,
  OsPlatformInfo,
  PasteImageResult,
  Pin,
  PinKind,
  PlannedVsActualSummary,
  Priority,
  Project,
  ProjectGraphData,
  ProjectTemplate,
  RecurrenceFrequency,
  RecurrenceRule,
  RecurringSpawnResult,
  RestoreResult,
  SampleDataStatus,
  SearchResults,
  SavedView,
  StorageDiagnostics,
  TimerSyncPayload,
  ShortcutStatus,
  SpotlightHistoryHit,
  SpotlightSearchResponse,
  SpotlightTaskHit,
  StateChangedPayload,
  SwimlaneMoveDto,
  SyncRunSummary,
  SyncStatusDto,
  TaskBlockerInfo,
  TaskChange,
  TaskItem,
  TaskLabel,
  TaskLinkView,
  TaskStatus,
  TaskTemplate,
  TimeAnalyticsReport,
  TimeBlock,
  TimeEntry,
  UpdaterConfigStatus,
  VacuumReport,
  WallpaperImportResult,
  WidgetStatusDto,
} from './types';

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// ── System & Window ─────────────────────────────────────────────────────────

export async function healthCheck(): Promise<HealthStatus> {
  if (!isTauri()) {
    return {
      ok: true,
      dbPath: 'browser-preview (no Tauri runtime)',
      dataVersion: 0,
      projectCount: 0,
      platform: 'web',
    };
  }
  return invoke<HealthStatus>('health_check');
}

export async function importSampleData(): Promise<ImportSummary> {
  return invoke<ImportSummary>('import_sample_data');
}

export async function getSampleDataStatus(): Promise<SampleDataStatus> {
  if (!isTauri()) {
    return { hasSampleData: false, sampleProjectCount: 0, sampleTaskCount: 0 };
  }
  return invoke<SampleDataStatus>('get_sample_data_status');
}

export async function clearSampleData(): Promise<ClearSampleDataResult> {
  return invoke<ClearSampleDataResult>('clear_sample_data');
}

export async function prepareForUpdate(): Promise<string | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<string>('prepare_for_update');
  } catch {
    return null;
  }
}

export async function getOsPlatformInfo(): Promise<OsPlatformInfo> {
  if (!isTauri()) {
    return { os: 'win11', build: 0, scaleFactor: 1 };
  }
  try {
    return await invoke<OsPlatformInfo>('get_os_platform_info');
  } catch {
    return { os: 'win11', build: 0, scaleFactor: 1 };
  }
}

export async function setWindowEffect(
  designSystem: DesignSystem,
  isDark: boolean,
): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke<void>('set_window_effect', { designSystem, isDark });
  } catch {
    // Non-fatal on unsupported OS/compositors
  }
}

export async function loadAppSettings(): Promise<LoadedSettings | null> {
  if (!isTauri()) return null;
  return invoke<LoadedSettings>('load_app_settings');
}

export async function saveAppSettings(settings: AppSettings): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('save_app_settings', { settings });
}

export async function importCustomWallpaper(
  sourcePath: string,
  previousFile?: string | null,
): Promise<WallpaperImportResult> {
  return invoke<WallpaperImportResult>('import_custom_wallpaper', {
    sourcePath,
    previousFile: previousFile ?? null,
  });
}

export async function readCustomWallpaper(filename: string): Promise<string> {
  return invoke<string>('read_custom_wallpaper', { filename });
}

export async function deleteCustomWallpaper(filename: string): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('delete_custom_wallpaper', { filename });
}

export async function getAutostartStatus(): Promise<AutostartStatus> {
  if (!isTauri()) {
    return { supported: false, enabled: false, exePath: '' };
  }
  return invoke<AutostartStatus>('get_autostart_status');
}

export async function setAutostartEnabled(
  enabled: boolean,
): Promise<AutostartStatus> {
  if (!isTauri()) {
    return { supported: false, enabled: false, exePath: '' };
  }
  return invoke<AutostartStatus>('set_autostart_enabled', { enabled });
}

export async function onDbChanged(
  callback: (payload: DbChangedPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<DbChangedPayload>('db:changed', (event) => {
    callback(event.payload);
  });
}

export async function getQuickCaptureStatus(): Promise<ShortcutStatus> {
  if (!isTauri()) {
    return {
      enabled: false,
      shortcut: 'Ctrl+Shift+Space',
      registered: false,
      error: null,
    };
  }
  return invoke<ShortcutStatus>('get_quick_capture_status');
}

export async function getWidgetShortcutStatus(): Promise<ShortcutStatus> {
  if (!isTauri()) {
    return {
      enabled: true,
      shortcut: 'Alt+Shift+W',
      registered: false,
      error: null,
    };
  }
  return invoke<ShortcutStatus>('get_widget_shortcut_status');
}

export async function suspendGlobalShortcuts(): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke<void>('suspend_global_shortcuts');
  } catch {
    // non-fatal
  }
}

export async function resumeGlobalShortcuts(): Promise<ShortcutStatus | null> {
  if (!isTauri()) return null;
  try {
    return await invoke<ShortcutStatus>('resume_global_shortcuts');
  } catch {
    return null;
  }
}

export async function openQuickCapture(): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('open_quick_capture');
}

export async function showMainWindow(): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('show_main_window');
}

export async function hideQuickCapture(): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('hide_quick_capture');
}

export async function sendTestNotification(): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('send_test_notification');
}

export async function sendDesktopNotification(
  title: string,
  body: string,
): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke<void>('send_desktop_notification', { title, body });
  } catch {
    // Non-fatal outside desktop notification environments
  }
}

export async function getUpdaterStatus(): Promise<UpdaterConfigStatus> {
  if (!isTauri()) {
    return {
      currentVersion: '1.1.0',
      configured: false,
      endpoint:
        'https://github.com/leileen/Ferro-Board/releases/latest/download/latest.json',
    };
  }
  return invoke<UpdaterConfigStatus>('get_updater_status');
}

export async function quickCaptureCreateTask(
  laneId: string,
  title: string,
  priority?: Priority,
  dueDate?: string | null,
  labelIds?: string[] | null,
): Promise<TaskItem> {
  return invoke<TaskItem>('quick_capture_create_task', {
    laneId,
    title,
    priority: priority ?? null,
    dueDate: dueDate ?? null,
    labelIds: labelIds ?? null,
  });
}

export async function onQuickCaptureOpened(
  callback: () => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen('quick-capture:opened', () => {
    callback();
  });
}

export async function onSettingsChanged(
  callback: (settings: AppSettings) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<AppSettings>('settings:changed', (event) => {
    callback(event.payload);
  });
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauri()) return;
  await getCurrentWindow().minimize();
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (!isTauri()) return;
  await getCurrentWindow().toggleMaximize();
}

export async function closeWindow(): Promise<void> {
  if (!isTauri()) return;
  await getCurrentWindow().close();
}

export async function isWindowMaximized(): Promise<boolean> {
  if (!isTauri()) return false;
  return getCurrentWindow().isMaximized();
}

// ── Native File Dialogs ─────────────────────────────────────────────────────

export async function pickFile(
  filters?: { name: string; extensions: string[] }[],
): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await open({ multiple: false, directory: false, filters });
  return typeof selected === 'string' ? selected : null;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await open({ multiple: false, directory: true });
  return typeof selected === 'string' ? selected : null;
}

export async function saveJsonFile(defaultPath: string): Promise<string | null> {
  if (!isTauri()) return null;
  const selected = await save({
    defaultPath,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  return selected ?? null;
}

// ── Projects, Lanes, Labels, Modules, Pins ──────────────────────────────────

export async function listProjects(includeArchived = false): Promise<Project[]> {
  if (!isTauri()) return [];
  return invoke<Project[]>('list_projects', { includeArchived });
}

export async function createProject(name: string): Promise<Project> {
  return invoke<Project>('create_project', { name });
}

export async function updateProject(project: Project): Promise<Project> {
  return invoke<Project>('update_project', { project });
}

export async function setProjectArchived(
  id: string,
  archived: boolean,
): Promise<Project> {
  return invoke<Project>('set_project_archived', { id, archived });
}

export async function deleteProject(id: string): Promise<void> {
  return invoke<void>('delete_project', { id });
}

export async function moveProject(id: string, index: number): Promise<Project[]> {
  return invoke<Project[]>('move_project', { id, index });
}

export async function listLanes(projectId: string): Promise<Lane[]> {
  if (!isTauri()) return [];
  return invoke<Lane[]>('list_lanes', { projectId });
}

export async function createLane(
  projectId: string,
  name: string,
  status: TaskStatus,
): Promise<Lane> {
  return invoke<Lane>('create_lane', { projectId, name, status });
}

export async function renameLane(id: string, name: string): Promise<Lane> {
  return invoke<Lane>('rename_lane', { id, name });
}

export async function setLaneStatus(
  id: string,
  status: TaskStatus,
): Promise<Lane> {
  return invoke<Lane>('set_lane_status', { id, status });
}

export async function moveLane(id: string, index: number): Promise<Lane[]> {
  return invoke<Lane[]>('move_lane', { id, index });
}

export async function deleteLane(
  id: string,
  moveTasksTo: string,
): Promise<void> {
  return invoke<void>('delete_lane', { id, moveTasksTo });
}

export async function listLabels(projectId: string): Promise<TaskLabel[]> {
  if (!isTauri()) return [];
  return invoke<TaskLabel[]>('list_labels', { projectId });
}

export async function createLabel(
  projectId: string,
  name: string,
  color: string,
): Promise<TaskLabel> {
  return invoke<TaskLabel>('create_label', { projectId, name, color });
}

export async function updateLabel(label: TaskLabel): Promise<TaskLabel> {
  return invoke<TaskLabel>('update_label', { label });
}

export async function deleteLabel(id: string): Promise<void> {
  return invoke<void>('delete_label', { id });
}

export async function listModules(projectId: string): Promise<Module[]> {
  if (!isTauri()) return [];
  return invoke<Module[]>('list_modules', { projectId });
}

export async function createModule(
  projectId: string,
  name: string,
  description = '',
): Promise<Module> {
  return invoke<Module>('create_module', { projectId, name, description });
}

export async function updateModule(module: Module): Promise<Module> {
  return invoke<Module>('update_module', { module });
}

export async function setModuleArchived(
  id: string,
  archived: boolean,
): Promise<Module> {
  return invoke<Module>('set_module_archived', { id, archived });
}

export async function deleteModule(id: string): Promise<void> {
  return invoke<void>('delete_module', { id });
}

export async function listPins(projectId: string): Promise<Pin[]> {
  if (!isTauri()) return [];
  return invoke<Pin[]>('list_pins', { projectId });
}

export async function pinItem(kind: PinKind, itemId: string): Promise<Pin> {
  return invoke<Pin>('pin_item', { kind, itemId });
}

export async function unpinItem(kind: PinKind, itemId: string): Promise<void> {
  return invoke<void>('unpin_item', { kind, itemId });
}

// ── Tasks, Subtasks, History, Links, Attachments ────────────────────────────

export async function listTasks(projectId: string): Promise<TaskItem[]> {
  if (!isTauri()) return [];
  return invoke<TaskItem[]>('list_tasks', { projectId });
}

export async function listAllTasks(): Promise<TaskItem[]> {
  if (!isTauri()) return [];
  return invoke<TaskItem[]>('list_all_tasks');
}

export async function getTask(id: string): Promise<TaskItem | null> {
  if (!isTauri()) return null;
  return invoke<TaskItem | null>('get_task', { id });
}

export async function archivedTasks(projectId: string): Promise<TaskItem[]> {
  if (!isTauri()) return [];
  return invoke<TaskItem[]>('archived_tasks', { projectId });
}

export async function createTask(
  laneId: string,
  title: string,
  atTop = false,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('create_task', { laneId, title, atTop, isUndoRedo });
}

export async function createTaskWithParent(
  laneId: string,
  title: string,
  parentId: string | null,
  atTop = false,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('create_task_with_parent', {
    laneId,
    title,
    atTop,
    parentId,
    isUndoRedo,
  });
}

export async function updateTask(
  task: TaskItem,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('update_task', { task, isUndoRedo });
}

export async function moveTask(
  id: string,
  laneId: string,
  index: number,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('move_task', { id, laneId, index, isUndoRedo });
}

export async function moveTaskToSwimlane(
  id: string,
  laneId: string,
  index: number,
  swimlane: SwimlaneMoveDto | null,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('move_task_to_swimlane', {
    id,
    laneId,
    index,
    swimlane,
    isUndoRedo,
  });
}

export async function setTaskStatus(
  id: string,
  status: TaskStatus,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('set_task_status', { id, status, isUndoRedo });
}

export async function setTaskLabels(
  taskId: string,
  labelIds: string[],
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('set_task_labels', { taskId, labelIds, isUndoRedo });
}

export async function archiveTask(
  id: string,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('archive_task', { id, isUndoRedo });
}

export async function restoreTask(
  id: string,
  isUndoRedo = false,
): Promise<TaskItem> {
  return invoke<TaskItem>('restore_task', { id, isUndoRedo });
}

export async function deleteTask(
  id: string,
  isUndoRedo = false,
): Promise<void> {
  return invoke<void>('delete_task', { id, isUndoRedo });
}

export async function scheduleTaskDelete(id: string): Promise<TaskItem> {
  return invoke<TaskItem>('schedule_task_delete', { id });
}

export async function cancelScheduledTaskDelete(id: string): Promise<TaskItem> {
  return invoke<TaskItem>('cancel_scheduled_task_delete', { id });
}

export async function flushScheduledTaskDelete(id: string): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('flush_scheduled_task_delete', { id });
}

export async function releaseTask(id: string): Promise<TaskItem> {
  return invoke<TaskItem>('release_task', { id });
}

export async function listSubtasks(taskId: string): Promise<TaskItem[]> {
  if (!isTauri()) return [];
  return invoke<TaskItem[]>('subtasks', { taskId });
}

export async function listTaskHistory(taskId: string): Promise<TaskChange[]> {
  if (!isTauri()) return [];
  return invoke<TaskChange[]>('task_history', { taskId });
}

export async function restoreChange(change: string): Promise<void> {
  return invoke<void>('restore_change', { change });
}

export async function listItemLinks(taskId?: string): Promise<ItemLink[]> {
  if (!isTauri()) return [];
  return invoke<ItemLink[]>('list_item_links', { taskId: taskId ?? null });
}

export async function createItemLink(
  sourceItem: string,
  kind: LinkKind,
  targetItem: string | null,
  targetRef: string | null,
): Promise<ItemLink> {
  return invoke<ItemLink>('create_item_link', {
    sourceItem,
    kind,
    targetItem,
    targetRef,
  });
}

export async function deleteItemLink(id: string): Promise<void> {
  return invoke<void>('delete_item_link', { id });
}

export async function blockedTaskIds(projectId?: string): Promise<string[]> {
  if (!isTauri()) return [];
  return invoke<string[]>('blocked_task_ids', {
    projectId: projectId ?? null,
  });
}

export async function listAttachments(taskId: string): Promise<Attachment[]> {
  if (!isTauri()) return [];
  return invoke<Attachment[]>('list_attachments', { taskId });
}

export async function addAttachment(
  taskId: string,
  sourcePath: string,
  filename?: string,
): Promise<Attachment> {
  return invoke<Attachment>('add_attachment', {
    taskId,
    sourcePath,
    filename: filename ?? null,
  });
}

export async function removeAttachment(id: string): Promise<void> {
  return invoke<void>('remove_attachment', { id });
}

export async function attachmentPath(id: string): Promise<string> {
  return invoke<string>('attachment_path', { id });
}

export async function openAttachment(id: string): Promise<void> {
  return invoke<void>('open_attachment', { id });
}

export async function revealPath(path: string): Promise<void> {
  return invoke<void>('reveal_path', { path });
}

export async function searchItems(
  query: string,
  limit = 20,
): Promise<SearchResults> {
  if (!isTauri()) {
    return { tasks: [], projects: [], cycles: [] };
  }
  return invoke<SearchResults>('search_items', { query, limit });
}

// ── v0.1.7 Stage 1: Saved Views & Spotlight Weighted Search ────────────────

export async function listSavedViews(): Promise<SavedView[]> {
  if (!isTauri()) return [];
  return invoke<SavedView[]>('list_saved_views');
}

export async function upsertSavedView(view: SavedView): Promise<SavedView> {
  return invoke<SavedView>('upsert_saved_view', { view });
}

export async function deleteSavedView(id: string): Promise<void> {
  return invoke<void>('delete_saved_view', { id });
}

export async function spotlightSearch(
  query: string,
  limit = 20,
): Promise<SpotlightSearchResponse> {
  if (!isTauri()) {
    return { tasks: [], projects: [], history: [] };
  }
  return invoke<SpotlightSearchResponse>('spotlight_search', { query, limit });
}

export type { SpotlightTaskHit, SpotlightHistoryHit };

// ── Cycles ──────────────────────────────────────────────────────────────────

export async function listCycles(projectId: string): Promise<Cycle[]> {
  if (!isTauri()) return [];
  return invoke<Cycle[]>('list_cycles', { projectId });
}

export async function createCycle(
  projectId: string,
  name: string,
  startDate: string,
  endDate: string,
): Promise<Cycle> {
  return invoke<Cycle>('create_cycle', {
    projectId,
    name,
    startDate,
    endDate,
  });
}

export async function updateCycle(cycle: Cycle): Promise<Cycle> {
  return invoke<Cycle>('update_cycle', { cycle });
}

export async function deleteCycle(id: string): Promise<void> {
  return invoke<void>('delete_cycle', { id });
}

// ── Time Tracking ───────────────────────────────────────────────────────────

export async function startTimer(
  taskId: string,
  note = '',
): Promise<TimeEntry> {
  return invoke<TimeEntry>('start_timer', { taskId, note });
}

export async function stopTimer(taskId: string): Promise<TimeEntry | null> {
  return invoke<TimeEntry | null>('stop_timer', { taskId });
}

export async function logTime(
  taskId: string,
  seconds: number,
  note = '',
): Promise<TimeEntry> {
  return invoke<TimeEntry>('log_time', { taskId, seconds, note });
}

export async function listTimeEntries(taskId: string): Promise<TimeEntry[]> {
  if (!isTauri()) return [];
  return invoke<TimeEntry[]>('list_time_entries', { taskId });
}

export async function listProjectTimeEntries(
  projectId: string,
): Promise<TimeEntry[]> {
  if (!isTauri()) return [];
  return invoke<TimeEntry[]>('list_project_time_entries', { projectId });
}

export async function deleteTimeEntry(id: string): Promise<void> {
  return invoke<void>('delete_time_entry', { id });
}

// ── Git ─────────────────────────────────────────────────────────────────────

export async function projectRepository(
  projectId: string,
): Promise<string | null> {
  if (!isTauri()) return null;
  return invoke<string | null>('project_repository', { projectId });
}

export async function setProjectRepository(
  projectId: string,
  path: string | null,
): Promise<void> {
  return invoke<void>('set_project_repository', { projectId, path });
}

export async function resolveCommit(
  projectId: string,
  id: string,
): Promise<GitCommit> {
  return invoke<GitCommit>('resolve_commit', { projectId, id });
}

export async function commitDetails(
  projectId: string,
  id: string,
): Promise<CommitDetails> {
  return invoke<CommitDetails>('commit_details', { projectId, id });
}

// ── Connectors ──────────────────────────────────────────────────────────────

export async function listConnectors(): Promise<ConnectorInfo[]> {
  if (!isTauri()) return [];
  return invoke<ConnectorInfo[]>('list_connectors');
}

export async function inspectConnector(
  folder: string,
): Promise<ConnectorProposal> {
  return invoke<ConnectorProposal>('inspect_connector', { folder });
}

export async function addConnector(folder: string): Promise<ConnectorInfo> {
  return invoke<ConnectorInfo>('add_connector', { folder });
}

export async function removeConnector(id: string): Promise<string> {
  return invoke<string>('remove_connector', { id });
}

export async function resetConnector(id: string): Promise<string> {
  return invoke<string>('reset_connector', { id });
}

export async function setConnectorEnabled(
  id: string,
  enabled: boolean,
  projectId?: string,
): Promise<void> {
  return invoke<void>('set_connector_enabled', {
    id,
    enabled,
    projectId: projectId ?? null,
  });
}

export async function setConnectorValue(
  id: string,
  key: string,
  valueJson: string | null,
  projectId?: string,
): Promise<void> {
  return invoke<void>('set_connector_value', {
    id,
    key,
    valueJson,
    projectId: projectId ?? null,
  });
}

export async function setConnectorEvery(
  id: string,
  every: string | null,
): Promise<void> {
  return invoke<void>('set_connector_every', { id, every });
}

export async function connectorProjectInfo(
  id: string,
  projectId: string,
): Promise<ConnectorProjectInfo> {
  return invoke<ConnectorProjectInfo>('connector_project_info', {
    id,
    projectId,
  });
}

export async function runConnectorNow(id: string): Promise<void> {
  return invoke<void>('run_connector_now', { id });
}

export async function stopConnectorRun(id: string): Promise<void> {
  return invoke<void>('stop_connector_run', { id });
}

export async function checkConnector(id: string): Promise<ConnectorAnswer> {
  return invoke<ConnectorAnswer>('check_connector', { id });
}

export async function runConnectorAction(
  id: string,
  action: string,
  input?: string,
): Promise<ConnectorAnswer> {
  return invoke<ConnectorAnswer>('run_connector_action', {
    id,
    action,
    input: input ?? null,
  });
}

export async function connectorLog(id: string): Promise<string> {
  return invoke<string>('connector_log', { id });
}

// ── Backups, Transfer & CLI PATH ────────────────────────────────────────────

export async function listBackups(): Promise<BackupEntry[]> {
  if (!isTauri()) return [];
  return invoke<BackupEntry[]>('list_backups');
}

export async function runBackupNow(
  includeAttachments = true,
): Promise<BackupEntry> {
  return invoke<BackupEntry>('run_backup_now', { includeAttachments });
}

export async function restoreBackup(filename: string): Promise<RestoreResult> {
  return invoke<RestoreResult>('restore_backup', { filename });
}

export async function getStorageDiagnostics(): Promise<StorageDiagnostics | null> {
  if (!isTauri()) return null;
  return invoke<StorageDiagnostics>('get_storage_diagnostics');
}

export async function runIntegrityCheck(): Promise<IntegrityCheckReport> {
  return invoke<IntegrityCheckReport>('run_integrity_check');
}

export async function runDbVacuum(): Promise<VacuumReport> {
  return invoke<VacuumReport>('run_db_vacuum');
}

export async function scanOrphanAttachments(): Promise<OrphanCleanupReport> {
  return invoke<OrphanCleanupReport>('scan_orphan_attachments');
}

export async function cleanupOrphanAttachments(): Promise<OrphanCleanupReport> {
  return invoke<OrphanCleanupReport>('cleanup_orphan_attachments');
}

export async function exportProjectReport(
  projectId: string,
  format: 'markdown' | 'html',
  destination: string,
): Promise<string> {
  return invoke<string>('export_project_report', {
    projectId,
    format,
    destination,
  });
}

export async function saveReportFile(
  defaultName: string,
  ext: 'md' | 'html',
): Promise<string | null> {
  if (!isTauri()) return null;
  const result = await save({
    defaultPath: defaultName,
    filters: [
      {
        name: ext === 'html' ? 'HTML Report (Print to PDF)' : 'Markdown Report',
        extensions: [ext],
      },
    ],
  });
  return typeof result === 'string' ? result : null;
}

export async function openBackupsFolder(): Promise<void> {
  return invoke<void>('open_backups_folder');
}

export async function exportJsonToFile(destination: string): Promise<void> {
  return invoke<void>('export_json_to_file', { destination });
}

export async function exportProjectJsonToFile(
  projectId: string,
  destination: string,
): Promise<void> {
  return invoke<void>('export_project_json_to_file', {
    projectId,
    destination,
  });
}

export async function importJsonFromFile(
  source: string,
  mode: ImportMode,
): Promise<ImportSummary> {
  return invoke<ImportSummary>('import_json_from_file', { source, mode });
}

export async function importExternalFromFile(
  projectId: string,
  source: string,
): Promise<number> {
  return invoke<number>('import_external_from_file', { projectId, source });
}

export async function previewExternalImport(params: {
  sourcePath?: string | null;
  rawContent?: string | null;
  format?: ExternalImportFormat;
}): Promise<ExternalImportPreview> {
  return invoke<ExternalImportPreview>('preview_external_import', {
    sourcePath: params.sourcePath ?? null,
    rawContent: params.rawContent ?? null,
    format: params.format ?? 'auto',
  });
}

export async function executeExternalImport(params: {
  targetProjectId?: string | null;
  newProjectName?: string | null;
  sourcePath?: string | null;
  rawContent?: string | null;
  format?: ExternalImportFormat;
}): Promise<ExternalImportResult> {
  return invoke<ExternalImportResult>('execute_external_import', {
    targetProjectId: params.targetProjectId ?? null,
    newProjectName: params.newProjectName ?? null,
    sourcePath: params.sourcePath ?? null,
    rawContent: params.rawContent ?? null,
    format: params.format ?? 'auto',
  });
}

export async function getCliPathStatus(): Promise<CliPathStatus> {
  if (!isTauri()) {
    return {
      supported: false,
      installed: false,
      binDir: '',
      exePath: 'ferroboard',
      mcpCommand: 'claude mcp add ferroboard -- "ferroboard" mcp',
    };
  }
  return invoke<CliPathStatus>('get_cli_path_status');
}

export async function setCliPathInstalled(
  enabled: boolean,
): Promise<CliPathStatus> {
  return invoke<CliPathStatus>('set_cli_path_installed', { enabled });
}

// ── Stage 1: MCP Hub, Agent Activity & Local AI ─────────────────────────────

export async function getMcpEnvironment(
  customPaths?: Record<string, string>,
): Promise<McpEnvironment> {
  if (!isTauri()) {
    return {
      exePath: 'ferroboard.exe',
      exeExists: false,
      dbPath: 'OpenBoard.sqlite',
      clients: [
        {
          client: 'codex',
          displayName: 'OpenAI Codex CLI',
          configPath: customPaths?.codex || '~/.codex/config.toml',
          exists: false,
          configured: false,
          format: 'toml',
          supportsCustomPath: false,
        },
        {
          client: 'antigravity',
          displayName: 'Antigravity',
          configPath: customPaths?.antigravity || '~/.gemini/antigravity/mcp_config.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: true,
        },
        {
          client: 'claude',
          displayName: 'Claude Desktop',
          configPath: '%APPDATA%\\Claude\\claude_desktop_config.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: false,
        },
        {
          client: 'claude-code',
          displayName: 'Claude Code CLI',
          configPath: '~/.claude.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: false,
          cliCommand: 'claude mcp add ferro-board -- "ferroboard.exe" mcp',
        },
        {
          client: 'cursor',
          displayName: 'Cursor',
          configPath: '~/.cursor/mcp.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: false,
        },
        {
          client: 'windsurf',
          displayName: 'Windsurf',
          configPath: '~/.codeium/windsurf/mcp_config.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: false,
        },
        {
          client: 'vscode',
          displayName: 'VS Code',
          configPath: '%APPDATA%\\Code\\User\\mcp.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: false,
        },
        {
          client: 'cline',
          displayName: 'Cline / Roo Code',
          configPath:
            customPaths?.cline ||
            '%APPDATA%\\Code\\User\\globalStorage\\saoudrizwan.claude-dev\\settings\\cline_mcp_settings.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: true,
        },
        {
          client: 'zed',
          displayName: 'Zed',
          configPath: '%APPDATA%\\Zed\\settings.json',
          exists: false,
          configured: false,
          format: 'json',
          supportsCustomPath: false,
        },
      ],
    };
  }
  return invoke<McpEnvironment>('get_mcp_environment', {
    customPaths: customPaths ?? null,
  });
}

export async function generateMcpConfig(
  client: McpClient,
  customPath?: string | null,
): Promise<McpConfigPreview> {
  return invoke<McpConfigPreview>('generate_mcp_config', {
    client,
    customPath: customPath ?? null,
  });
}

export async function installMcpConfig(
  client: McpClient,
  customPath?: string | null,
): Promise<McpInstallResult> {
  return invoke<McpInstallResult>('install_mcp_config', {
    client,
    customPath: customPath ?? null,
  });
}

export async function openMcpConfigFolder(path: string): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('open_mcp_config_folder', { path });
}

export async function listActiveAgentClaims(): Promise<ActiveAgentClaim[]> {
  if (!isTauri()) return [];
  return invoke<ActiveAgentClaim[]>('list_active_agent_claims');
}

export async function listAgentActivity(
  limit = 50,
  onlyAgents = true,
): Promise<AgentActivityEntry[]> {
  if (!isTauri()) return [];
  return invoke<AgentActivityEntry[]>('list_agent_activity', {
    limit,
    onlyAgents,
  });
}

export async function releaseAgentClaim(taskId: string): Promise<TaskItem> {
  return invoke<TaskItem>('release_agent_claim', { taskId });
}

export async function testLocalAiConnection(
  config: LocalAiSettings,
): Promise<LocalAiConnectionResult> {
  return invoke<LocalAiConnectionResult>('test_local_ai_connection', { config });
}

export async function aiBreakdownTask(
  taskId: string,
  config?: LocalAiSettings,
): Promise<AiBreakdownResult> {
  return invoke<AiBreakdownResult>('ai_breakdown_task', {
    taskId,
    config: config ?? null,
  });
}

export async function aiWeeklySummary(params: {
  projectId?: string | null;
  cycleId?: string | null;
  config?: LocalAiSettings;
}): Promise<AiSummaryResult> {
  return invoke<AiSummaryResult>('ai_weekly_summary', {
    projectId: params.projectId ?? null,
    cycleId: params.cycleId ?? null,
    config: params.config ?? null,
  });
}

// ── Stage 2: Task Dependencies & Folder Bundle ──────────────────────────────

export async function listTaskLinks(taskId: string): Promise<TaskLinkView[]> {
  if (!isTauri()) return [];
  return invoke<TaskLinkView[]>('list_task_links', { taskId });
}

export async function addTaskLink(
  fromId: string,
  toId: string,
  linkType: 'blocks' | 'blocked_by' | 'relates',
): Promise<ItemLink> {
  return invoke<ItemLink>('add_task_link', { fromId, toId, linkType });
}

export async function removeTaskLink(linkId: string): Promise<void> {
  return invoke<void>('remove_task_link', { linkId });
}

export async function listTaskBlockers(
  taskId: string,
): Promise<TaskBlockerInfo[]> {
  if (!isTauri()) return [];
  return invoke<TaskBlockerInfo[]>('list_task_blockers', { taskId });
}

export async function exportFolderBundle(
  targetDir: string,
): Promise<FolderBundleExportResult> {
  return invoke<FolderBundleExportResult>('export_folder_bundle', {
    targetDir,
  });
}

export async function importFolderBundle(
  sourceDir: string,
  mode: ImportMode = 'merge',
): Promise<FolderBundleImportResult> {
  return invoke<FolderBundleImportResult>('import_folder_bundle', {
    sourceDir,
    mode,
  });
}

// ── Stage 3: Task Templates & Recurring Tasks ───────────────────────────────

export async function listTaskTemplates(): Promise<TaskTemplate[]> {
  if (!isTauri()) return [];
  return invoke<TaskTemplate[]>('list_task_templates');
}

export async function saveTaskTemplate(
  template: TaskTemplate,
): Promise<TaskTemplate[]> {
  return invoke<TaskTemplate[]>('save_task_template', { template });
}

export async function deleteTaskTemplate(id: string): Promise<TaskTemplate[]> {
  return invoke<TaskTemplate[]>('delete_task_template', { id });
}

export async function createTaskFromTemplate(params: {
  laneId: string;
  title: string;
  templateId: string;
  dueDate?: string | null;
  priorityOverride?: Priority | null;
}): Promise<TaskItem> {
  return invoke<TaskItem>('create_task_from_template', {
    laneId: params.laneId,
    title: params.title,
    templateId: params.templateId,
    dueDate: params.dueDate ?? null,
    priorityOverride: params.priorityOverride ?? null,
  });
}

export async function listRecurrenceRules(): Promise<RecurrenceRule[]> {
  if (!isTauri()) return [];
  return invoke<RecurrenceRule[]>('list_recurrence_rules');
}

export async function getTaskRecurrence(
  taskId: string,
): Promise<RecurrenceRule | null> {
  if (!isTauri()) return null;
  return invoke<RecurrenceRule | null>('get_task_recurrence', { taskId });
}

export async function setTaskRecurrence(
  taskId: string,
  frequency: RecurrenceFrequency | null,
  interval = 1,
): Promise<RecurrenceRule | null> {
  return invoke<RecurrenceRule | null>('set_task_recurrence', {
    taskId,
    frequency,
    interval,
  });
}

export async function undoRecurringSpawn(
  spawnedTaskId: string,
): Promise<void> {
  return invoke<void>('undo_recurring_spawn', { spawnedTaskId });
}

export async function onRecurrenceSpawned(
  callback: (payload: RecurringSpawnResult) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<RecurringSpawnResult>('recurrence:spawned', (event) => {
    callback(event.payload);
  });
}

// ── Stage 4: Insights & Analytics Dashboard ─────────────────────────────────

/** Returns local UTC offset in minutes (positive east of UTC, e.g. +420 for UTC+7). */
export function getLocalUtcOffsetMinutes(date = new Date()): number {
  return -date.getTimezoneOffset();
}

export async function getCycleBurndown(
  cycleId: string,
  utcOffsetMinutes = getLocalUtcOffsetMinutes(),
): Promise<CycleBurndownReport> {
  return invoke<CycleBurndownReport>('get_cycle_burndown', {
    cycleId,
    utcOffsetMinutes,
  });
}

export async function getTimeAnalytics(params?: {
  projectId?: string | null;
  rangeDays?: 7 | 30 | 90;
  utcOffsetMinutes?: number;
}): Promise<TimeAnalyticsReport> {
  if (!isTauri()) {
    return {
      rangeDays: params?.rangeDays ?? 30,
      totalSeconds: 0,
      pomodoroSessions: 0,
      completedThisWeek: 0,
      byProject: [],
      byLabel: [],
    };
  }
  return invoke<TimeAnalyticsReport>('get_time_analytics', {
    projectId: params?.projectId ?? null,
    rangeDays: params?.rangeDays ?? 30,
    utcOffsetMinutes: params?.utcOffsetMinutes ?? getLocalUtcOffsetMinutes(),
  });
}

export async function getActivityHeatmap(params?: {
  days?: number;
  projectId?: string | null;
  utcOffsetMinutes?: number;
}): Promise<ActivityHeatmapReport> {
  if (!isTauri()) {
    return {
      days: [],
      currentStreak: 0,
      longestStreak: 0,
      totalCompleted: 0,
      totalMinutes: 0,
    };
  }
  return invoke<ActivityHeatmapReport>('get_activity_heatmap', {
    days: params?.days ?? 180,
    projectId: params?.projectId ?? null,
    utcOffsetMinutes: params?.utcOffsetMinutes ?? getLocalUtcOffsetMinutes(),
  });
}

export async function getInsightsBundle(params?: {
  projectId?: string | null;
  rangeDays?: 7 | 30 | 90;
  heatmapDays?: 180 | 365;
  cycleId?: string | null;
  utcOffsetMinutes?: number;
}): Promise<InsightsBundle> {
  if (!isTauri()) {
    return {
      timeReport: {
        rangeDays: params?.rangeDays ?? 30,
        totalSeconds: 0,
        pomodoroSessions: 0,
        completedThisWeek: 0,
        byProject: [],
        byLabel: [],
      },
      heatmap: {
        days: [],
        currentStreak: 0,
        longestStreak: 0,
        totalCompleted: 0,
        totalMinutes: 0,
      },
      burndown: null,
    };
  }
  return invoke<InsightsBundle>('get_insights_bundle', {
    projectId: params?.projectId ?? null,
    rangeDays: params?.rangeDays ?? 30,
    heatmapDays: params?.heatmapDays ?? 180,
    cycleId: params?.cycleId ?? null,
    utcOffsetMinutes: params?.utcOffsetMinutes ?? getLocalUtcOffsetMinutes(),
  });
}

// ── v0.1.5 Stage 1: Spatial Dependency Graph ────────────────────────────────

export async function getProjectGraph(
  projectId: string,
): Promise<ProjectGraphData> {
  if (!isTauri()) {
    return { nodes: [] as GraphNode[], edges: [] as GraphEdge[] };
  }
  return invoke<ProjectGraphData>('get_project_graph', { projectId });
}

export async function saveGraphLayout(
  projectId: string,
  positions: Record<string, NodePosition>,
): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>('save_graph_layout', { projectId, positions });
}

export async function computeCriticalPath(
  projectId: string,
): Promise<CriticalPathResult> {
  if (!isTauri()) {
    return { nodeIds: [], edgeIds: [], length: 0 };
  }
  return invoke<CriticalPathResult>('compute_critical_path', { projectId });
}

// ── v0.1.5 Stage 2: Local Workflow Automations ──────────────────────────────

export async function listAutomationRules(): Promise<AutomationRule[]> {
  if (!isTauri()) return [];
  return invoke<AutomationRule[]>('list_automation_rules');
}

export async function upsertAutomationRule(
  rule: AutomationRule,
): Promise<AutomationRule> {
  return invoke<AutomationRule>('upsert_automation_rule', { rule });
}

export async function deleteAutomationRule(ruleId: string): Promise<void> {
  return invoke<void>('delete_automation_rule', { ruleId });
}

export async function toggleAutomationRule(
  ruleId: string,
  enabled: boolean,
): Promise<AutomationRule> {
  return invoke<AutomationRule>('toggle_automation_rule', { ruleId, enabled });
}

export async function listAutomationLogs(): Promise<AutomationLogEntry[]> {
  if (!isTauri()) return [];
  return invoke<AutomationLogEntry[]>('list_automation_logs');
}

export async function clearAutomationLogs(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('clear_automation_logs');
}

export async function onAutomationExecuted(
  handler: (payload: AutomationExecutedEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<AutomationExecutedEvent>('automation:executed', (event) => {
    handler(event.payload);
  });
}

// ── v0.1.5 Stage 3: Time-Blocking Timeline ──────────────────────────────────

export async function listTimeBlocks(
  startDate: string,
  endDate: string,
): Promise<TimeBlock[]> {
  if (!isTauri()) return [];
  return invoke<TimeBlock[]>('list_time_blocks', { startDate, endDate });
}

export async function upsertTimeBlock(block: TimeBlock): Promise<TimeBlock> {
  return invoke<TimeBlock>('upsert_time_block', { block });
}

export async function deleteTimeBlock(id: string): Promise<void> {
  return invoke<void>('delete_time_block', { id });
}

export async function getPlannedVsActual(
  startDate: string,
  endDate: string,
  projectId?: string | null,
): Promise<PlannedVsActualSummary> {
  if (!isTauri()) {
    return {
      startDate,
      endDate,
      plannedMinutes: 0,
      actualMinutes: 0,
      blockCount: 0,
      byDate: [],
    };
  }
  return invoke<PlannedVsActualSummary>('get_planned_vs_actual', {
    startDate,
    endDate,
    projectId: projectId ?? null,
  });
}

// ── v0.1.5 Stage 4: Zero-Server Sync ────────────────────────────────────────

export async function getSyncStatus(): Promise<SyncStatusDto> {
  if (!isTauri()) {
    return {
      enabled: false,
      folderPath: null,
      e2eEnabled: false,
      hasPassphrase: false,
      deviceId: 'web-preview',
      lastSyncedAt: null,
      lastError: null,
      peers: [],
      logs: [],
    };
  }
  return invoke<SyncStatusDto>('get_sync_status');
}

export async function configureSync(
  folderPath: string | null,
  enabled: boolean,
  e2eEnabled: boolean,
): Promise<SyncStatusDto> {
  return invoke<SyncStatusDto>('configure_sync', {
    folderPath,
    enabled,
    e2eEnabled,
  });
}

export async function setSyncPassphrase(passphrase: string): Promise<void> {
  return invoke<void>('set_sync_passphrase', { passphrase });
}

export async function clearSyncPassphrase(): Promise<void> {
  return invoke<void>('clear_sync_passphrase');
}

export async function syncNow(): Promise<SyncRunSummary> {
  return invoke<SyncRunSummary>('sync_now');
}

// ── v0.1.5 Stage 5: Floating Desktop Widget ─────────────────────────────────

export async function getWidgetStatus(): Promise<WidgetStatusDto> {
  if (!isTauri()) {
    return { visible: false, alwaysOnTop: true, opacityPercent: 92 };
  }
  return invoke<WidgetStatusDto>('get_widget_status');
}

export async function showWidgetWindow(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('show_widget_window');
}

export async function hideWidgetWindow(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('hide_widget_window');
}

export async function toggleWidgetWindow(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('toggle_widget_window');
}

export async function setWidgetAlwaysOnTop(enabled: boolean): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('set_widget_always_on_top', { enabled });
}

export async function broadcastStateChange(
  source: string,
  reason: string,
): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('broadcast_state_change', { source, reason });
}

export async function broadcastFocusState(
  payload: FocusSyncPayload,
): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('broadcast_focus_state', { payload });
}

export async function onStateChanged(
  handler: (payload: StateChangedPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<StateChangedPayload>('ferro:state-changed', (event) => {
    handler(event.payload);
  });
}

export async function onFocusSync(
  handler: (payload: FocusSyncPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<FocusSyncPayload>('ferro:focus-sync', (event) => {
    handler(event.payload);
  });
}

// ── v0.1.9: Ferro Companion (Desktop Pet) ───────────────────────────────────

const DEFAULT_COMPANION_PREFS_FALLBACK: CompanionPrefs = {
  enabled: true,
  skin: 'orb',
  persona: 'friendly',
  autoPopOnFocus: true,
  ghostMode: false,
  ghostShortcut: 'Alt+Shift+P',
  sleepMode: false,
  localAiBriefing: false,
  corner: 'br',
  lastPosition: null,
  desktopMode: 'pet',
  timerDisplay: 'remaining',
};

export async function getCompanionPrefs(): Promise<CompanionPrefs> {
  if (!isTauri()) return { ...DEFAULT_COMPANION_PREFS_FALLBACK };
  return invoke<CompanionPrefs>('get_companion_prefs');
}

export async function saveCompanionPrefs(
  prefs: CompanionPrefs,
): Promise<CompanionPrefs> {
  if (!isTauri()) return prefs;
  return invoke<CompanionPrefs>('save_companion_prefs', { prefs });
}

export async function getCompanionStatus(): Promise<CompanionStatusDto> {
  if (!isTauri()) {
    return {
      visible: false,
      ready: false,
      ghostMode: false,
      sleepMode: false,
      corner: 'br',
      ghostShortcutStatus: {
        enabled: true,
        shortcut: 'Alt+Shift+P',
        registered: false,
        error: null,
      },
    };
  }
  return invoke<CompanionStatusDto>('get_companion_status');
}

export async function companionMarkReady(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('companion_mark_ready');
}

export async function showCompanion(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('show_companion');
}

export async function hideCompanion(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('hide_companion');
}

export async function toggleCompanion(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('toggle_companion');
}

export async function toggleCompanionSleep(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('toggle_companion_sleep');
}

export async function toggleCompanionGhost(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('toggle_companion_ghost');
}

export async function setCompanionIgnoreCursor(ignore: boolean): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('set_companion_ignore_cursor', { ignore });
}

export async function snapCompanionToCorner(
  corner: CompanionCorner,
): Promise<[number, number, string]> {
  if (!isTauri()) return [0, 0, corner];
  return invoke<[number, number, string]>('snap_companion_to_corner', {
    corner,
  });
}

export async function snapCompanionNearestCorner(): Promise<
  [number, number, string]
> {
  if (!isTauri()) return [0, 0, 'br'];
  return invoke<[number, number, string]>('snap_companion_nearest_corner');
}

export async function resizeCompanionAnchored(
  width: number,
  height: number,
): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('resize_companion_anchored', { width, height });
}

export async function broadcastTimerSync(
  payload: TimerSyncPayload,
): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('broadcast_timer_sync', { payload });
}

export async function requestTimerSync(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('request_timer_sync');
}

export async function companionOpenDailyReview(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('companion_open_daily_review');
}

export async function companionOpenSettings(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('companion_open_settings');
}

export async function aiCompanionBriefing(
  req: CompanionBriefingRequest,
): Promise<CompanionBriefingResponse> {
  if (!isTauri()) {
    return { message: '', source: 'offline', error: null };
  }
  return invoke<CompanionBriefingResponse>('ai_companion_briefing', { req });
}

export async function onCompanionPrefsChanged(
  handler: (prefs: CompanionPrefs) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<CompanionPrefs>('companion:prefs-changed', (event) => {
    handler(event.payload);
  });
}

export async function onCompanionVisibilityChanged(
  handler: (visible: boolean) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<boolean>('companion:visibility-changed', (event) => {
    handler(event.payload);
  });
}

export async function onTimerSync(
  handler: (payload: TimerSyncPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<TimerSyncPayload>('ferro:timer-sync', (event) => {
    handler(event.payload);
  });
}

export async function onCompanionRequestTimerSync(
  handler: () => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<void>('companion:request-timer-sync', () => {
    handler();
  });
}

export async function onCompanionNudge(
  handler: (payload: CompanionNudgeEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<CompanionNudgeEvent>('companion:nudge', (event) => {
    handler(event.payload);
  });
}

export async function onCompanionOpenDailyReview(
  handler: () => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<void>('companion:open-daily-review', () => {
    handler();
  });
}

export async function onCompanionOpenSettings(
  handler: (tab: string) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<string>('companion:open-settings', (event) => {
    handler(event.payload);
  });
}

// ── v1.0.0 Stage 4: Project Templates, WebP Image Paste & Notification Inbox ──

export async function listProjectTemplates(): Promise<ProjectTemplate[]> {
  if (!isTauri()) return [];
  return invoke<ProjectTemplate[]>('list_project_templates');
}

export async function saveProjectTemplate(
  template: ProjectTemplate,
): Promise<ProjectTemplate[]> {
  return invoke<ProjectTemplate[]>('save_project_template', { template });
}

export async function deleteProjectTemplate(id: string): Promise<ProjectTemplate[]> {
  return invoke<ProjectTemplate[]>('delete_project_template', { id });
}

export async function createProjectFromTemplate(
  name: string,
  templateId: string,
): Promise<Project> {
  return invoke<Project>('create_project_from_template', { name, templateId });
}

export async function pasteClipboardImage(
  taskId: string,
  imageBytes: number[],
  filenameHint?: string | null,
): Promise<PasteImageResult> {
  return invoke<PasteImageResult>('paste_clipboard_image', {
    taskId,
    imageBytes,
    filenameHint: filenameHint ?? null,
  });
}

export async function readAttachmentImageData(
  storageKey: string,
): Promise<AttachmentImageData> {
  if (!isTauri()) {
    return { exists: false, storageKey, dataUrl: null, sizeBytes: null };
  }
  return invoke<AttachmentImageData>('read_attachment_image_data', { storageKey });
}

export async function listNotifications(): Promise<InboxNotification[]> {
  if (!isTauri()) return [];
  return invoke<InboxNotification[]>('list_notifications');
}

export async function markNotificationRead(id: string): Promise<InboxNotification[]> {
  return invoke<InboxNotification[]>('mark_notification_read', { id });
}

export async function markAllNotificationsRead(): Promise<InboxNotification[]> {
  return invoke<InboxNotification[]>('mark_all_notifications_read');
}

export async function snoozeNotification(
  id: string,
  minutes = 15,
): Promise<InboxNotification[]> {
  return invoke<InboxNotification[]>('snooze_notification', { id, minutes });
}

export async function dismissNotification(id: string): Promise<InboxNotification[]> {
  return invoke<InboxNotification[]>('dismiss_notification', { id });
}

export async function setFocusDndActive(active: boolean): Promise<void> {
  if (!isTauri()) return;
  try {
    await invoke<void>('set_focus_dnd_active', { active });
  } catch {
    // non-fatal
  }
}

export async function onNotification(
  handler: (payload: InboxNotification) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<InboxNotification>('ferro:notification', (event) => {
    handler(event.payload);
  });
}

// ── v1.1.0 Stage 1–5: Domain Events, Custom Fields, Gantt Cascade, Git Binding, Telemetry & Deep Work ──

export async function onDomainEvent(
  handler: (payload: import('./types').FerroDomainEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<import('./types').FerroDomainEvent>('ferro:domain-event', (event) => {
    handler(event.payload);
  });
}

export async function listCustomFieldDefs(
  projectId: string,
): Promise<import('./types').CustomFieldDef[]> {
  if (!isTauri()) return [];
  return invoke<import('./types').CustomFieldDef[]>('list_custom_field_defs', { projectId });
}

export async function upsertCustomFieldDef(
  def: import('./types').CustomFieldDef,
): Promise<import('./types').CustomFieldDef> {
  return invoke<import('./types').CustomFieldDef>('upsert_custom_field_def', { def });
}

export async function deleteCustomFieldDef(fieldId: string): Promise<void> {
  return invoke<void>('delete_custom_field_def', { fieldId });
}

export async function getCustomFieldsForTasks(
  taskIds: string[],
): Promise<Record<string, import('./types').CustomFieldValue[]>> {
  if (!isTauri() || taskIds.length === 0) return {};
  return invoke<Record<string, import('./types').CustomFieldValue[]>>(
    'get_custom_fields_for_tasks',
    { taskIds },
  );
}

export async function setCustomFieldValue(
  taskId: string,
  fieldId: string,
  valueText: string | null,
  valueNum: number | null,
  valueJson: string | null,
): Promise<import('./types').CustomFieldValue> {
  return invoke<import('./types').CustomFieldValue>('set_custom_field_value', {
    taskId,
    fieldId,
    valueText,
    valueNum,
    valueJson,
  });
}

export async function deleteCustomFieldValue(
  taskId: string,
  fieldId: string,
): Promise<void> {
  return invoke<void>('delete_custom_field_value', { taskId, fieldId });
}

export async function getProjectGanttData(
  projectId: string,
): Promise<import('./types').ProjectGanttData> {
  if (!isTauri()) {
    return {
      tasks: [],
      schedules: [],
      blocksEdges: [],
      customFieldDefs: [],
      customFieldValues: {},
    };
  }
  return invoke<import('./types').ProjectGanttData>('get_project_gantt_data', { projectId });
}

export async function listTaskSchedules(
  projectId: string,
): Promise<import('./types').TaskSchedule[]> {
  if (!isTauri()) return [];
  return invoke<import('./types').TaskSchedule[]>('list_task_schedules', { projectId });
}

export async function upsertTaskSchedule(
  taskId: string,
  startDate: string | null,
  endDate: string | null,
): Promise<import('./types').TaskSchedule> {
  return invoke<import('./types').TaskSchedule>('upsert_task_schedule', {
    taskId,
    startDate,
    endDate,
  });
}

export async function previewGanttCascade(
  projectId: string,
  rootTaskId: string,
  newDueDate: string,
  skipWeekends = false,
): Promise<import('./types').CascadePreview> {
  return invoke<import('./types').CascadePreview>('preview_gantt_cascade', {
    projectId,
    rootTaskId,
    newDueDate,
    skipWeekends,
  });
}

export async function applyGanttCascade(
  shifts: import('./types').CascadeApplyItem[],
): Promise<void> {
  return invoke<void>('apply_gantt_cascade', { shifts });
}

export async function getGitLinkConfig(
  projectId: string,
): Promise<import('./types').GitLinkConfig | null> {
  if (!isTauri()) return null;
  return invoke<import('./types').GitLinkConfig | null>('get_git_link_config', { projectId });
}

export async function upsertGitLinkConfig(
  config: import('./types').GitLinkConfig,
): Promise<import('./types').GitLinkConfig> {
  return invoke<import('./types').GitLinkConfig>('upsert_git_link_config', { config });
}

export async function getTaskGitActivity(
  projectId: string,
  taskCode: string,
  taskTitle: string,
): Promise<import('./types').TaskGitActivity> {
  if (!isTauri()) {
    return {
      repoPath: null,
      currentBranch: null,
      matchingBranches: [],
      commits: [],
      dirtyStatus: { isDirty: false, changedCount: 0, sampleFiles: [] },
      suggestedBranch: `feat/${taskCode.toLowerCase()}`,
    };
  }
  return invoke<import('./types').TaskGitActivity>('get_task_git_activity', {
    projectId,
    taskCode,
    taskTitle,
  });
}

export async function createTaskGitBranch(
  projectId: string,
  branchName: string,
  forceIfDirty = false,
): Promise<import('./types').BranchCreateResult> {
  return invoke<import('./types').BranchCreateResult>('create_task_git_branch', {
    projectId,
    branchName,
    forceIfDirty,
  });
}

export async function openProjectRepoInIde(
  projectId: string,
  ide: 'vscode' | 'explorer' = 'vscode',
): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('open_project_repo_in_ide', { projectId, ide });
}

export async function reportAgentTelemetry(
  agentName: string,
  taskId: string,
  status: 'running' | 'waiting' | 'done',
  currentStep: string,
): Promise<import('./types').AgentTelemetryEntry> {
  return invoke<import('./types').AgentTelemetryEntry>('report_agent_telemetry', {
    agentName,
    taskId,
    status,
    currentStep,
  });
}

export async function listLiveAgentTelemetry(
  taskId?: string | null,
): Promise<import('./types').AgentTelemetryEntry[]> {
  if (!isTauri()) return [];
  return invoke<import('./types').AgentTelemetryEntry[]>('list_live_agent_telemetry', {
    taskId: taskId ?? null,
  });
}

export async function clearAgentTelemetry(taskId?: string | null): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('clear_agent_telemetry', { taskId: taskId ?? null });
}

export async function toggleDropShelf(): Promise<boolean> {
  if (!isTauri()) return false;
  return invoke<boolean>('toggle_drop_shelf');
}

export async function showDropShelf(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('show_drop_shelf');
}

export async function hideDropShelf(): Promise<void> {
  if (!isTauri()) return;
  return invoke<void>('hide_drop_shelf');
}

export async function dropShelfIngestItem(payload: {
  mode: 'new-task' | 'attach-focus';
  kind: 'file' | 'url' | 'text';
  content: string;
  taskId?: string | null;
  projectId?: string | null;
}): Promise<{ ok: boolean; taskId: string | null; message: string }> {
  return invoke('drop_shelf_ingest_item', { payload });
}

export async function getDeepWorkSummary(
  days = 7,
): Promise<import('./types').FocusTelemetrySummary> {
  if (!isTauri()) {
    return {
      totalSecs: 0,
      workSecs: 0,
      distractionSecs: 0,
      neutralSecs: 0,
      deepWorkRatio: 0,
      topApps: [],
    };
  }
  return invoke<import('./types').FocusTelemetrySummary>('get_deep_work_summary', { days });
}

export async function getFocusAssistStatus(): Promise<{ supported: boolean; dndActive: boolean }> {
  if (!isTauri()) return { supported: false, dndActive: false };
  return invoke<{ supported: boolean; dndActive: boolean }>('get_focus_assist_status');
}

// ── v1.2.0 Stage 1: Multi-Vaults Engine ─────────────────────────────────────

export async function listVaults(): Promise<import('./types').VaultInfo[]> {
  if (!isTauri()) return [];
  return invoke<import('./types').VaultInfo[]>('list_vaults');
}

export async function getActiveVault(): Promise<import('./types').VaultInfo | null> {
  if (!isTauri()) return null;
  return invoke<import('./types').VaultInfo>('get_active_vault');
}

export async function createVault(args: {
  name: string;
  icon?: string;
  accentColor?: string;
  rootDir?: string;
}): Promise<import('./types').VaultInfo> {
  return invoke<import('./types').VaultInfo>('create_vault', {
    name: args.name,
    icon: args.icon ?? null,
    accentColor: args.accentColor ?? null,
    rootDir: args.rootDir ?? null,
  });
}

export async function openExistingVault(args: {
  folderPath: string;
  name?: string;
  icon?: string;
  accentColor?: string;
}): Promise<import('./types').VaultInfo> {
  return invoke<import('./types').VaultInfo>('open_existing_vault', {
    folderPath: args.folderPath,
    name: args.name ?? null,
    icon: args.icon ?? null,
    accentColor: args.accentColor ?? null,
  });
}

export async function updateVault(args: {
  id: string;
  name: string;
  icon: string;
  accentColor: string;
}): Promise<import('./types').VaultInfo> {
  return invoke<import('./types').VaultInfo>('update_vault', {
    id: args.id,
    name: args.name,
    icon: args.icon,
    accentColor: args.accentColor,
  });
}

export async function removeVault(id: string, deleteFiles = false): Promise<void> {
  return invoke<void>('remove_vault', { id, deleteFiles });
}

export async function switchVault(
  vaultId: string,
): Promise<import('./types').VaultSwitchedPayload> {
  return invoke<import('./types').VaultSwitchedPayload>('switch_vault', { vaultId });
}

export async function onVaultSwitched(
  handler: (payload: import('./types').VaultSwitchedPayload) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen<import('./types').VaultSwitchedPayload>('ferro:vault-switched', (event) => {
    handler(event.payload);
  });
}

// ── v1.2.0 Stage 2: Virtual Table View ──────────────────────────────────────

export async function getTableViewConfig(
  projectId: string,
): Promise<{ id: string; projectId: string; configJson: string; updatedAt: number } | null> {
  if (!isTauri()) return null;
  return invoke('get_table_view_config', { projectId });
}

export async function saveTableViewConfig(
  projectId: string,
  configJson: string,
): Promise<{ id: string; projectId: string; configJson: string; updatedAt: number } | null> {
  if (!isTauri()) return null;
  return invoke('save_table_view_config', { projectId, configJson });
}

// ── v1.2.0 Stage 3: Local Markdown Docs Hub ─────────────────────────────────

export async function getProjectDocsRoot(
  projectId: string,
): Promise<import('./types').DocsRootInfo> {
  return invoke('get_project_docs_root', { projectId });
}

export async function setProjectDocsRoot(
  projectId: string,
  docsDir: string,
  isExternal: boolean,
): Promise<import('./types').DocsRootInfo> {
  return invoke('set_project_docs_root', { projectId, docsDir, isExternal });
}

export async function listProjectDocs(
  projectId: string,
): Promise<import('./types').DocTreeNode[]> {
  if (!isTauri()) return [];
  return invoke('list_project_docs', { projectId });
}

export async function readDoc(
  projectId: string,
  relPath: string,
): Promise<import('./types').DocReadResult> {
  return invoke('read_doc', { projectId, relPath });
}

export async function saveDoc(
  projectId: string,
  relPath: string,
  content: string,
): Promise<import('./types').DocSaveResult> {
  return invoke('save_doc', { projectId, relPath, content });
}

export async function createDoc(
  projectId: string,
  relPath: string,
  initialContent?: string,
): Promise<import('./types').DocReadResult> {
  return invoke('create_doc', {
    projectId,
    relPath,
    initialContent: initialContent ?? null,
  });
}

export async function createDocFolder(projectId: string, relPath: string): Promise<void> {
  return invoke('create_doc_folder', { projectId, relPath });
}

export async function renameDoc(
  projectId: string,
  oldRelPath: string,
  newRelPath: string,
): Promise<string> {
  return invoke('rename_doc', { projectId, oldRelPath, newRelPath });
}

export async function deleteDoc(projectId: string, relPath: string): Promise<void> {
  return invoke('delete_doc', { projectId, relPath });
}

export async function extractTaskFromDoc(args: {
  projectId: string;
  docPath: string;
  title: string;
  laneId?: string | null;
}): Promise<{ task: TaskItem; taskCode: string }> {
  return invoke('extract_task_from_doc', {
    projectId: args.projectId,
    docPath: args.docPath,
    title: args.title,
    laneId: args.laneId ?? null,
  });
}

export async function pasteDocImage(
  imageBytes: number[],
  filenameHint?: string,
): Promise<import('./types').PasteImageResult> {
  return invoke('paste_doc_image', {
    imageBytes,
    filenameHint: filenameHint ?? null,
  });
}

export async function getProjectDocIndex(
  projectId: string,
): Promise<import('./types').DocIndexRecord[]> {
  if (!isTauri()) return [];
  return invoke('get_project_doc_index', { projectId });
}

export async function onDocExternalChanged(
  handler: (payload: { projectId: string; relPath: string; contentHash: string }) => void,
): Promise<UnlistenFn> {
  if (!isTauri()) return () => {};
  return listen('ferro:doc-external-changed', (event) => {
    handler(event.payload as { projectId: string; relPath: string; contentHash: string });
  });
}

// ── v1.2.0 Stage 4: Spatial Whiteboard ──────────────────────────────────────

export async function getWhiteboardData(
  projectId: string,
): Promise<import('./types').WhiteboardData> {
  if (!isTauri()) return { items: [], edges: [] };
  return invoke('get_whiteboard_data', { projectId });
}

export async function upsertCanvasItem(
  item: import('./types').CanvasItem,
): Promise<import('./types').CanvasItem> {
  return invoke('upsert_canvas_item', { item });
}

export async function deleteCanvasItems(
  projectId: string,
  itemIds: string[],
): Promise<void> {
  return invoke('delete_canvas_items', { projectId, itemIds });
}

export async function commitWhiteboardMove(
  projectId: string,
  items: import('./types').CanvasItem[],
  taskPositions: Record<string, NodePosition>,
): Promise<void> {
  return invoke('commit_whiteboard_move', { projectId, items, taskPositions });
}

export async function upsertCanvasEdge(
  edge: import('./types').CanvasEdge,
): Promise<import('./types').CanvasEdge> {
  return invoke('upsert_canvas_edge', { edge });
}

export async function deleteCanvasEdge(edgeId: string): Promise<void> {
  return invoke('delete_canvas_edge', { edgeId });
}

export async function pasteWhiteboardImage(
  imageBytes: number[],
  filenameHint?: string,
): Promise<import('./types').PasteImageResult> {
  return invoke('paste_whiteboard_image', {
    imageBytes,
    filenameHint: filenameHint ?? null,
  });
}

// ── v1.3.0 Stage 1: MCP Self-Test & Mission Control ─────────────────────────

export async function testMcpSelfCheck(
  greetingMessage?: string,
): Promise<import('./types').McpSelfTestResult> {
  if (!isTauri()) {
    return {
      ok: true,
      latencyMs: 12,
      toolCount: 13,
      binaryPath: 'ferro-mcp.exe',
      bridgeConnected: true,
      stdoutClean: true,
      message: 'Handshake OK · 13 tools · 12 ms (web mock)',
    };
  }
  return invoke('test_mcp_self_check', {
    greetingMessage: greetingMessage ?? null,
  });
}

export async function listAgentRuns(
  statusFilter?: string | null,
): Promise<import('./types').AgentRunRecord[]> {
  if (!isTauri()) return [];
  return invoke('list_agent_runs', { statusFilter: statusFilter ?? null });
}

export async function getAgentRunDetail(
  runId: string,
): Promise<import('./types').AgentRunDetailDto> {
  return invoke('get_agent_run_detail', { runId });
}

export async function approveAgentRun(
  runId: string,
  note?: string,
): Promise<import('./types').AgentRunRecord> {
  return invoke('approve_agent_run', { runId, note: note ?? null });
}

export async function requestAgentChanges(
  runId: string,
  feedback: string,
): Promise<import('./types').AgentRunRecord> {
  return invoke('request_agent_changes', { runId, feedback });
}

export async function listPendingPetAsks(): Promise<import('./types').PendingPetAskInfo[]> {
  if (!isTauri()) return [];
  return invoke('list_pending_pet_asks');
}

export async function answerPetAsk(
  askId: string,
  answer: string | null,
  dismissed = false,
): Promise<boolean> {
  if (!isTauri()) return true;
  return invoke('answer_pet_ask', { askId, answer, dismissed });
}

// ── v1.3.0 Stage 2: Unified AI Providers, Pet Chat & AI Architect ───────────

export async function getAiProviderStatus(): Promise<import('./types').AiProvidersOverview> {
  if (!isTauri()) {
    return {
      enabled: false,
      activeProvider: 'ollama',
      activeBaseUrl: 'http://127.0.0.1:11434',
      activeModel: 'qwen2.5:7b',
      keys: [
        { provider: 'gemini', configured: false, maskedHint: null },
        { provider: 'claude', configured: false, maskedHint: null },
        { provider: 'openai', configured: false, maskedHint: null },
      ],
    };
  }
  return invoke('get_ai_provider_status');
}

export async function saveAiApiKey(
  provider: import('./types').AiProviderId,
  apiKey: string,
): Promise<import('./types').AiKeyStatus> {
  return invoke('save_ai_api_key', { provider, apiKey });
}

export async function deleteAiApiKey(
  provider: import('./types').AiProviderId,
): Promise<void> {
  return invoke('delete_ai_api_key', { provider });
}

export async function testAiProvider(params: {
  provider: import('./types').AiProviderId;
  baseUrl?: string | null;
  model?: string | null;
  timeoutSecs?: number;
}): Promise<import('./types').AiConnectionResult> {
  return invoke('test_ai_provider', {
    provider: params.provider,
    baseUrl: params.baseUrl ?? null,
    model: params.model ?? null,
    timeoutSecs: params.timeoutSecs ?? 30,
  });
}

export async function petChatHistory(limit = 50): Promise<import('./types').PetChatMessageRecord[]> {
  if (!isTauri()) return [];
  return invoke('pet_chat_history', { limit });
}

export async function petChatClear(): Promise<void> {
  if (!isTauri()) return;
  return invoke('pet_chat_clear');
}

export async function petChatSend(
  message: string,
  projectId?: string | null,
): Promise<import('./types').PetChatReply> {
  if (!isTauri()) {
    return { reply: `Preview reply for: ${message}`, source: 'local', action: null };
  }
  return invoke('pet_chat_send', { message, projectId: projectId ?? null });
}

export async function petChatExecuteAction(
  action: import('./types').PetChatAction,
  projectId?: string | null,
): Promise<{ ok: boolean; taskId?: string; title?: string; minutes?: number }> {
  return invoke('pet_chat_execute_action', { action, projectId: projectId ?? null });
}

export async function aiArchitectGeneratePlan(params: {
  projectId: string;
  sourceKind: 'doc' | 'spec';
  docRelPath?: string | null;
  rawSpec?: string | null;
}): Promise<import('./types').ArchitectPlanPreview> {
  return invoke('ai_architect_generate_plan', {
    projectId: params.projectId,
    sourceKind: params.sourceKind,
    docRelPath: params.docRelPath ?? null,
    rawSpec: params.rawSpec ?? null,
  });
}

export async function aiArchitectCommitPlan(params: {
  projectId: string;
  epicTitle: string;
  tasks: import('./types').ArchitectTaskDraft[];
  docRelPath?: string | null;
  insertBacklinks?: boolean;
}): Promise<import('./types').ArchitectCommitResult> {
  return invoke('ai_architect_commit_plan', {
    projectId: params.projectId,
    epicTitle: params.epicTitle,
    tasks: params.tasks,
    docRelPath: params.docRelPath ?? null,
    insertBacklinks: params.insertBacklinks ?? false,
  });
}

export async function aiArchitectUndoCommit(taskIds: string[]): Promise<number> {
  return invoke('ai_architect_undo_commit', { taskIds });
}

export async function setCompanionChatOpen(
  open: boolean,
  width?: number,
  height?: number,
): Promise<void> {
  if (!isTauri()) return;
  return invoke('set_companion_chat_open', {
    open,
    width: width ?? null,
    height: height ?? null,
  });
}

// ── v1.3.0 Stage 4: Safe CLI Hooks & Webhooks ───────────────────────────────

export interface CliHookTrustStatus {
  ruleId: string;
  hookHash: string;
  trusted: boolean;
}

export async function getCliHookTrustStatuses(): Promise<CliHookTrustStatus[]> {
  if (!isTauri()) return [];
  return invoke('get_cli_hook_trust_statuses');
}

export async function trustCliHookRule(ruleId: string): Promise<CliHookTrustStatus> {
  return invoke('trust_cli_hook_rule', { ruleId });
}

export async function revokeCliHookTrust(ruleId: string): Promise<void> {
  return invoke('revoke_cli_hook_trust', { ruleId });
}

export async function saveWebhookSecret(secretId: string, secretValue: string): Promise<void> {
  return invoke('save_webhook_secret', { secretId, secretValue });
}

export async function deleteWebhookSecret(secretId: string): Promise<void> {
  return invoke('delete_webhook_secret', { secretId });
}

export async function testWebhookAction(params: {
  preset: import('./types').WebhookPreset;
  secretId: string;
  chatId?: string | null;
  messageTemplate?: string | null;
  customJsonTemplate?: string | null;
}): Promise<string> {
  return invoke('test_webhook_action', {
    preset: params.preset,
    secretId: params.secretId,
    chatId: params.chatId ?? null,
    messageTemplate: params.messageTemplate ?? null,
    customJsonTemplate: params.customJsonTemplate ?? null,
  });
}

// ── v1.4.0: LAN Sync Hub, QR Pairing & Diagnostics ───────────────────────────

const MOCK_LAN_STATUS: import('./types').LanSyncStatusDto = {
  running: false,
  port: 27443,
  urls: [],
  tlsFingerprint: '',
  tlsFpShort: '',
  mdnsActive: false,
  hubDeviceId: 'browser-mock',
  hubName: 'Ferro-PC',
  connectedCount: 0,
  pairedCount: 0,
  lastSyncAt: null,
};

export async function getLanSyncStatus(): Promise<import('./types').LanSyncStatusDto> {
  if (!isTauri()) return MOCK_LAN_STATUS;
  return invoke('get_lan_sync_status');
}

export async function startLanSyncHub(port?: number): Promise<import('./types').LanSyncStatusDto> {
  if (!isTauri()) {
    return { ...MOCK_LAN_STATUS, running: true, port: port ?? 27443, urls: ['https://192.168.1.10:27443'], mdnsActive: true };
  }
  return invoke('start_lan_sync_hub', { port: port ?? null });
}

export async function stopLanSyncHub(): Promise<import('./types').LanSyncStatusDto> {
  if (!isTauri()) return MOCK_LAN_STATUS;
  return invoke('stop_lan_sync_hub');
}

export async function createLanPairingQr(
  allowedVaultIds: string[],
  ttlSecs = 60,
): Promise<import('./types').PairingSessionDto> {
  return invoke('create_lan_pairing_qr', { allowedVaultIds, ttlSecs });
}

export async function listLanPairedDevices(): Promise<import('./types').PairedDeviceDto[]> {
  if (!isTauri()) return [];
  return invoke('list_lan_paired_devices');
}

export async function updateLanDeviceVaults(
  deviceId: string,
  allowedVaultIds: string[],
): Promise<boolean> {
  if (!isTauri()) return true;
  return invoke('update_lan_device_vaults', { deviceId, allowedVaultIds });
}

export async function revokeLanDevice(deviceId: string): Promise<boolean> {
  if (!isTauri()) return true;
  return invoke('revoke_lan_device', { deviceId });
}

export async function getLanDiagnostics(): Promise<import('./types').LanDiagnosticsDto> {
  if (!isTauri()) {
    return {
      running: false,
      port: 27443,
      realLanIps: [],
      filteredVirtualAdapters: [],
      mdnsActive: false,
      mdnsService: '_ferroboard._tcp.local.',
      tlsFingerprint: '',
      tlsFpShort: '',
      networkProfile: 'unknown',
      firewallRulePresent: false,
      firewallFixCommand:
        'netsh advfirewall firewall add rule name="Ferro Board LAN Sync Hub" dir=in action=allow protocol=TCP localport=27443 profile=private',
      warnings: [],
    };
  }
  return invoke('get_lan_diagnostics');
}

export async function onLanSyncActivity(
  handler: (event: import('./types').LanSyncActivityEvent) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {};
  return listen<import('./types').LanSyncActivityEvent>('ferro:lan-sync-activity', (event) => {
    handler(event.payload);
  });
}

export async function onLanSyncDevicePaired(
  handler: (device: import('./types').PairedDeviceDto) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {};
  return listen<import('./types').PairedDeviceDto>('ferro:lan-sync-device-paired', (event) => {
    handler(event.payload);
  });
}
