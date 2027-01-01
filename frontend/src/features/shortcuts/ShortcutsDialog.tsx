import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';

import { Badge, Dialog } from '@/design-system/primitives';
import { stripDiacritics } from '@/features/settings/settingsRegistry';
import { useT } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

export function ShortcutsDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const quickCaptureShortcut = useSettingsStore((s) => s.quickCapture.shortcut);
  const widgetShortcut = useSettingsStore((s) => s.widget.shortcut);

  const [query, setQuery] = useState('');

  const groups = useMemo(
    () => [
      {
        title: t('shortcuts.group.global'),
        items: [
          { keys: quickCaptureShortcut || 'Ctrl+Shift+Space', desc: t('shortcuts.quickCapture') },
          { keys: widgetShortcut || 'Alt+Shift+W', desc: t('settings.widgetShortcut') },
          { keys: 'Ctrl+Shift+W', desc: t('vaults.switchVault') },
          { keys: 'Ctrl+Shift+T', desc: t('docs.createTaskFromSelection') },
          { keys: 'Ctrl K', desc: t('shortcuts.palette') },
          { keys: 'Ctrl \\', desc: t('shortcuts.splitView') },
          { keys: 'Alt ← / →', desc: t('shortcuts.switchPane') },
          { keys: 'Ctrl Z', desc: t('shortcuts.undo') },
          { keys: 'Ctrl Y', desc: t('shortcuts.redo') },
          { keys: 'Ctrl ,', desc: t('shortcuts.settings') },
          { keys: '?', desc: t('shortcuts.help') },
          { keys: 'Esc', desc: t('shortcuts.escape') },
        ],
      },
      {
        title: t('shortcuts.group.navigation'),
        items: [
          { keys: '↑ / ↓ · K / J', desc: t('shortcuts.moveVertical') },
          { keys: '← / → · H / L', desc: t('shortcuts.moveHorizontal') },
          { keys: 'Enter', desc: t('shortcuts.openTask') },
          { keys: 'C', desc: t('shortcuts.newTask') },
          { keys: '1 / 2 / 3 / 4', desc: t('shortcuts.setPriority') },
          { keys: 'F', desc: t('shortcuts.focusMode') },
          { keys: 'F2', desc: t('shortcuts.renameTask') },
        ],
      },
      {
        title: t('shortcuts.group.selection'),
        items: [
          { keys: 'Ctrl + A', desc: t('shortcuts.selectAll') },
          { keys: 'Ctrl + Click', desc: t('shortcuts.toggleSelect') },
          { keys: 'Shift + Click', desc: t('shortcuts.rangeSelect') },
          { keys: 'Ctrl + V', desc: t('shortcuts.pasteImage') },
          { keys: '[[', desc: t('shortcuts.wikilink') },
          { keys: 'Double-click', desc: t('shortcuts.renameLane') },
          { keys: 'Drag card', desc: t('shortcuts.dragCard') },
        ],
      },
    ],
    [quickCaptureShortcut, widgetShortcut, t],
  );

  const needle = stripDiacritics(query);
  const filteredGroups = useMemo(() => {
    if (!needle) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter((item) =>
          stripDiacritics(`${item.keys} ${item.desc} ${g.title}`).includes(needle),
        ),
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, needle]);

  return (
    <Dialog
      open={activeOverlay?.kind === 'shortcuts'}
      onClose={() => {
        setQuery('');
        closeOverlay();
      }}
      title={t('shortcuts.title')}
      maxWidth="36rem"
    >
      <div className="flex flex-col gap-3">
        <div className="relative flex items-center">
          <Search
            size={14}
            className="pointer-events-none absolute left-3"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('shortcuts.searchPlaceholder')}
            aria-label={t('shortcuts.searchPlaceholder')}
            className="fb-input h-9 w-full pl-9 pr-3 text-xs"
          />
        </div>

        <div className="flex max-h-[58vh] flex-col gap-4 overflow-y-auto pr-1">
          {filteredGroups.length === 0 ? (
            <p
              className="m-0 py-6 text-center text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {t('settings.searchNoResults')}
            </p>
          ) : (
            filteredGroups.map((group) => (
              <section key={group.title} className="flex flex-col gap-1.5">
                <h3
                  className="m-0 px-1 text-[11px] font-semibold tracking-wide uppercase"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {group.title}
                </h3>
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {group.items.map((s) => (
                    <li
                      key={`${group.title}-${s.keys}`}
                      className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      style={{
                        background: 'var(--fb-surface-container)',
                        borderRadius: 'var(--fb-radius-input)',
                      }}
                    >
                      <span style={{ color: 'var(--fb-on-surface)' }}>{s.desc}</span>
                      <Badge
                        variant="outline"
                        className="tabular-nums shrink-0 font-mono text-[10px]"
                      >
                        {s.keys}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
}
