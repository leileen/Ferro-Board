import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  FolderOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import { Badge, Button, Dialog, Input } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';
import type { VaultInfo } from '@/lib/types';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useToastStore } from '@/stores/useToastStore';
import { useVaultStore } from '@/stores/useVaultStore';

import {
  resolveVaultIcon,
  switchVaultSafely,
  VAULT_ACCENT_PRESETS,
  VAULT_ICON_OPTIONS,
} from './vaultIcons';

type ModalMode =
  | { kind: 'list' }
  | { kind: 'create' }
  | { kind: 'edit'; vault: VaultInfo }
  | { kind: 'remove'; vault: VaultInfo };

export function VaultSwitcherModal() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const vaults = useVaultStore((s) => s.vaults);
  const activeVaultId = useVaultStore((s) => s.activeVaultId);
  const switching = useVaultStore((s) => s.switching);
  const error = useVaultStore((s) => s.error);
  const hydrate = useVaultStore((s) => s.hydrate);
  const createVault = useVaultStore((s) => s.createVault);
  const openExistingVault = useVaultStore((s) => s.openExistingVault);
  const updateVault = useVaultStore((s) => s.updateVault);
  const removeVault = useVaultStore((s) => s.removeVault);
  const clearError = useVaultStore((s) => s.clearError);

  const isOpen = activeOverlay?.kind === 'vault-switcher';

  const [mode, setMode] = useState<ModalMode>({ kind: 'list' });
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const [formName, setFormName] = useState('');
  const [formIcon, setFormIcon] = useState('layers');
  const [formAccent, setFormAccent] = useState(VAULT_ACCENT_PRESETS[0]);
  const [formFolder, setFormFolder] = useState('');
  const [deleteFiles, setDeleteFiles] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMode({ kind: 'list' });
    setQuery('');
    setSelectedIndex(0);
    setDeleteFiles(false);
    clearError();
    void hydrate();
    requestAnimationFrame(() => searchRef.current?.focus());
  }, [isOpen, hydrate, clearError]);

  const filteredVaults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return vaults;
    return vaults.filter(
      (v) =>
        v.name.toLowerCase().includes(q) ||
        v.rootDir.toLowerCase().includes(q),
    );
  }, [vaults, query]);

  useEffect(() => {
    setSelectedIndex((i) => Math.min(i, Math.max(0, filteredVaults.length - 1)));
  }, [filteredVaults.length]);

  const handleSelectVault = async (vault: VaultInfo) => {
    if (vault.id === activeVaultId) {
      closeOverlay();
      return;
    }
    const res = await switchVaultSafely(vault.id);
    if (res) {
      closeOverlay();
      useToastStore.getState().pushToast({
        tone: 'success',
        message: t('vaults.switchedToast', { name: res.name }),
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (mode.kind !== 'list') return;
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(filteredVaults.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filteredVaults[selectedIndex]) {
      e.preventDefault();
      void handleSelectVault(filteredVaults[selectedIndex]);
    }
  };

  const openCreate = () => {
    setFormName('');
    setFormIcon('briefcase');
    setFormAccent(VAULT_ACCENT_PRESETS[1]);
    setFormFolder('');
    clearError();
    setMode({ kind: 'create' });
  };

  const openEdit = (vault: VaultInfo) => {
    setFormName(vault.name);
    setFormIcon(vault.icon);
    setFormAccent(vault.accentColor);
    clearError();
    setMode({ kind: 'edit', vault });
  };

  const handleBrowseFolder = async () => {
    if (!api.isTauri()) return;
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked === 'string' && picked.trim()) {
      setFormFolder(picked);
    }
  };

  const handleOpenExisting = async () => {
    if (!api.isTauri()) return;
    const picked = await openDialog({ directory: true, multiple: false });
    if (typeof picked !== 'string' || !picked.trim()) return;
    const opened = await openExistingVault({ folderPath: picked });
    if (opened) {
      setMode({ kind: 'list' });
    }
  };

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    const created = await createVault({
      name: formName.trim(),
      icon: formIcon,
      accentColor: formAccent,
      rootDir: formFolder.trim() || undefined,
    });
    if (created) {
      setMode({ kind: 'list' });
    }
  };

  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode.kind !== 'edit' || !formName.trim()) return;
    const updated = await updateVault({
      id: mode.vault.id,
      name: formName.trim(),
      icon: formIcon,
      accentColor: formAccent,
    });
    if (updated) {
      setMode({ kind: 'list' });
    }
  };

  const handleConfirmRemove = async () => {
    if (mode.kind !== 'remove') return;
    const ok = await removeVault(mode.vault.id, deleteFiles);
    if (ok) {
      setDeleteFiles(false);
      setMode({ kind: 'list' });
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={
        mode.kind === 'create'
          ? t('vaults.newVault')
          : mode.kind === 'edit'
            ? t('vaults.editVault')
            : mode.kind === 'remove'
              ? t('vaults.removeConfirmTitle', { name: mode.vault.name })
              : t('vaults.switchVault')
      }
      maxWidth="36rem"
    >
      <div className="flex flex-col gap-3.5" onKeyDown={handleKeyDown}>
        {error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs"
            style={{
              background: 'var(--fb-error-container)',
              color: 'var(--fb-on-error-container)',
            }}
          >
            <span className="truncate">{error}</span>
            <button
              type="button"
              onClick={clearError}
              className="cursor-pointer border-0 bg-transparent p-0.5 opacity-80 hover:opacity-100"
              style={{ color: 'inherit' }}
            >
              <X size={13} />
            </button>
          </div>
        ) : null}

        {mode.kind === 'list' ? (
          <>
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-60"
              />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                placeholder={t('vaults.searchPlaceholder')}
                className="fb-input h-9 w-full pl-9 pr-3 text-sm"
              />
            </div>

            <div className="flex max-h-[21rem] flex-col gap-2 overflow-y-auto pr-0.5">
              {filteredVaults.length === 0 ? (
                <p
                  className="py-6 text-center text-xs"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('vaults.emptySearch')}
                </p>
              ) : (
                filteredVaults.map((vault, idx) => {
                  const Icon = resolveVaultIcon(vault.icon);
                  const active = vault.id === activeVaultId;
                  const highlighted = idx === selectedIndex;
                  return (
                    <div
                      key={vault.id}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      className="group flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors"
                      style={{
                        background: highlighted
                          ? 'var(--fb-surface-container-high)'
                          : 'var(--fb-surface-container)',
                        border: active
                          ? `1px solid ${vault.accentColor}`
                          : '1px solid var(--fb-card-border, transparent)',
                      }}
                    >
                      <button
                        type="button"
                        disabled={switching}
                        onClick={() => void handleSelectVault(vault)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent p-0 text-left"
                        style={{ color: 'var(--fb-on-surface)' }}
                      >
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
                          style={{ background: vault.accentColor }}
                        >
                          <Icon size={18} />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-sm font-semibold">
                              {vault.name}
                            </span>
                            {active ? (
                              <Badge variant="accent" className="px-1.5 py-0 text-[10px]">
                                <Check size={10} />
                                {t('vaults.active')}
                              </Badge>
                            ) : null}
                            {vault.syncEnabled ? (
                              <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                <Cloud size={10} />
                                {t('vaults.syncBadge')}
                              </Badge>
                            ) : null}
                          </span>
                          <span
                            className="truncate text-[11px]"
                            style={{ color: 'var(--fb-on-surface-variant)' }}
                          >
                            {vault.rootDir}
                          </span>
                          <span
                            className="tabular-nums text-[10px] font-medium"
                            style={{ color: 'var(--fb-on-surface-variant)' }}
                          >
                            {t('vaults.stats', {
                              projects: vault.projectCount,
                              tasks: vault.openTaskCount,
                            })}
                          </span>
                        </span>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={t('vaults.editVault')}
                          onClick={() => openEdit(vault)}
                        >
                          <Pencil size={13} />
                        </Button>
                        {!active && vaults.length > 1 ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={t('vaults.removeVault')}
                            onClick={() => {
                              setDeleteFiles(false);
                              setMode({ kind: 'remove', vault });
                            }}
                          >
                            <Trash2 size={13} />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div
              className="flex flex-wrap items-center justify-between gap-2 pt-2"
              style={{ borderTop: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm" onClick={openCreate}>
                  <Plus size={14} />
                  {t('vaults.newVault')}
                </Button>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={() => void handleOpenExisting()}
                >
                  <FolderOpen size={14} />
                  {t('vaults.openExisting')}
                </Button>
              </div>
              <span
                className="text-[10px]"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                ↑↓ Enter · Ctrl+Shift+W
              </span>
            </div>
          </>
        ) : null}

        {mode.kind === 'create' || mode.kind === 'edit' ? (
          <form
            onSubmit={(e) =>
              void (mode.kind === 'create' ? handleSubmitCreate(e) : handleSubmitEdit(e))
            }
            className="flex flex-col gap-3.5"
          >
            <Input
              autoFocus
              required
              label={t('vaults.nameLabel')}
              placeholder={t('vaults.namePlaceholder')}
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
            />

            <div className="flex flex-col gap-1.5">
              <span
                className="text-xs font-medium"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('vaults.iconLabel')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {VAULT_ICON_OPTIONS.map(({ id, icon: Icon, label }) => {
                  const selected = formIcon === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      title={label}
                      onClick={() => setFormIcon(id)}
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border transition-transform hover:scale-105"
                      style={{
                        background: selected
                          ? formAccent
                          : 'var(--fb-surface-container)',
                        color: selected ? '#fff' : 'var(--fb-on-surface)',
                        borderColor: selected
                          ? formAccent
                          : 'var(--fb-card-border, var(--fb-outline-variant))',
                      }}
                    >
                      <Icon size={14} />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span
                className="text-xs font-medium"
                style={{ color: 'var(--fb-on-surface-variant)' }}
              >
                {t('vaults.accentLabel')}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {VAULT_ACCENT_PRESETS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={hex}
                    onClick={() => setFormAccent(hex)}
                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-2 transition-transform hover:scale-110"
                    style={{
                      background: hex,
                      borderColor: formAccent === hex ? 'var(--fb-on-surface)' : 'transparent',
                    }}
                  >
                    {formAccent === hex ? <Check size={12} color="#fff" /> : null}
                  </button>
                ))}
              </div>
            </div>

            {mode.kind === 'create' ? (
              <div className="flex flex-col gap-1.5">
                <span
                  className="text-xs font-medium"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {t('vaults.folderLabel')}
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={formFolder}
                    onChange={(e) => setFormFolder(e.target.value)}
                    placeholder="AppData/FerroBoard/vaults/..."
                    className="fb-input h-9 min-w-0 flex-1 px-3 text-xs"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleBrowseFolder()}
                  >
                    {t('vaults.chooseFolder')}
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setMode({ kind: 'list' })}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {mode.kind === 'create' ? t('common.create') : t('common.save')}
              </Button>
            </div>
          </form>
        ) : null}

        {mode.kind === 'remove' ? (
          <div className="flex flex-col gap-3.5 text-xs">
            <p className="m-0 leading-relaxed" style={{ color: 'var(--fb-on-surface-variant)' }}>
              {t('vaults.removeConfirmDesc')}
            </p>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2.5" style={{ background: 'var(--fb-error-container)', color: 'var(--fb-on-error-container)' }}>
              <input
                type="checkbox"
                checked={deleteFiles}
                onChange={(e) => setDeleteFiles(e.target.checked)}
              />
              <span className="font-medium">{t('vaults.deleteFilesWarn')}</span>
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setMode({ kind: 'list' })}>
                {t('common.cancel')}
              </Button>
              <Button variant="destructive" onClick={() => void handleConfirmRemove()}>
                {t('vaults.removeVault')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
