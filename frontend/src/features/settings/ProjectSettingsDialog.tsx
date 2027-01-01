import { useEffect, useState } from 'react';
import { FolderGit2, Plus, Trash2 } from 'lucide-react';

import {
  Button,
  Dialog,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/design-system/primitives';
import { PALETTE_HEX } from '@/design-system/spaceTheme';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { ThemeMode } from '@/lib/types';
import { CustomFieldsManager } from '@/features/custom-fields/CustomFieldsManager';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

const COLOR_TOKENS = Object.keys(PALETTE_HEX);

export function ProjectSettingsDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const projects = useWorkspaceStore((s) => s.projects);
  const labels = useWorkspaceStore((s) => s.labels);
  const modules = useWorkspaceStore((s) => s.modules);
  const updateProject = useWorkspaceStore((s) => s.updateProject);
  const createLabel = useWorkspaceStore((s) => s.createLabel);
  const deleteLabel = useWorkspaceStore((s) => s.deleteLabel);
  const createModule = useWorkspaceStore((s) => s.createModule);
  const deleteModule = useWorkspaceStore((s) => s.deleteModule);

  const projectId =
    activeOverlay?.kind === 'project-settings' ? activeOverlay.projectId : null;
  const project = projectId ? projects.find((p) => p.id === projectId) : undefined;

  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [notes, setNotes] = useState('');
  const [color, setColor] = useState('indigo');
  const [themeMode, setThemeMode] = useState<ThemeMode>('auto');
  const [themeColors, setThemeColors] = useState<string[]>([]);
  const [intensity, setIntensity] = useState(50);
  const [grain, setGrain] = useState(0);
  const [repoPath, setRepoPath] = useState('');
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('blue');
  const [newModuleName, setNewModuleName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!project) return;
    setName(project.name);
    setKey(project.key);
    setNotes(project.notes);
    setColor(project.color || 'indigo');
    setThemeMode(project.theme_mode);
    setThemeColors(project.theme_colors);
    setIntensity(project.theme_intensity);
    setGrain(project.theme_grain);
    void api.projectRepository(project.id).then((p) => setRepoPath(p ?? ''));
  }, [project]);

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !name.trim()) return;
    setSaving(true);
    await updateProject({
      ...project,
      name: name.trim(),
      key: key.trim().toUpperCase(),
      notes,
      color,
      theme_mode: themeMode,
      theme_colors: themeColors.slice(0, 3),
      theme_intensity: intensity,
      theme_grain: grain,
    });
    if (repoPath.trim()) {
      await api.setProjectRepository(project.id, repoPath.trim());
    } else {
      await api.setProjectRepository(project.id, null);
    }
    setSaving(false);
    closeOverlay();
  };

  const handlePickRepo = async () => {
    const dir = await api.pickFolder();
    if (dir) setRepoPath(dir);
  };

  return (
    <Dialog
      open={Boolean(project)}
      onClose={closeOverlay}
      title={t('board.projectSettings')}
      description={project?.name}
      maxWidth="36rem"
    >
      {project ? (
        <Tabs defaultValue="general">
          <TabsList className="w-full">
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="theme">SpaceTheme</TabsTrigger>
            <TabsTrigger value="labels">{t('task.labels')}</TabsTrigger>
            <TabsTrigger value="modules">Modules</TabsTrigger>
            <TabsTrigger value="custom-fields">Fields</TabsTrigger>
          </TabsList>

          <TabsContent value="general">
            <form onSubmit={(e) => void handleSaveProject(e)} className="flex flex-col gap-3">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <Input label="Key" value={key} onChange={(e) => setKey(e.target.value.toUpperCase())} maxLength={5} required />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="fb-input p-2.5 text-xs"
                />
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input
                    label="Git Repository Path"
                    value={repoPath}
                    onChange={(e) => setRepoPath(e.target.value)}
                    placeholder="Absolute path to local git repo"
                  />
                </div>
                <Button variant="secondary" size="sm" onClick={() => void handlePickRepo()}>
                  <FolderGit2 size={13} />
                  Browse
                </Button>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={closeOverlay}>
                  {t('common.cancel')}
                </Button>
                <Button variant="primary" type="submit" disabled={saving}>
                  {saving ? t('common.saving') : t('common.save')}
                </Button>
              </div>
            </form>
          </TabsContent>

          <TabsContent value="theme">
            <form onSubmit={(e) => void handleSaveProject(e)} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  Project Color
                </span>
                <div className="flex flex-wrap gap-2">
                  {COLOR_TOKENS.map((token) => (
                    <button
                      key={token}
                      type="button"
                      onClick={() => setColor(token)}
                      aria-label={token}
                      className="h-6 w-6 cursor-pointer rounded-full border-2"
                      style={{
                        background: PALETTE_HEX[token],
                        borderColor: color === token ? 'var(--fb-on-surface)' : 'transparent',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  Theme Mode
                </span>
                <div className="flex gap-2">
                  {(['auto', 'light', 'dark'] as ThemeMode[]).map((m) => (
                    <Button
                      key={m}
                      variant={themeMode === m ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setThemeMode(m)}
                    >
                      {m}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium" style={{ color: 'var(--fb-on-surface-variant)' }}>
                  Gradient Colors (up to 3)
                </span>
                <div className="flex items-center gap-2">
                  {[0, 1, 2].map((idx) => (
                    <input
                      key={idx}
                      type="color"
                      value={themeColors[idx] ?? PALETTE_HEX[color] ?? PALETTE_HEX.indigo}
                      onChange={(e) => {
                        const next = [...themeColors];
                        next[idx] = e.target.value.toUpperCase();
                        setThemeColors(next.filter(Boolean));
                      }}
                      className="h-8 w-12 cursor-pointer border-0 bg-transparent p-0"
                    />
                  ))}
                  {themeColors.length > 0 ? (
                    <Button variant="ghost" size="sm" onClick={() => setThemeColors([])}>
                      Reset
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <label className="flex flex-col gap-1 text-xs">
                  <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                    Intensity ({intensity}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={intensity}
                    onChange={(e) => setIntensity(Number(e.target.value))}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  <span style={{ color: 'var(--fb-on-surface-variant)' }}>
                    Grain ({grain}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={grain}
                    onChange={(e) => setGrain(Number(e.target.value))}
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="primary" type="submit" disabled={saving}>
                  {saving ? t('common.saving') : t('common.save')}
                </Button>
              </div>
            </form>
          </TabsContent>

          <TabsContent value="labels">
            <div className="flex flex-col gap-3">
              <div className="flex gap-2">
                <input
                  value={newLabelName}
                  onChange={(e) => setNewLabelName(e.target.value)}
                  placeholder="New label name…"
                  className="fb-input h-8 flex-1 px-2.5 text-xs"
                />
                <select
                  value={newLabelColor}
                  onChange={(e) => setNewLabelColor(e.target.value)}
                  className="fb-input h-8 px-2 text-xs"
                >
                  {COLOR_TOKENS.map((token) => (
                    <option key={token} value={token}>
                      {token}
                    </option>
                  ))}
                </select>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    if (!newLabelName.trim()) return;
                    void createLabel(newLabelName.trim(), newLabelColor).then(() =>
                      setNewLabelName(''),
                    );
                  }}
                >
                  <Plus size={13} />
                </Button>
              </div>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {labels.map((l) => (
                  <li
                    key={l.id}
                    className="flex items-center justify-between px-3 py-1.5 text-xs"
                    style={{
                      background: 'var(--fb-surface-container)',
                      borderRadius: 'var(--fb-radius-input)',
                    }}
                  >
                    <span className="flex items-center gap-2 font-medium">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ background: PALETTE_HEX[l.color] ?? l.color }}
                      />
                      {l.name}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      aria-label={t('common.delete')}
                      onClick={() => void deleteLabel(l.id)}
                    >
                      <Trash2 size={12} />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          </TabsContent>

          <TabsContent value="modules">
            <div className="flex flex-col gap-3">
              <div className="flex gap-2">
                <input
                  value={newModuleName}
                  onChange={(e) => setNewModuleName(e.target.value)}
                  placeholder="New module name…"
                  className="fb-input h-8 flex-1 px-2.5 text-xs"
                />
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    if (!newModuleName.trim()) return;
                    void createModule(newModuleName.trim()).then(() =>
                      setNewModuleName(''),
                    );
                  }}
                >
                  <Plus size={13} />
                </Button>
              </div>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {modules.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center justify-between px-3 py-1.5 text-xs"
                    style={{
                      background: 'var(--fb-surface-container)',
                      borderRadius: 'var(--fb-radius-input)',
                    }}
                  >
                    <span className="font-medium">{m.name}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      aria-label={t('common.delete')}
                      onClick={() => void deleteModule(m.id)}
                    >
                      <Trash2 size={12} />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          </TabsContent>
          <TabsContent value="custom-fields">
            <CustomFieldsManager projectId={project.id} />
          </TabsContent>
        </Tabs>
      ) : null}
    </Dialog>
  );
}
