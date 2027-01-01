import { Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';

import { SettingsView } from './SettingsView';

export function SettingsDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);

  const isOpen = activeOverlay?.kind === 'settings';
  const initialTab =
    activeOverlay?.kind === 'settings' ? activeOverlay.tab : undefined;

  return (
    <Dialog
      open={isOpen}
      onClose={closeOverlay}
      title={t('settings.title')}
      maxWidth="66rem"
      bodyScroll={false}
    >
      {isOpen ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <SettingsView initialTab={initialTab} />
        </div>
      ) : null}
    </Dialog>
  );
}
