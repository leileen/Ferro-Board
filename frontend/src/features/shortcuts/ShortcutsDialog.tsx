import { Badge, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

export function ShortcutsDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const quickCaptureShortcut = useSettingsStore((s) => s.quickCapture.shortcut);

  const shortcuts = [
    { keys: quickCaptureShortcut || 'Ctrl+Shift+Space', desc: 'Global Quick Capture (from any app)' },
    { keys: 'Ctrl K', desc: 'Open Command Palette' },
    { keys: 'Ctrl ,', desc: 'Open Settings' },
    { keys: '?', desc: 'Show Keyboard Shortcuts' },
    { keys: 'Esc', desc: 'Close active dialog, sheet, or inline edit' },
    { keys: 'Double-click', desc: 'Rename lane header inline' },
    { keys: 'Drag card', desc: 'Move task between lanes or swimlanes' },
  ];

  return (
    <Dialog
      open={activeOverlay?.kind === 'shortcuts'}
      onClose={closeOverlay}
      title={t('shortcuts.title')}
      maxWidth="28rem"
    >
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {shortcuts.map((s) => (
          <li
            key={s.keys}
            className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
            style={{
              background: 'var(--fb-surface-container)',
              borderRadius: 'var(--fb-radius-input)',
            }}
          >
            <span style={{ color: 'var(--fb-on-surface)' }}>{s.desc}</span>
            <Badge variant="outline" className="tabular-nums font-mono text-[10px]">
              {s.keys}
            </Badge>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
