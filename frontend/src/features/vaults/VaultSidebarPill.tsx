import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, SlidersHorizontal } from 'lucide-react';

import { useT } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useVaultStore } from '@/stores/useVaultStore';

import { resolveVaultIcon, switchVaultSafely } from './vaultIcons';

export function VaultSidebarPill() {
  const t = useT();
  const vaults = useVaultStore((s) => s.vaults);
  const activeVaultId = useVaultStore((s) => s.activeVaultId);
  const switching = useVaultStore((s) => s.switching);
  const openOverlay = usePresentationStore((s) => s.openOverlay);

  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const activeVault = vaults.find((v) => v.id === activeVaultId) ?? vaults[0] ?? null;
  const ActiveIcon = resolveVaultIcon(activeVault?.icon ?? 'layers');

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative flex items-center gap-1 px-3 pt-2.5">
      <button
        type="button"
        data-tour-id="sidebar.vault-pill"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        disabled={switching}
        className="fb-btn flex h-9 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 px-2.5 text-left text-xs transition-colors"
        style={{
          borderRadius: 'var(--fb-radius-nav)',
          background: 'var(--fb-surface-container-high, rgba(128,128,144,0.12))',
          border: '1px solid var(--fb-card-border, transparent)',
          color: 'var(--fb-on-surface)',
        }}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white"
            style={{ background: activeVault?.accentColor ?? '#5856D6' }}
          >
            <ActiveIcon size={12} />
          </span>
          <span className="truncate font-semibold">
            {activeVault?.name ?? 'Personal'}
          </span>
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{ background: activeVault?.accentColor ?? '#5856D6' }}
          />
        </span>
        <ChevronDown
          size={13}
          className="shrink-0 opacity-70 transition-transform"
          style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
        />
      </button>
      <button
        type="button"
        aria-label={t('vaults.switchVault')}
        title={`${t('vaults.switchVault')} (Ctrl+Shift+W)`}
        onClick={() => {
          setOpen(false);
          openOverlay({ kind: 'vault-switcher' });
        }}
        className="fb-btn flex h-9 w-8 shrink-0 cursor-pointer items-center justify-center"
        style={{
          borderRadius: 'var(--fb-radius-nav)',
          background: 'var(--fb-surface-container-high, rgba(128,128,144,0.12))',
          border: '1px solid var(--fb-card-border, transparent)',
          color: 'var(--fb-on-surface-variant)',
        }}
      >
        <SlidersHorizontal size={13} />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute left-3 right-3 top-full mt-1.5 flex flex-col gap-0.5 p-1.5 shadow-xl"
          style={{
            zIndex: 60,
            borderRadius: 'var(--fb-radius-card, 12px)',
            background: 'var(--fb-surface-container-lowest, var(--fb-surface))',
            border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
            backdropFilter: 'blur(24px) saturate(160%)',
          }}
        >
          {vaults.map((vault) => {
            const Icon = resolveVaultIcon(vault.icon);
            const active = vault.id === activeVaultId;
            return (
              <button
                key={vault.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setOpen(false);
                  if (!active) void switchVaultSafely(vault.id);
                }}
                className="fb-btn flex h-8 w-full cursor-pointer items-center justify-between gap-2 px-2 text-left text-xs"
                style={{
                  borderRadius: 'var(--fb-radius-nav, 8px)',
                  background: active ? 'var(--fb-nav-active-bg)' : 'transparent',
                  color: active ? 'var(--fb-nav-active-fg)' : 'var(--fb-on-surface)',
                  border: '1px solid transparent',
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-white"
                    style={{ background: vault.accentColor }}
                  >
                    <Icon size={10} />
                  </span>
                  <span className="truncate font-medium">{vault.name}</span>
                </span>
                {active ? <Check size={12} className="shrink-0" /> : null}
              </button>
            );
          })}

          <div
            className="my-1 h-px"
            style={{ background: 'var(--fb-divider-color, var(--fb-outline-variant))' }}
          />
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              openOverlay({ kind: 'vault-switcher' });
            }}
            className="fb-btn flex h-8 w-full cursor-pointer items-center justify-between gap-2 px-2 text-left text-xs"
            style={{
              borderRadius: 'var(--fb-radius-nav, 8px)',
              background: 'transparent',
              color: 'var(--fb-on-surface-variant)',
              border: '1px solid transparent',
            }}
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal size={12} />
              <span>{t('vaults.openSwitcher')}</span>
            </span>
            <kbd className="rounded px-1 py-0.5 text-[9px] font-mono opacity-75">
              Ctrl+Shift+W
            </kbd>
          </button>
        </div>
      ) : null}
    </div>
  );
}
