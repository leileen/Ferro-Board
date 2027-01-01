import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, FileText, FolderKanban, Kanban, X, Zap } from 'lucide-react';

import { FerroLogo } from '@/components/FerroLogo';
import { SmartTaskInput } from '@/components/SmartTaskInput';
import { ThemeProvider } from '@/design-system/ThemeProvider';
import { Badge, Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { addDaysIso, todayIso } from '@/lib/format';
import type { SmartTaskParseResult } from '@/lib/smartTaskParser';
import * as api from '@/lib/tauri';
import type { Lane, Priority, Project, TaskLabel, TaskTemplate } from '@/lib/types';
import { useSettingsStore } from '@/stores/useSettingsStore';

const LAST_PROJECT_KEY = 'ferro-board.quick-capture.last-project';
const PRIORITIES: Priority[] = ['none', 'low', 'medium', 'high', 'urgent'];

export function QuickCaptureApp() {
  const t = useT();
  const hydrateSettings = useSettingsStore((s) => s.hydrate);
  const applyExternalSettings = useSettingsStore(
    (s) => s.applyExternalSettings,
  );

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [lanes, setLanes] = useState<Lane[]>([]);
  const [labels, setLabels] = useState<TaskLabel[]>([]);
  const [selectedLaneId, setSelectedLaneId] = useState('');
  const [title, setTitle] = useState('');
  const [parsed, setParsed] = useState<SmartTaskParseResult | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [priority, setPriority] = useState<Priority>('none');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [openPicker, setOpenPicker] = useState<'project' | 'lane' | 'template' | null>(null);
  const [templates, setTemplates] = useState<TaskTemplate[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );
  const activeLane = useMemo(
    () => lanes.find((l) => l.id === selectedLaneId) ?? lanes[0] ?? null,
    [lanes, selectedLaneId],
  );

  const loadLanesForProject = useCallback(async (projectId: string) => {
    if (!projectId) {
      setLanes([]);
      setLabels([]);
      setSelectedLaneId('');
      return;
    }
    try {
      const [nextLanes, nextLabels] = await Promise.all([
        api.listLanes(projectId),
        api.listLabels(projectId),
      ]);
      setLanes(nextLanes);
      setLabels(nextLabels);
      setSelectedLaneId(nextLanes[0]?.id ?? '');
    } catch {
      setLanes([]);
      setLabels([]);
      setSelectedLaneId('');
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const list = await api.listProjects(false);
      setProjects(list);
      const savedId =
        typeof window !== 'undefined'
          ? window.localStorage.getItem(LAST_PROJECT_KEY)
          : null;
      const chosen =
        (savedId && list.find((p) => p.id === savedId)?.id) ||
        list[0]?.id ||
        '';
      setSelectedProjectId(chosen);
      await loadLanesForProject(chosen);
      const tpls = await api.listTaskTemplates();
      setTemplates(tpls);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoaded(true);
    }
  }, [loadLanesForProject]);

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-window', 'quick-capture');
    void hydrateSettings();
    void loadProjects().then(() => focusInput());

    let unlistenOpened: (() => void) | undefined;
    let unlistenSettings: (() => void) | undefined;
    let unlistenState: (() => void) | undefined;
    let unlistenVault: (() => void) | undefined;

    void api
      .onVaultSwitched(() => {
        setProjects([]);
        setLanes([]);
        setLabels([]);
        setSelectedProjectId('');
        setSelectedLaneId('');
        void loadProjects();
      })
      .then((fn) => {
        unlistenVault = fn;
      });

    void api
      .onQuickCaptureOpened(() => {
        setError(null);
        setOpenPicker(null);
        void loadProjects();
        focusInput();
      })
      .then((fn) => {
        unlistenOpened = fn;
      });

    void api
      .onStateChanged(() => {
        void loadProjects();
      })
      .then((fn) => {
        unlistenState = fn;
      });

    const onWindowFocus = () => {
      void loadProjects();
    };
    window.addEventListener('focus', onWindowFocus);

    void api
      .onSettingsChanged((nextSettings) => {
        applyExternalSettings(nextSettings);
      })
      .then((fn) => {
        unlistenSettings = fn;
      });

    return () => {
      unlistenOpened?.();
      unlistenSettings?.();
      unlistenState?.();
      unlistenVault?.();
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [applyExternalSettings, focusInput, hydrateSettings, loadProjects]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (openPicker) {
          setOpenPicker(null);
        } else {
          void api.hideQuickCapture();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openPicker]);

  const handleSelectProject = (projectId: string) => {
    setSelectedProjectId(projectId);
    setOpenPicker(null);
    try {
      window.localStorage.setItem(LAST_PROJECT_KEY, projectId);
    } catch {
      // ignore storage errors
    }
    void loadLanesForProject(projectId);
    focusInput();
  };

  const handleSelectLane = (laneId: string) => {
    setSelectedLaneId(laneId);
    setOpenPicker(null);
    focusInput();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const rawTrimmed = title.trim();
    const cleanTitle = parsed?.cleanTitle || rawTrimmed;
    const targetProjectId = parsed?.projectId || selectedProjectId;
    let laneId = selectedLaneId || lanes[0]?.id;
    if (!rawTrimmed || !laneId || submitting) return;

    const finalPriority = priority !== 'none' ? priority : (parsed?.priority ?? 'none');
    const finalDueDate = dueDate.trim() || parsed?.dueDate || null;
    const finalLabelIds = parsed?.labelIds ?? [];

    setSubmitting(true);
    setError(null);
    try {
      if (targetProjectId && targetProjectId !== selectedProjectId) {
        const targetLanes = await api.listLanes(targetProjectId);
        if (targetLanes[0]) laneId = targetLanes[0].id;
      }

      if (selectedTemplateId) {
        const created = await api.createTaskFromTemplate({
          laneId,
          title: cleanTitle,
          templateId: selectedTemplateId,
          dueDate: finalDueDate,
          priorityOverride: finalPriority !== 'none' ? finalPriority : null,
        });
        if (finalLabelIds.length > 0 && created?.id) {
          await api.setTaskLabels(created.id, finalLabelIds);
        }
        await api.hideQuickCapture();
      } else {
        await api.quickCaptureCreateTask(
          laneId,
          cleanTitle,
          finalPriority,
          finalDueDate,
          finalLabelIds.length > 0 ? finalLabelIds : null,
        );
      }
      setTitle('');
      setParsed(null);
      setResetKey((k) => k + 1);
      setPriority('none');
      setDueDate('');
      setSelectedTemplateId('');
      setOpenPicker(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const today = todayIso();
  const tomorrow = addDaysIso(1);
  const nextWeek = addDaysIso(7);

  return (
    <ThemeProvider activeProject={activeProject} applyWindowVibrancy={false}>
      <div className="flex h-full w-full items-center justify-center bg-transparent p-3">
        <div
          className="relative flex h-full w-full flex-col overflow-hidden"
          style={{
            background: 'var(--fb-overlay-bg, var(--fb-surface-container-lowest))',
            borderRadius: 'var(--fb-radius-dialog, 24px)',
            border: '1px solid var(--fb-outline-variant)',
            filter: 'drop-shadow(0 10px 22px rgba(0, 0, 0, 0.28))',
            backdropFilter: 'var(--fb-overlay-blur, none)',
            WebkitBackdropFilter: 'var(--fb-overlay-blur, none)',
          }}
        >
          {/* Draggable header */}
          <div
            className="flex shrink-0 select-none items-center justify-between gap-2 px-4 py-2.5"
            style={{
              borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
            }}
            data-tauri-drag-region
          >
            <div className="flex items-center gap-2" data-tauri-drag-region>
              <FerroLogo size={18} />
              <span
                className="flex items-center gap-1.5 text-xs font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
                data-tauri-drag-region
              >
                <Zap size={12} style={{ color: 'var(--fb-primary)' }} />
                {t('quickCapture.title')}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="tabular-nums text-[10px]">
                Esc
              </Badge>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                aria-label={t('common.close')}
                onClick={() => void api.hideQuickCapture()}
              >
                <X size={13} />
              </Button>
            </div>
          </div>

          {loaded && projects.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <p
                className="m-0 text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('quickCapture.noProjects')}
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  void api.hideQuickCapture();
                  void api.showMainWindow();
                }}
              >
                {t('quickCapture.openApp')}
              </Button>
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="flex min-h-0 flex-1 flex-col gap-3 p-4"
            >
              {/* Auto-focused IME-safe Smart Task Title input */}
              <SmartTaskInput
                inputRef={inputRef}
                autoFocus
                compact
                showHint
                value={title}
                onChange={setTitle}
                onParsedChange={setParsed}
                labels={labels}
                projects={projects}
                resetToken={resetKey}
                placeholder={t('quickCapture.placeholder')}
                className="w-full border-0 bg-transparent px-1 py-1.5 text-base font-medium outline-none focus-visible:outline-none"
                style={{ color: 'var(--fb-on-surface)' }}
                ariaLabel={t('task.title')}
              />

              {/* Inline Project & Lane pickers (no native OS popups that steal focus) */}
              <div className="relative flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setOpenPicker((prev) =>
                        prev === 'project' ? null : 'project',
                      )
                    }
                  >
                    <FolderKanban size={12} />
                    <span className="max-w-[140px] truncate">
                      {activeProject?.name ?? t('quickCapture.project')}
                    </span>
                  </Button>
                  {openPicker === 'project' ? (
                    <div
                      className="absolute top-9 left-0 z-30 flex max-h-40 min-w-[190px] flex-col gap-0.5 overflow-y-auto p-1"
                      style={{
                        background: 'var(--fb-surface-container-lowest)',
                        border: '1px solid var(--fb-outline-variant)',
                        borderRadius: 'var(--fb-radius-input)',
                        boxShadow: 'var(--fb-shadow-elevated, 0 8px 24px rgba(0,0,0,0.22))',
                      }}
                    >
                      {projects.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => handleSelectProject(p.id)}
                          className="fb-btn flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs"
                          style={{
                            background:
                              p.id === selectedProjectId
                                ? 'var(--fb-primary-container)'
                                : 'transparent',
                            color:
                              p.id === selectedProjectId
                                ? 'var(--fb-on-primary-container)'
                                : 'var(--fb-on-surface)',
                            border: 'none',
                            borderRadius: 'var(--fb-radius-badge)',
                          }}
                        >
                          <span className="truncate font-medium">{p.name}</span>
                          <span className="shrink-0 font-mono text-[10px] opacity-70">
                            {p.key}
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="relative">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setOpenPicker((prev) => (prev === 'lane' ? null : 'lane'))
                    }
                  >
                    <Kanban size={12} />
                    <span className="max-w-[140px] truncate">
                      {activeLane?.name ?? t('quickCapture.lane')}
                    </span>
                  </Button>
                  {openPicker === 'lane' ? (
                    <div
                      className="absolute top-9 left-0 z-30 flex max-h-40 min-w-[170px] flex-col gap-0.5 overflow-y-auto p-1"
                      style={{
                        background: 'var(--fb-surface-container-lowest)',
                        border: '1px solid var(--fb-outline-variant)',
                        borderRadius: 'var(--fb-radius-input)',
                        boxShadow: 'var(--fb-shadow-elevated, 0 8px 24px rgba(0,0,0,0.22))',
                      }}
                    >
                      {lanes.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => handleSelectLane(l.id)}
                          className="fb-btn flex w-full cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs"
                          style={{
                            background:
                              l.id === selectedLaneId
                                ? 'var(--fb-primary-container)'
                                : 'transparent',
                            color:
                              l.id === selectedLaneId
                                ? 'var(--fb-on-primary-container)'
                                : 'var(--fb-on-surface)',
                            border: 'none',
                            borderRadius: 'var(--fb-radius-badge)',
                          }}
                        >
                          <span className="truncate font-medium">{l.name}</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {templates.length > 0 ? (
                  <div className="relative">
                    <Button
                      variant={selectedTemplateId ? 'tonal' : 'secondary'}
                      size="sm"
                      onClick={() =>
                        setOpenPicker((prev) =>
                          prev === 'template' ? null : 'template',
                        )
                      }
                    >
                      <FileText size={12} />
                      <span className="max-w-[140px] truncate">
                        {templates.find((tpl) => tpl.id === selectedTemplateId)
                          ?.name ?? t('templates.fromTemplate')}
                      </span>
                    </Button>
                    {openPicker === 'template' ? (
                      <div
                        className="absolute top-9 left-0 z-30 flex max-h-40 min-w-[200px] flex-col gap-0.5 overflow-y-auto p-1"
                        style={{
                          background: 'var(--fb-surface-container-lowest)',
                          border: '1px solid var(--fb-outline-variant)',
                          borderRadius: 'var(--fb-radius-control)',
                          boxShadow: 'var(--fb-elevation-2, 0 8px 24px rgba(0,0,0,0.22))',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTemplateId('');
                            setOpenPicker(null);
                            focusInput();
                          }}
                          className="fb-btn flex w-full cursor-pointer items-center px-2.5 py-1.5 text-left text-xs"
                          style={{
                            background: !selectedTemplateId
                              ? 'var(--fb-primary-container)'
                              : 'transparent',
                            color: !selectedTemplateId
                              ? 'var(--fb-on-primary-container)'
                              : 'var(--fb-on-surface)',
                            border: 'none',
                            borderRadius: 'var(--fb-radius-badge)',
                          }}
                        >
                          {t('templates.none')}
                        </button>
                        {templates.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => {
                              setSelectedTemplateId(tpl.id);
                              setOpenPicker(null);
                              focusInput();
                            }}
                            className="fb-btn flex w-full cursor-pointer items-center px-2.5 py-1.5 text-left text-xs"
                            style={{
                              background:
                                tpl.id === selectedTemplateId
                                  ? 'var(--fb-primary-container)'
                                  : 'transparent',
                              color:
                                tpl.id === selectedTemplateId
                                  ? 'var(--fb-on-primary-container)'
                                  : 'var(--fb-on-surface)',
                              border: 'none',
                              borderRadius: 'var(--fb-radius-badge)',
                            }}
                          >
                            <span className="truncate font-medium">{tpl.name}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Priority pills */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="mr-1 text-[11px]"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('quickCapture.priority')}:
                </span>
                {PRIORITIES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    className="fb-btn cursor-pointer px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      background:
                        priority === p
                          ? 'var(--fb-primary-container)'
                          : 'var(--fb-surface-container-high)',
                      color:
                        priority === p
                          ? 'var(--fb-on-primary-container)'
                          : 'var(--fb-on-surface-variant)',
                      border:
                        priority === p
                          ? '1px solid var(--fb-primary)'
                          : '1px solid transparent',
                      borderRadius: 'var(--fb-radius-badge)',
                    }}
                  >
                    {t(`priority.${p}`)}
                  </button>
                ))}
              </div>

              {/* Due Date chips + inline YYYY-MM-DD */}
              <div className="flex flex-wrap items-center gap-1.5">
                <Calendar
                  size={12}
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                />
                {[
                  { label: t('quickCapture.today'), value: today },
                  { label: t('quickCapture.tomorrow'), value: tomorrow },
                  { label: t('quickCapture.nextWeek'), value: nextWeek },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => setDueDate(chip.value)}
                    className="fb-btn cursor-pointer px-2 py-0.5 text-[11px] font-medium"
                    style={{
                      background:
                        dueDate === chip.value
                          ? 'var(--fb-primary-container)'
                          : 'var(--fb-surface-container-high)',
                      color:
                        dueDate === chip.value
                          ? 'var(--fb-on-primary-container)'
                          : 'var(--fb-on-surface-variant)',
                      border: '1px solid transparent',
                      borderRadius: 'var(--fb-radius-badge)',
                    }}
                  >
                    {chip.label}
                  </button>
                ))}
                <input
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  aria-label={t('quickCapture.dueDate')}
                  className="fb-input h-6 w-32 px-2 font-mono text-[11px]"
                />
                {dueDate ? (
                  <button
                    type="button"
                    onClick={() => setDueDate('')}
                    className="fb-btn cursor-pointer border-0 bg-transparent px-1.5 py-0.5 text-[11px]"
                    style={{ color: 'var(--fb-on-surface-variant)' }}
                  >
                    {t('quickCapture.clearDate')}
                  </button>
                ) : null}
              </div>

              {error ? (
                <p
                  role="alert"
                  className="m-0 text-xs"
                  style={{ color: 'var(--fb-error)' }}
                >
                  {error}
                </p>
              ) : null}

              {/* Footer */}
              <div
                className="mt-auto flex items-center justify-between gap-2 pt-2.5"
                style={{
                  borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))',
                }}
              >
                <span
                  className="text-[11px]"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('quickCapture.hint')}
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  type="submit"
                  disabled={!title.trim() || !activeLane || submitting}
                >
                  {t('quickCapture.submit')}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </ThemeProvider>
  );
}

export default QuickCaptureApp;
