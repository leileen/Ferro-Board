import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  FileJson,
  FileSpreadsheet,
  Upload,
} from 'lucide-react';

import { Badge, Button, Dialog, Input } from '@/design-system/primitives';
import { useT, type TranslationKey } from '@/i18n';
import * as api from '@/lib/tauri';
import type {
  ExternalImportFormat,
  ExternalImportPreview,
  ExternalImportResult,
} from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useUndoStore } from '@/stores/useUndoStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const FORMAT_OPTIONS: {
  id: ExternalImportFormat;
  titleKey: TranslationKey;
  hintKey: TranslationKey;
  icon: typeof FileSpreadsheet;
  extensions: string[];
}[] = [
  {
    id: 'trello-json',
    titleKey: 'importWizard.format.trello-json',
    hintKey: 'importWizard.format.trello-json.hint',
    icon: FileJson,
    extensions: ['json'],
  },
  {
    id: 'generic-csv',
    titleKey: 'importWizard.format.generic-csv',
    hintKey: 'importWizard.format.generic-csv.hint',
    icon: FileSpreadsheet,
    extensions: ['csv'],
  },
  {
    id: 'jira-csv',
    titleKey: 'importWizard.format.jira-csv',
    hintKey: 'importWizard.format.jira-csv.hint',
    icon: FileSpreadsheet,
    extensions: ['csv'],
  },
  {
    id: 'linear-csv',
    titleKey: 'importWizard.format.linear-csv',
    hintKey: 'importWizard.format.linear-csv.hint',
    icon: FileSpreadsheet,
    extensions: ['csv'],
  },
  {
    id: 'github-json',
    titleKey: 'importWizard.format.github-json',
    hintKey: 'importWizard.format.github-json.hint',
    icon: FileJson,
    extensions: ['json'],
  },
];

export function ImportWizardDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const projects = useWorkspaceStore((s) => s.projects);
  const activeProjectId = useWorkspaceStore((s) => s.activeProjectId);
  const refreshActiveProject = useWorkspaceStore((s) => s.refreshActiveProject);
  const selectProject = useWorkspaceStore((s) => s.selectProject);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);

  const isOpen = activeOverlay?.kind === 'import-wizard';

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [format, setFormat] = useState<ExternalImportFormat>('jira-csv');
  const [sourcePath, setSourcePath] = useState<string | null>(null);
  const [rawContent, setRawContent] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [preview, setPreview] = useState<ExternalImportPreview | null>(null);
  const [targetMode, setTargetMode] = useState<'existing' | 'new'>('existing');
  const [targetProjectId, setTargetProjectId] = useState<string>('');
  const [newProjectName, setNewProjectName] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExternalImportResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setSourcePath(null);
    setRawContent(null);
    setFileName(null);
    setPreview(null);
    setError(null);
    setResult(null);
    setBusy(false);
    setTargetMode(projects.length > 0 ? 'existing' : 'new');
    setTargetProjectId(activeProjectId ?? projects[0]?.id ?? '');
    setNewProjectName('');
  }, [isOpen, activeProjectId, projects]);

  const handleBrowseFile = async () => {
    setError(null);
    const selected = await api.pickFile([
      { name: 'Jira / Linear CSV & GitHub JSON', extensions: ['csv', 'json'] },
    ]);
    if (!selected) return;
    setSourcePath(selected);
    setRawContent(null);
    const parts = selected.split(/[/\\]/);
    setFileName(parts[parts.length - 1] ?? selected);
    if (selected.toLowerCase().endsWith('.json')) {
      setFormat('github-json');
    }
  };

  const handleDropFile = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    setError(null);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setRawContent(text);
      setSourcePath(null);
      setFileName(file.name);
      if (file.name.toLowerCase().endsWith('.json')) {
        setFormat('github-json');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadPreview = async () => {
    if (!sourcePath && !rawContent) return;
    setBusy(true);
    setError(null);
    try {
      const data = await api.previewExternalImport({
        sourcePath,
        rawContent,
        format,
      });
      setPreview(data);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteImport = async () => {
    if (targetMode === 'new' && !newProjectName.trim()) {
      setError(t('importWizard.newProjectPlaceholder'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      useUndoStore.getState().clear();
      const res = await api.executeExternalImport({
        targetProjectId: targetMode === 'existing' ? targetProjectId : null,
        newProjectName: targetMode === 'new' ? newProjectName.trim() : null,
        sourcePath,
        rawContent,
        format,
      });
      setResult(res);
      await refreshActiveProject();
      await selectProject(res.projectId);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenBoard = () => {
    setActiveView('board');
    closeOverlay();
  };

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={t('importWizard.title')}
      maxWidth="46rem"
    >
      <div className="flex flex-col gap-4">
        {/* Step Indicator */}
        <div className="flex items-center gap-2">
          {(
            [
              [1, 'importWizard.step1'],
              [2, 'importWizard.step2'],
              [3, 'importWizard.step3'],
            ] as const
          ).map(([num, key]) => {
            const active = step === num;
            const done = step > num;
            return (
              <div
                key={num}
                className="flex flex-1 items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium"
                style={{
                  background: active
                    ? 'var(--fb-primary-container)'
                    : 'var(--fb-surface-container)',
                  color: active
                    ? 'var(--fb-on-primary-container)'
                    : done
                      ? 'var(--fb-success)'
                      : 'var(--fb-on-surface-variant)',
                }}
              >
                <span className="tabular-nums font-bold">{num}.</span>
                <span className="truncate">{t(key)}</span>
              </div>
            );
          })}
        </div>

        {error ? (
          <div
            role="alert"
            className="px-3 py-2 text-xs"
            style={{
              background: 'var(--fb-error-container)',
              color: 'var(--fb-on-error-container)',
              borderRadius: 'var(--fb-radius-input)',
            }}
          >
            {error}
          </div>
        ) : null}

        {/* STEP 1: Source & File */}
        {step === 1 ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <span
                className="text-xs font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {t('importWizard.selectSource')}
              </span>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {FORMAT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = format === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFormat(opt.id)}
                      className="fb-btn flex cursor-pointer flex-col items-start gap-1.5 p-3 text-left"
                      style={{
                        background: active
                          ? 'var(--fb-primary-container)'
                          : 'var(--fb-surface-container)',
                        color: active
                          ? 'var(--fb-on-primary-container)'
                          : 'var(--fb-on-surface)',
                        border: active
                          ? '1.5px solid var(--fb-primary)'
                          : '1px solid var(--fb-outline-variant)',
                        borderRadius: 'var(--fb-radius-card)',
                      }}
                    >
                      <Icon size={18} />
                      <span className="text-xs font-semibold">
                        {t(opt.titleKey)}
                      </span>
                      <span
                        className="text-[11px] leading-snug"
                        style={{
                          color: active
                            ? 'var(--fb-on-primary-container)'
                            : 'var(--fb-on-surface-variant)',
                          opacity: active ? 0.9 : 1,
                        }}
                      >
                        {t(opt.hintKey)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => void handleDropFile(e)}
              className="flex flex-col items-center justify-center gap-3 p-8 text-center transition-colors"
              style={{
                background: isDragging
                  ? 'var(--fb-primary-container)'
                  : 'var(--fb-surface-container)',
                border: `1.5px dashed ${
                  isDragging ? 'var(--fb-primary)' : 'var(--fb-outline)'
                }`,
                borderRadius: 'var(--fb-radius-card)',
              }}
            >
              <Upload
                size={24}
                style={{ color: 'var(--fb-on-surface-variant)' }}
              />
              <p
                className="m-0 max-w-md text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {fileName
                  ? t('importWizard.selectedFile', { name: fileName })
                  : t('importWizard.dropHint')}
              </p>
              <Button
                variant="tonal"
                size="sm"
                onClick={() => void handleBrowseFile()}
              >
                {t('importWizard.browseFile')}
              </Button>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={closeOverlay}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                disabled={(!sourcePath && !rawContent) || busy}
                onClick={() => void handleLoadPreview()}
              >
                {t('importWizard.nextPreview')}
                <ArrowRight size={14} />
              </Button>
            </div>
          </div>
        ) : null}

        {/* STEP 2: Preview & Target */}
        {step === 2 && preview ? (
          <div className="flex flex-col gap-4">
            {/* Stats */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <div
                className="p-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('importWizard.statsTasks')}
                </div>
                <div className="tabular-nums text-lg font-bold">
                  {preview.totalItems}
                </div>
              </div>
              <div
                className="p-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('importWizard.statsLanes')}
                </div>
                <div className="tabular-nums text-lg font-bold">
                  {preview.laneCount}
                </div>
              </div>
              <div
                className="p-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('importWizard.statsSubtasks')}
                </div>
                <div className="tabular-nums text-lg font-bold">
                  {preview.subtaskCount}
                </div>
              </div>
              <div
                className="p-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('importWizard.statsSkipped')}
                </div>
                <div className="tabular-nums text-lg font-bold">
                  {preview.skippedRows}
                </div>
              </div>
              <div
                className="p-3"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <div className="text-[11px]" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  {t('importWizard.statsFormat')}
                </div>
                <Badge variant="accent" className="mt-1">
                  {preview.detectedFormat}
                </Badge>
              </div>
            </div>

            {preview.warnings.length > 0 ? (
              <div
                className="max-h-20 overflow-y-auto rounded-[var(--fb-radius-input)] px-3 py-2 text-[11px]"
                style={{
                  background: 'var(--fb-warning-container)',
                  color: 'var(--fb-on-warning-container)',
                }}
              >
                {preview.warnings.slice(0, 5).map((w, i) => (
                  <div key={i}>{w}</div>
                ))}
              </div>
            ) : null}

            {/* Destination */}
            <div className="flex flex-col gap-2">
              <span
                className="text-xs font-semibold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {t('importWizard.targetLabel')}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={targetMode === 'existing' ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={projects.length === 0}
                  onClick={() => setTargetMode('existing')}
                >
                  {t('importWizard.targetExisting')}
                </Button>
                <Button
                  variant={targetMode === 'new' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setTargetMode('new')}
                >
                  {t('importWizard.targetNew')}
                </Button>
              </div>

              {targetMode === 'existing' ? (
                <select
                  value={targetProjectId}
                  onChange={(e) => setTargetProjectId(e.target.value)}
                  className="fb-input h-9 max-w-sm px-3 text-xs"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.key})
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  placeholder={t('importWizard.newProjectPlaceholder')}
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                />
              )}
            </div>

            {/* Preview Table */}
            <div className="flex flex-col gap-1.5">
              <span
                className="text-[11px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('importWizard.previewCaption', {
                  shown: preview.previewRows.length,
                  total: preview.totalItems,
                })}
              </span>
              <div
                className="max-h-52 overflow-auto"
                style={{
                  background: 'var(--fb-surface-container)',
                  borderRadius: 'var(--fb-radius-input)',
                }}
              >
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr
                      style={{
                        borderBottom: '1px solid var(--fb-outline-variant)',
                        color: 'var(--fb-on-surface-variant)',
                      }}
                    >
                      <th className="px-3 py-2 font-semibold">{t('importWizard.colTitle')}</th>
                      <th className="px-2 py-2 font-semibold">{t('importWizard.colStatus')}</th>
                      <th className="px-2 py-2 font-semibold">{t('importWizard.colPriority')}</th>
                      <th className="px-2 py-2 font-semibold">{t('importWizard.colLabels')}</th>
                      <th className="px-2 py-2 font-semibold">{t('importWizard.colDue')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.previewRows.map((row, idx) => (
                      <tr
                        key={`${row.title}-${idx}`}
                        style={{
                          borderTop:
                            idx > 0
                              ? '1px solid var(--fb-divider-color, var(--fb-outline-variant))'
                              : 'none',
                        }}
                      >
                        <td className="max-w-[14rem] truncate px-3 py-2 font-medium">
                          {row.title}
                        </td>
                        <td className="px-2 py-2">
                          <Badge variant="outline">{row.status}</Badge>
                        </td>
                        <td className="px-2 py-2">{row.priority}</td>
                        <td className="max-w-[10rem] truncate px-2 py-2">
                          {row.labels.join(', ') || '—'}
                        </td>
                        <td className="tabular-nums px-2 py-2">
                          {row.dueDate ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <Button variant="ghost" onClick={() => setStep(1)}>
                <ArrowLeft size={14} />
                {t('importWizard.back')}
              </Button>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() => void handleExecuteImport()}
              >
                {busy
                  ? t('importWizard.importing')
                  : t('importWizard.startImport', { count: preview.totalItems })}
              </Button>
            </div>
          </div>
        ) : null}

        {/* STEP 3: Summary */}
        {step === 3 && result ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-full"
              style={{
                background: 'var(--fb-success-container)',
                color: 'var(--fb-on-success-container)',
              }}
            >
              <CheckCircle2 size={26} />
            </div>
            <div>
              <h3
                className="m-0 text-base font-bold"
                style={{ color: 'var(--fb-on-surface)' }}
              >
                {t('importWizard.doneTitle')}
              </h3>
              <p
                className="m-0 mt-1 text-xs"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('importWizard.doneSummary', {
                  count: result.importedCount,
                  project: result.projectName,
                  labels: result.createdLabels,
                  skipped: result.skippedRows,
                })}
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <Button variant="ghost" onClick={closeOverlay}>
                {t('common.close')}
              </Button>
              <Button variant="primary" onClick={handleOpenBoard}>
                {t('importWizard.openBoard')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
