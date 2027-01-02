export type TaskStatus = 'backlog' | 'todo' | 'doing' | 'done';

export type Priority = 'none' | 'low' | 'medium' | 'high' | 'urgent';

export type TaskKind = 'task' | 'bug' | 'feature' | 'improvement';

export type ThemeMode = 'auto' | 'light' | 'dark';

export type PinKind = 'task' | 'cycle' | 'module';

export type LinkKind = 'blocks' | 'relates' | 'evidence';

export type ImportMode = 'replace' | 'merge';

export type AgentSession = '' | 'working' | 'blocked' | 'idle';

export type DesignSystem = 'm3-expressive' | 'liquid-glass';

export type ColorMode = 'light' | 'dark' | 'system';

export type WorkspaceView = 'home' | 'overview' | 'board' | 'table' | 'docs' | 'calendar' | 'gantt' | 'graph' | 'insights' | 'cycles' | 'mission-control';

export type TableAggregationMode = 'none' | 'sum' | 'avg' | 'min' | 'max' | 'count' | 'completion_pct';

export interface TableViewConfig {
  groupBy: string; // 'none' | 'status' | 'priority' | 'cycle' | 'cf:<fieldId>'
  hiddenColumns: string[];
  columnOrder: string[];
  columnWidths: Record<string, number>;
  aggregations: Record<string, TableAggregationMode>;
}

export interface DocTreeNode {
  name: string;
  relPath: string;
  isDir: boolean;
  sizeBytes: number;
  modifiedAt: number;
  children: DocTreeNode[];
}

export interface DocsRootInfo {
  projectId: string;
  docsDir: string;
  isExternal: boolean;
}

export interface DocReadResult {
  relPath: string;
  fullPath: string;
  content: string;
  contentHash: string;
}

export interface DocSaveResult {
  relPath: string;
  contentHash: string;
  headingCount: number;
}

export interface DocIndexRecord {
  docPath: string;
  projectId: string;
  title: string;
  contentHash: string;
  outlineJson: string;
  checklistJson: string;
  taskRefsJson: string;
  updatedAt: number;
}

export interface CanvasItem {
  id: string;
  projectId: string;
  kind: 'frame' | 'sticky' | 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  title: string;
  content: string;
  color: string;
  storageKey: string | null;
  parentFrameId: string | null;
  updatedAt: number;
}

export interface CanvasEdge {
  id: string;
  projectId: string;
  sourceId: string;
  targetId: string;
  label: string;
  color: string;
  updatedAt: number;
}

export interface WhiteboardData {
  items: CanvasItem[];
  edges: CanvasEdge[];
}

export type BoardLayout = 'kanban' | 'list';

export type SwimlaneMode = 'none' | 'priority' | 'module' | 'label';

export type BoardDensity = 'comfortable' | 'compact';

export type SwimlaneMoveDto =
  | { kind: 'module'; moduleId: string | null }
  | { kind: 'priority'; priority: Priority }
  | { kind: 'label'; fromLabelId: string | null; toLabelId: string | null };

export interface Project {
  id: string;
  name: string;
  notes: string;
  archived: boolean;
  sort_order: number;
  created_at: number;
  key: string;
  icon: string;
  color: string;
  theme_colors: string[];
  theme_mode: ThemeMode;
  theme_intensity: number;
  theme_grain: number;
}

export interface Lane {
  id: string;
  project_id: string;
  name: string;
  status: TaskStatus;
  sort_order: number;
}

export interface TaskLabel {
  id: string;
  project_id: string;
  name: string;
  color: string;
  sort_order: number;
}

export interface Module {
  id: string;
  project_id: string;
  name: string;
  description: string;
  sort_order: number;
  archived: boolean;
}

export interface TaskItem {
  id: string;
  project_id: string;
  lane_id: string;
  number: number;
  title: string;
  notes: string;
  status: TaskStatus;
  priority: Priority;
  due_date: string | null;
  sort_order: number;
  created_at: number;
  completed_at: number | null;
  commit_id: string | null;
  commit_date: string | null;
  label_ids: string[];
  kind: TaskKind;
  cycle_id: string | null;
  module_id: string | null;
  archived_at: number | null;
  agent: string;
  agent_session: AgentSession;
  parent_id: string | null;
}

export interface TaskChange {
  task_id: string;
  at: number;
  field: string;
  old_value: string;
  new_value: string;
  actor: string;
  outcome: string;
  seq: number;
}

export interface ItemLink {
  id: string;
  source_item: string;
  kind: LinkKind;
  target_item: string | null;
  target_ref: string | null;
  created_at: number;
}

export interface Attachment {
  id: string;
  task_id: string;
  filename: string;
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  created_at: number;
}

export interface TimeEntry {
  id: string;
  task_id: string;
  started_at: number;
  ended_at: number | null;
  seconds: number;
  note: string;
}

export interface GitCommit {
  id: string;
  timestamp: string;
}

export interface CommitDetails {
  id: string;
  repository: string;
  text: string;
  github_url: string | null;
}

export interface Pin {
  id: string;
  project_id: string;
  kind: PinKind;
  item_id: string;
  sort_order: number;
}

export interface Cycle {
  id: string;
  project_id: string;
  name: string;
  start_date: string;
  end_date: string;
  sort_order: number;
}

export interface SearchResults {
  tasks: TaskItem[];
  projects: Project[];
  cycles: Cycle[];
}

export interface ImportSummary {
  projects: number;
  tasks: number;
}

export interface HealthStatus {
  ok: boolean;
  dbPath: string;
  dataVersion: number;
  projectCount: number;
  platform: 'windows' | 'macos' | 'linux' | string;
}

export interface OsPlatformInfo {
  os: 'win10' | 'win11' | 'macos' | 'linux' | string;
  build: number;
  scaleFactor: number;
}

export interface DbChangedPayload {
  dataVersion: number;
  timestamp: number;
}

export interface BackupEntry {
  filename: string;
  path: string;
  sizeBytes: number;
  modifiedAt: number;
  format: 'sqlite' | 'json' | string;
  projectCount: number;
  taskCount: number;
  reason: string;
}

export interface RestoreResult {
  restoredFrom: string;
  preRestoreBackup: string;
  projectCount: number;
  taskCount: number;
}

export interface StorageDiagnostics {
  dbPath: string;
  dbBytes: number;
  walBytes: number;
  shmBytes: number;
  attachmentsBytes: number;
  attachmentsCount: number;
  backupsBytes: number;
  backupsCount: number;
  totalBytes: number;
}

export interface IntegrityCheckReport {
  ok: boolean;
  messages: string[];
  checkedAt: number;
}

export interface VacuumReport {
  beforeBytes: number;
  afterBytes: number;
  reclaimedBytes: number;
}

export interface OrphanCleanupReport {
  orphanFiles: string[];
  orphanBytes: number;
  deletedCount: number;
}

export interface CliPathStatus {
  supported: boolean;
  installed: boolean;
  binDir: string;
  exePath: string;
  mcpCommand: string;
}

export interface ConnectorField {
  key: string;
  label: string;
  kind: string;
  help: string;
  link: string;
  placeholder: string;
  default_json: string | null;
  required: boolean;
  pattern: string;
  min: number | null;
  max: number | null;
  options: string[];
  options_from: string;
}

export interface ConnectorValue {
  key: string;
  value_json: string | null;
  secret_saved: boolean;
}

export interface ConnectorActionInfo {
  id: string;
  label: string;
  input: string;
}

export interface ConnectorPermission {
  name: string;
  means: string;
  is_new: boolean;
}

export interface ConnectorRun {
  call: string;
  started_at: number;
  ended_at: number;
  exit_code: number | null;
  status: string;
  error: string;
  setting: string;
}

export interface ConnectorQuestion {
  title: string;
  message: string;
  choices: { action: string; label: string; destructive: boolean }[];
}

export interface ConnectorInfo {
  id: string;
  name: string;
  version: string;
  author: string;
  homepage: string;
  mode: string;
  every: string;
  fastest: string;
  fastest_seconds: number;
  next_run: number | null;
  enabled: boolean;
  permissions: ConnectorPermission[];
  check: boolean;
  on_remove: boolean;
  settings: ConnectorField[];
  project_settings: ConnectorField[];
  values: ConnectorValue[];
  actions: ConnectorActionInfo[];
  missing: string[];
  projects: string[];
  last_run: ConnectorRun | null;
  running: boolean;
  live_status: string;
  progress: number | null;
  attention: string;
  question: ConnectorQuestion | null;
  folder: string;
}

export interface ConnectorProjectInfo {
  enabled: boolean;
  values: ConnectorValue[];
}

export interface ConnectorProposal {
  id: string;
  name: string;
  version: string;
  author: string;
  homepage: string;
  installed_version: string | null;
  permissions: ConnectorPermission[];
}

export interface ConnectorAnswer {
  ok: boolean;
  message: string;
  setting: string;
}

export interface BoardPrefs {
  layout: BoardLayout;
  swimlane: SwimlaneMode;
  density: BoardDensity;
  showTaskId: boolean;
  showPriority: boolean;
  showDueDate: boolean;
  showLabels: boolean;
  showModule: boolean;
  showBacklogColumn: boolean;
  liveMarkdownPreview: boolean;
}

export type AccentMode = 'project' | 'custom';

export type WallpaperSource = 'none' | 'preset' | 'custom';

export type WallpaperPresetId =
  | 'aurora-silk'
  | 'midnight-dune'
  | 'ocean-prism'
  | 'sunset-bloom'
  | 'forest-mist'
  | 'monochrome-studio';

export type GlassStylePreset = 'clear' | 'standard' | 'tinted';

export type WorkFieldId =
  | 'dev'
  | 'design'
  | 'business'
  | 'content'
  | 'pm'
  | 'personal';

export interface UserProfileSettings {
  displayName: string;
  workField: WorkFieldId;
}

export interface AccentSettings {
  mode: AccentMode;
  customHex: string;
}

export interface WallpaperSettings {
  source: WallpaperSource;
  presetId: WallpaperPresetId;
  customFile: string | null;
  blurPx: number;
  dimPercent: number;
  opacityPercent: number;
}

export interface LiquidGlassSettings {
  preset: GlassStylePreset;
  blurPx: number;
  surfaceOpacity: number;
  rimBrightness: number;
}

export interface TraySettings {
  minimizeToTrayOnClose: boolean;
}

export interface QuickCaptureSettings {
  enabled: boolean;
  shortcut: string;
}

export interface NotificationSettings {
  enabled: boolean;
  dueDateReminder: boolean;
  dueDateLeadHours: number;
  timerReminder: boolean;
  timerThresholdMinutes: number;
  timeBlockReminder: boolean;
  timeBlockLeadMinutes: number;
  dndDuringFocus: boolean;
}

export interface InboxNotification {
  id: string;
  kind: 'due' | 'timer' | 'timeblock' | 'info' | string;
  title: string;
  body: string;
  taskId: string | null;
  dedupKey: string;
  createdAt: number;
  read: boolean;
  snoozedUntil: number | null;
}

export interface ProjectTemplateLane {
  name: string;
  status: TaskStatus;
}

export interface ProjectTemplateLabel {
  name: string;
  color: string;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  lanes: ProjectTemplateLane[];
  labels: ProjectTemplateLabel[];
  automationNames: string[];
  builtIn: boolean;
}

export interface PasteImageResult {
  storageKey: string;
  filename: string;
  sizeBytes: number;
  width: number;
  height: number;
  deduplicated: boolean;
  markdownSnippet: string;
}

export interface AttachmentImageData {
  exists: boolean;
  storageKey: string;
  dataUrl: string | null;
  sizeBytes: number | null;
}

export interface ShortcutStatus {
  enabled: boolean;
  shortcut: string;
  registered: boolean;
  error: string | null;
}

export interface UpdaterSettings {
  autoCheckOnLaunch: boolean;
}

export type LocalAiProvider = 'ollama' | 'lmstudio' | 'gemini' | 'claude' | 'openai';

export type AiProviderId = LocalAiProvider;

export interface AiKeyStatus {
  provider: AiProviderId;
  configured: boolean;
  maskedHint: string | null;
}

export interface AiProvidersOverview {
  enabled: boolean;
  activeProvider: string;
  activeBaseUrl: string;
  activeModel: string;
  keys: AiKeyStatus[];
}

export interface AiConnectionResult {
  ok: boolean;
  provider: AiProviderId;
  latencyMs: number;
  models: string[];
  message: string;
}

export interface PetChatMessageRecord {
  id: string;
  role: 'user' | 'assistant' | string;
  source: string;
  content: string;
  actionJson: string | null;
  createdAt: number;
}

export interface PetChatAction {
  kind: 'create_task' | 'start_focus' | 'filter_tasks' | string;
  label: string;
  payload: Record<string, unknown>;
}

export interface PetChatReply {
  reply: string;
  source: 'ai' | 'local' | string;
  action: PetChatAction | null;
}

export interface ArchitectTaskDraft {
  clientId: string;
  title: string;
  notes: string;
  priority: string | null;
  startDate: string | null;
  endDate: string | null;
  subtasks: string[];
  blockedBy: string[];
  included: boolean;
}

export interface ArchitectPlanPreview {
  epicTitle: string;
  tasks: ArchitectTaskDraft[];
  removedCycles: string[];
  repairedJson: boolean;
  sourceSummary: string;
}

export interface ArchitectCommitResult {
  createdTaskIds: string[];
  taskCodesByClientId: Record<string, string>;
  linkCount: number;
  subtaskCount: number;
}

export interface LocalAiSettings {
  enabled: boolean;
  provider: LocalAiProvider;
  baseUrl: string;
  model: string;
  timeoutSecs: number;
}

export type McpConfigFormat = 'json' | 'toml';

export type McpClient =
  | 'codex'
  | 'antigravity'
  | 'claude'
  | 'claude-code'
  | 'cursor'
  | 'windsurf'
  | 'vscode'
  | 'cline'
  | 'zed';

export interface McpClientStatus {
  client: McpClient;
  displayName: string;
  configPath: string;
  exists: boolean;
  configured: boolean;
  format?: McpConfigFormat;
  supportsCustomPath?: boolean;
  cliCommand?: string | null;
}

export interface McpEnvironment {
  exePath: string;
  exeExists: boolean;
  dbPath: string;
  bridgeRunning?: boolean;
  bridgePort?: number | null;
  clients: McpClientStatus[];
}

export interface McpSelfTestResult {
  ok: boolean;
  latencyMs: number;
  toolCount: number;
  binaryPath: string;
  bridgeConnected: boolean;
  stdoutClean: boolean;
  message: string;
}

export interface AgentRunRecord {
  id: string;
  vaultId: string;
  agentName: string;
  taskId: string | null;
  branchName: string | null;
  repoPath: string | null;
  status: 'running' | 'waiting_user' | 'needs_review' | 'approved' | 'changes_requested' | string;
  summary: string;
  diffSnapshot: string;
  feedback: string;
  progressPct: number;
  startedAt: number;
  updatedAt: number;
}

export interface AgentStepRecord {
  id: string;
  runId: string;
  stepIndex: number;
  title: string;
  detail: string;
  status: 'running' | 'done' | 'waiting_user' | 'error' | string;
  createdAt: number;
}

export interface AgentRunDetailDto {
  run: AgentRunRecord;
  steps: AgentStepRecord[];
  taskTitle: string | null;
  taskCode: string | null;
  gitDiff: string;
  diffSource: 'local_git' | 'snapshot' | 'empty' | string;
}

export interface PendingPetAskInfo {
  askId: string;
  vaultId: string;
  question: string;
  choices: string[];
  timeoutSecs: number;
  agentName: string;
  createdAt: number;
}

export interface McpConfigPreview {
  client: McpClient;
  configPath: string;
  json: string;
  content?: string;
  format?: McpConfigFormat;
  cliCommand?: string | null;
}

export interface McpInstallResult {
  client: McpClient;
  configPath: string;
  backupPath: string | null;
  json: string;
  content?: string;
  format?: McpConfigFormat;
  alreadyConfigured: boolean;
}

export interface ActiveAgentClaim {
  taskId: string;
  taskKey: string;
  title: string;
  projectId: string;
  projectName: string;
  projectKey: string;
  agent: string;
  agentSession: AgentSession;
  status: string;
}

export interface AgentActivityEntry {
  seq: number;
  changeId: string;
  taskId: string;
  taskKey: string;
  taskTitle: string;
  projectId: string;
  projectName: string;
  at: number;
  field: string;
  oldValue: string;
  newValue: string;
  actor: string;
  outcome: string;
}

export interface LocalAiConnectionResult {
  ok: boolean;
  provider: string;
  baseUrl: string;
  models: string[];
  message: string;
}

export interface AiBreakdownResult {
  taskId: string;
  subtasks: string[];
  rawResponse: string;
}

export interface AiSummaryResult {
  title: string;
  markdown: string;
  taskCount: number;
  model: string;
}

export type TaskLinkDirection = 'blocks' | 'blocked_by' | 'relates' | 'evidence';

export interface TaskLinkView {
  id: string;
  direction: TaskLinkDirection;
  kind: LinkKind;
  otherTaskId: string | null;
  otherTaskKey: string | null;
  otherTaskTitle: string | null;
  otherTaskStatus: string | null;
  targetRef: string | null;
  createdAt: number;
}

export interface TaskBlockerInfo {
  taskId: string;
  taskKey: string;
  title: string;
  status: string;
}

export interface FolderBundleExportResult {
  bundlePath: string;
  projects: number;
  tasks: number;
  attachmentsCopied: number;
  attachmentsMissing: number;
}

export interface FolderBundleImportResult {
  projects: number;
  tasks: number;
  attachmentsCopied: number;
  attachmentsMissing: number;
  backupFilename: string;
}

export interface TaskTemplate {
  id: string;
  name: string;
  descriptionMarkdown: string;
  defaultPriority: Priority;
  defaultLabels: string[];
  defaultSubtasks: string[];
  builtIn: boolean;
}

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly';

export interface RecurrenceRule {
  taskId: string;
  frequency: RecurrenceFrequency;
  interval: number;
  anchorDay: number | null;
  nextDueDate: string | null;
  lastGeneratedForCompletionAt: number | null;
}

export interface RecurringSpawnResult {
  spawnedFromTaskId: string;
  spawnedTaskId: string;
  spawnedTaskTitle: string;
  nextDueDate: string;
}

export interface BurndownPoint {
  date: string;
  idealRemaining: number;
  actualRemaining: number | null;
}

export interface CycleBurndownReport {
  cycleId: string;
  cycleName: string;
  startDate: string;
  endDate: string;
  totalTasks: number;
  completedTasks: number;
  completionRate: number;
  points: BurndownPoint[];
}

export interface ProjectTimeSlice {
  projectId: string;
  projectName: string;
  projectKey: string;
  color: string;
  seconds: number;
}

export interface LabelTimeSlice {
  labelId: string;
  labelName: string;
  color: string;
  seconds: number;
}

export interface TimeAnalyticsReport {
  rangeDays: number;
  totalSeconds: number;
  pomodoroSessions: number;
  completedThisWeek: number;
  byProject: ProjectTimeSlice[];
  byLabel: LabelTimeSlice[];
}

export interface HeatmapDay {
  date: string;
  tasksCompleted: number;
  minutesLogged: number;
  level: number;
}

export interface ActivityHeatmapReport {
  days: HeatmapDay[];
  currentStreak: number;
  longestStreak: number;
  totalCompleted: number;
  totalMinutes: number;
}

export interface InsightsBundle {
  timeReport: TimeAnalyticsReport;
  heatmap: ActivityHeatmapReport;
  burndown: CycleBurndownReport | null;
}

export interface UpdaterConfigStatus {
  currentVersion: string;
  configured: boolean;
  endpoint: string;
}

export type ExternalImportFormat =
  | 'auto'
  | 'trello-json'
  | 'generic-csv'
  | 'jira-csv'
  | 'linear-csv'
  | 'github-json';

export interface ExternalImportPreviewRow {
  title: string;
  status: string;
  priority: string;
  kind: string;
  dueDate: string | null;
  labels: string[];
}

export interface ExternalImportPreview {
  detectedFormat: string;
  totalItems: number;
  skippedRows: number;
  laneCount: number;
  subtaskCount: number;
  uniqueLabels: string[];
  statusCounts: Record<string, number>;
  previewRows: ExternalImportPreviewRow[];
  warnings: string[];
}

export interface ExternalImportResult {
  projectId: string;
  projectName: string;
  importedCount: number;
  subtaskCount: number;
  createdLanes: number;
  skippedRows: number;
  createdLabels: number;
  detectedFormat: string;
}

export interface AppSettings {
  version: number;
  onboardingCompleted: boolean;
  hasSeenQuickGuide: boolean;
  lastSeenVersion: string;
  locale: 'en' | 'vi';
  designSystem: DesignSystem;
  colorMode: ColorMode;
  profile: UserProfileSettings;
  accent: AccentSettings;
  wallpaper: WallpaperSettings;
  liquidGlass: LiquidGlassSettings;
  tray: TraySettings;
  quickCapture: QuickCaptureSettings;
  notifications: NotificationSettings;
  updater: UpdaterSettings;
  localAi: LocalAiSettings;
  widget: WidgetSettings;
  deepWork?: DeepWorkSettings;
}

export interface SampleDataStatus {
  hasSampleData: boolean;
  sampleProjectCount: number;
  sampleTaskCount: number;
}

export interface ClearSampleDataResult {
  deletedTasks: number;
  deletedProjects: number;
  preservedModifiedTasks: number;
  preservedProjects: string[];
}

export interface LoadedSettings {
  exists: boolean;
  settings: AppSettings;
}

export interface WallpaperImportResult {
  filename: string;
  path: string;
  dataUrl: string;
}

export interface AutostartStatus {
  supported: boolean;
  enabled: boolean;
  exePath: string;
}

// ── v0.1.5 Stage 1: Spatial Dependency Graph ────────────────────────────────

export interface NodePosition {
  x: number;
  y: number;
}

export interface GraphNode {
  id: string;
  key: string;
  title: string;
  status: TaskStatus;
  priority: Priority;
  laneId: string;
  dueDate: string | null;
  x: number | null;
  y: number | null;
  isBlocked: boolean;
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  kind: 'blocks' | 'relates' | string;
}

export interface ProjectGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface CriticalPathResult {
  nodeIds: string[];
  edgeIds: string[];
  length: number;
}

// ── v0.1.5 Stage 2: Local Workflow Automations ──────────────────────────────

export type AutomationTrigger =
  | { kind: 'all_subtasks_done' }
  | { kind: 'task_moved_to_lane'; laneId?: string | null; status?: TaskStatus | null }
  | { kind: 'task_created_in_lane'; laneId?: string | null; status?: TaskStatus | null }
  | { kind: 'priority_or_label_changed'; priority?: Priority | null; labelId?: string | null }
  | { kind: 'git_branch_checked_out'; branchPattern?: string | null }
  | { kind: 'git_commit_mentioned'; branchPattern?: string | null }
  | { kind: 'git_branch_merged'; targetBranch?: string | null };

export interface CliHookSpec {
  program: string;
  args: string[];
  cwd?: string | null;
  timeoutSecs?: number;
}

export type WebhookPreset = 'telegram' | 'discord' | 'slack' | 'custom_json';

export type AutomationAction =
  | { kind: 'move_to_lane'; targetLaneId?: string | null; targetStatus?: TaskStatus | null }
  | { kind: 'stop_active_timer' }
  | { kind: 'assign_active_cycle' }
  | { kind: 'set_priority'; priority: Priority }
  | { kind: 'add_label'; labelId: string }
  | { kind: 'send_notification'; message: string }
  | { kind: 'append_task_log'; template: string }
  | { kind: 'run_cli_hook'; program: string; args: string[]; cwd?: string | null; timeoutSecs?: number }
  | {
      kind: 'send_webhook';
      preset: WebhookPreset;
      secretId: string;
      chatId?: string | null;
      messageTemplate: string;
      customJsonTemplate?: string | null;
    };

export interface AutomationRule {
  id: string;
  name: string;
  enabled: boolean;
  projectId?: string | null;
  trigger: AutomationTrigger;
  action: AutomationAction;
  lastRunAt?: number | null;
  runCount?: number;
}

export interface AutomationLogEntry {
  id: string;
  ruleId: string;
  ruleName: string;
  taskId: string;
  taskTitle: string;
  actionSummary: string;
  executedAt: number;
  depth: number;
  status: string;
  error?: string | null;
  outputLog?: string | null;
}

export type AutomationUndoHint =
  | { kind: 'move_to_lane'; taskId: string; laneId: string }
  | { kind: 'set_priority'; taskId: string; priority: Priority };

export interface AutomationExecutedEvent {
  ruleId: string;
  ruleName: string;
  taskId: string;
  taskTitle: string;
  actionSummary: string;
  undoAction?: AutomationUndoHint | null;
}

// ── v0.1.5 Stage 3: Time-Blocking Timeline ──────────────────────────────────

export interface TimeBlock {
  id: string;
  taskId: string;
  date: string;
  startMinute: number;
  durationMinutes: number;
}

export interface DailyPlannedVsActual {
  date: string;
  plannedMinutes: number;
  actualMinutes: number;
}

export interface PlannedVsActualSummary {
  startDate: string;
  endDate: string;
  plannedMinutes: number;
  actualMinutes: number;
  blockCount: number;
  byDate: DailyPlannedVsActual[];
}

// ── v0.1.5 Stage 4: Zero-Server Sync ────────────────────────────────────────

export interface SyncPeerInfo {
  deviceId: string;
  lastSeenAt: number;
  encrypted: boolean;
  lineCount: number;
}

export interface SyncLogEntry {
  at: number;
  status: string;
  message: string;
}

export interface SyncStatusDto {
  enabled: boolean;
  folderPath: string | null;
  e2eEnabled: boolean;
  hasPassphrase: boolean;
  deviceId: string;
  lastSyncedAt: number | null;
  lastError: string | null;
  peers: SyncPeerInfo[];
  logs: SyncLogEntry[];
}

export interface SyncRunSummary {
  pushedLines: number;
  appliedLines: number;
  skippedLines: number;
  olderLines: number;
  refusedLines: number;
  peersSeen: number;
  errors: string[];
  feedFile: string | null;
}

// ── v0.1.5 Stage 5: Floating Desktop Widget ─────────────────────────────────

export interface WidgetSettings {
  openOnStartup: boolean;
  alwaysOnTop: boolean;
  opacityPercent: number;
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  shortcutEnabled: boolean;
  shortcut: string;
}

export interface WidgetStatusDto {
  visible: boolean;
  alwaysOnTop: boolean;
  opacityPercent: number;
}

export interface StateChangedPayload {
  source: string;
  reason: string;
  dataVersion: number;
  timestamp: number;
}

export interface FocusSyncPayload {
  source: string;
  taskId: string | null;
  phase: 'work' | 'break';
  status: 'idle' | 'running' | 'paused' | 'completed';
  remainingSeconds: number;
  workMinutes: number;
  breakMinutes: number;
  timestamp: number;
}

// ── v0.1.7 Stage 1: Saved Views & Spotlight Search ──────────────────────────

export type SavedViewDuePreset = 'all' | 'today' | 'overdue' | 'next_7_days' | 'none';

// ── v0.1.9: Ferro Companion (Desktop Pet) ───────────────────────────────────

export type CompanionSkin = 'orb' | 'bot' | 'cat';
export type CompanionPersona = 'zen' | 'friendly' | 'coach';
export type CompanionCorner = 'tl' | 'tr' | 'bl' | 'br';
export type CompanionDesktopMode = 'pet' | 'widget' | 'both';
export type CompanionTimerDisplay = 'remaining' | 'elapsed';
export type PetState =
  | 'normal'
  | 'focus'
  | 'break'
  | 'overdue'
  | 'celebrate'
  | 'mcp'
  | 'sleep'
  | 'ghost';

export interface CompanionPrefs {
  enabled: boolean;
  skin: CompanionSkin;
  persona: CompanionPersona;
  autoPopOnFocus: boolean;
  ghostMode: boolean;
  ghostShortcut: string;
  sleepMode: boolean;
  localAiBriefing: boolean;
  corner: CompanionCorner;
  lastPosition: [number, number] | null;
  desktopMode: CompanionDesktopMode;
  timerDisplay: CompanionTimerDisplay;
}

export interface CompanionStatusDto {
  visible: boolean;
  ready: boolean;
  ghostMode: boolean;
  sleepMode: boolean;
  corner: CompanionCorner;
  ghostShortcutStatus: ShortcutStatus;
}

export type TimerSyncReason =
  | 'start'
  | 'pause'
  | 'resume'
  | 'plus5'
  | 'reset'
  | 'done'
  | 'break_start'
  | 'break_done'
  | 'sync';

export interface TimerSyncPayload {
  source: string;
  reason: TimerSyncReason;
  taskId: string | null;
  taskTitle: string | null;
  phase: 'work' | 'break';
  status: 'idle' | 'running' | 'paused' | 'completed';
  remainingSeconds: number;
  elapsedWorkSeconds: number;
  workMinutes: number;
  breakMinutes: number;
  startedAtMs: number | null;
  timestamp: number;
}

export interface CompanionBriefingRequest {
  persona: CompanionPersona;
  locale: 'en' | 'vi';
  overdueCount: number;
  dueTodayCount: number;
  topTasks: string[];
  useLocalAi: boolean;
}

export interface CompanionBriefingResponse {
  message: string;
  source: 'local_ai' | 'offline' | 'fallback';
  error: string | null;
}

export interface CompanionNudgeEvent {
  title: string;
  body: string;
  kind: 'timer' | 'overdue' | string;
}

export interface SavedViewFilters {
  search: string;
  priority: Priority | 'all';
  labelId: string;
  moduleId: string;
  cycleId: string;
  agent: 'all' | 'claimed' | 'blocked';
  duePreset: SavedViewDuePreset;
}

export interface SavedView {
  id: string;
  name: string;
  icon: string;
  projectId: string | null;
  layout: BoardLayout | null;
  filters: SavedViewFilters;
  createdAt: number;
  updatedAt: number;
}

export type SpotlightMatchField =
  | 'key'
  | 'title'
  | 'subtask'
  | 'label'
  | 'notes'
  | 'attachment'
  | 'history';

export interface SpotlightTaskHit {
  task: TaskItem;
  projectKey: string;
  projectName: string;
  matchField: SpotlightMatchField;
  matchSnippet: string;
  score: number;
  labels: string[];
  subtaskTotal: number;
  subtaskDone: number;
  attachmentNames: string[];
}

export interface SpotlightHistoryHit {
  taskId: string;
  taskKey: string;
  taskTitle: string;
  projectId: string;
  field: string;
  oldValue: string;
  newValue: string;
  actor: string;
  at: number;
  seq: number;
}

export interface SpotlightSearchResponse {
  tasks: SpotlightTaskHit[];
  projects: Project[];
  history: SpotlightHistoryHit[];
}

export type SplitPaneView =
  | 'time-block'
  | 'calendar'
  | 'board'
  | 'cycles'
  | 'graph'
  | 'insights';

export interface OriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

// ── v1.1.0 Types: Custom Fields, Gantt Cascade, Git Live-Binding, Telemetry & Deep Work ──

export type CustomFieldType =
  | 'number'
  | 'currency'
  | 'select'
  | 'multi_select'
  | 'date_range'
  | 'url'
  | 'checkbox'
  | 'progress';

export interface CustomFieldDef {
  id: string;
  projectId: string;
  name: string;
  fieldType: CustomFieldType;
  optionsJson: string;
  position: number;
  showOnCard: boolean;
  createdAt: number;
}

export interface CustomFieldValue {
  taskId: string;
  fieldId: string;
  valueText: string | null;
  valueNum: number | null;
  valueJson: string | null;
  updatedAt: number;
}

export interface TaskSchedule {
  taskId: string;
  startDate: string | null;
  endDate: string | null;
  updatedAt: number;
}

export interface GanttEdgeDto {
  id: string;
  sourceId: string;
  targetId: string;
}

export interface ProjectGanttData {
  tasks: TaskItem[];
  schedules: TaskSchedule[];
  blocksEdges: GanttEdgeDto[];
  customFieldDefs: CustomFieldDef[];
  customFieldValues: Record<string, CustomFieldValue[]>;
}

export interface CascadeShift {
  taskId: string;
  beforeStart: string | null;
  beforeDue: string | null;
  afterStart: string;
  afterDue: string;
  shiftDays: number;
}

export interface CascadePreview {
  rootTaskId: string;
  cycleDetected: boolean;
  cycleNodes: string[];
  shifts: CascadeShift[];
  totalShiftDays: number;
}

export interface CascadeApplyItem {
  taskId: string;
  startDate: string | null;
  dueDate: string | null;
}

export interface GitLinkConfig {
  projectId: string;
  repoPath: string;
  autoScan: boolean;
  branchPrefix: string;
}

export interface LocalGitCommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface DirtyTreeStatus {
  isDirty: boolean;
  changedCount: number;
  sampleFiles: string[];
}

export interface TaskGitActivity {
  repoPath: string | null;
  currentBranch: string | null;
  matchingBranches: string[];
  commits: LocalGitCommitSummary[];
  dirtyStatus: DirtyTreeStatus;
  suggestedBranch: string;
}

export interface BranchCreateResult {
  created: boolean;
  branchName: string;
  dirtyWarning: DirtyTreeStatus | null;
  message: string;
}

export interface AgentTelemetryEntry {
  id: string;
  agentName: string;
  taskId: string;
  status: 'running' | 'waiting' | 'done';
  currentStep: string;
  startedAt: number;
  updatedAt: number;
}

export interface AppCategoryUsage {
  appName: string;
  category: 'work' | 'distraction' | 'neutral' | string;
  durationSecs: number;
}

export interface FocusTelemetrySummary {
  totalSecs: number;
  workSecs: number;
  distractionSecs: number;
  neutralSecs: number;
  deepWorkRatio: number;
  topApps: AppCategoryUsage[];
}

export type FerroDomainEvent =
  | { type: 'taskUpdated'; taskId: string; fields: string[] }
  | { type: 'gitHeadChanged'; projectId: string; branch: string }
  | { type: 'gitCommitDetected'; projectId: string; taskCode: string; sha: string; message: string }
  | { type: 'agentRunStateChanged'; agentId: string; taskId: string; status: string; stepSummary: string }
  | { type: 'focusSessionChanged'; active: boolean; taskId: string | null }
  | { type: 'vaultSwitched'; vaultId: string }
  | { type: 'docSaved'; vaultId: string; projectId: string; docPath: string; headingCount: number }
  | { type: 'docTaskExtracted'; vaultId: string; projectId: string; docPath: string; taskId: string; taskCode: string }
  | { type: 'canvasUpdated'; vaultId: string; projectId: string; itemCount: number; edgeCount: number }
  | { type: 'petSay'; vaultId: string; message: string; mood: string; taskCodes: string[]; source: string }
  | { type: 'petAsk'; askId: string; vaultId: string; question: string; choices: string[]; timeoutSecs: number; agentName: string }
  | { type: 'petAskResolved'; askId: string; status: string }
  | { type: 'petStatusChanged'; vaultId: string; status: string; progressPct: number | null; label: string }
  | { type: 'agentRunUpdated'; vaultId: string; runId: string; taskId: string | null; status: string }
  | { type: 'focusControlRequested'; action: string; taskId: string | null; minutes: number | null };

export interface VaultInfo {
  id: string;
  name: string;
  icon: string;
  accentColor: string;
  rootDir: string;
  dbPath: string;
  attachmentsDir: string;
  backupsDir: string;
  lastOpenedAt: number;
  isActive: boolean;
  projectCount: number;
  openTaskCount: number;
  syncEnabled: boolean;
  exists: boolean;
}

export interface VaultSwitchedPayload {
  vaultId: string;
  name: string;
  icon: string;
  accentColor: string;
  dbPath: string;
}

export type AmbientScene = 'off' | 'brown' | 'pink' | 'rain' | 'cafe';

export interface DeepWorkSettings {
  contextTrackingEnabled: boolean;
  osFocusAssistEnabled: boolean;
  workApps: string[];
  distractionApps: string[];
  dropShelfEnabled: boolean;
  dropShelfShortcut: string;
  ambientScene: AmbientScene;
  ambientVolume: number;
}

// ── v1.4.0 Types: LAN Sync Hub, QR Pairing & Diagnostics ─────────────────────

export interface LanSyncStatusDto {
  running: boolean;
  port: number;
  urls: string[];
  tlsFingerprint: string;
  tlsFpShort: string;
  mdnsActive: boolean;
  hubDeviceId: string;
  hubName: string;
  connectedCount: number;
  pairedCount: number;
  lastSyncAt: number | null;
}

export interface LanInterfaceInfo {
  name: string;
  ip: string;
  isPreferredLan: boolean;
}

export interface LanDiagnosticsDto {
  running: boolean;
  port: number;
  realLanIps: LanInterfaceInfo[];
  filteredVirtualAdapters: string[];
  mdnsActive: boolean;
  mdnsService: string;
  tlsFingerprint: string;
  tlsFpShort: string;
  networkProfile: string;
  firewallRulePresent: boolean;
  firewallFixCommand: string;
  warnings: string[];
}

export interface PairingSessionDto {
  sessionId: string;
  svg: string;
  payloadJson: string;
  urls: string[];
  port: number;
  certFp: string;
  expiresAtMs: number;
  ttlSecs: number;
  allowedVaultIds: string[];
}

export interface PairedDeviceDto {
  deviceId: string;
  deviceName: string;
  deviceType: string;
  allowedVaultIds: string[];
  lastSeenAt: number;
  lastSyncHlc: string;
  revoked: boolean;
  online: boolean;
}

export interface LanSyncActivityEvent {
  kind: string;
  deviceId: string | null;
  deviceName: string | null;
  vaultId: string | null;
  appliedCount: number;
  connectedCount: number;
  at: number;
}
