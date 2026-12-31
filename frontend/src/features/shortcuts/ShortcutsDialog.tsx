import { Badge, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

export function ShortcutsDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const quickCaptureShortcut = useSettingsStore((s) => s.quickCapture.shortcut);

  const groups = [
    {
      title: t('shortcuts.group.global'),
      items: [
        { keys: quickCaptureShortcut || 'Ctrl+Shift+Space', desc: t('shortcuts.quickCapture') },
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
        { keys: 'Ctrl + Click', desc: t('shortcuts.toggleSelect') },
        { keys: 'Shift + Click', desc: t('shortcuts.rangeSelect') },
        { keys: 'Double-click', desc: t('shortcuts.renameLane') },
        { keys: 'Drag card', desc: t('shortcuts.dragCard') },
      ],
    },
  ];

  return (
    <Dialog
      open={activeOverlay?.kind === 'shortcuts'}
      onClose={closeOverlay}
      title={t('shortcuts.title')}
      maxWidth="34rem"
    >
      <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto pr-1">
        {groups.map((group) => (
          <section key={group.title} className="flex flex-col gap-1.5">
            <h3
              className="m-0 px-1 text-[11px] font-semibold uppercase tracking-wide"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {group.title}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {group.items.map((s) => (
                <li
                  key={s.keys}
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
        ))}
      </div>
    </Dialog>
  );
}
