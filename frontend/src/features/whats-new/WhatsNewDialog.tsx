import { CheckCircle2, Layers, ShieldCheck, Sparkles, Zap } from 'lucide-react';

import { Badge, Button, Dialog } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { usePresentationStore } from '@/stores/usePresentationStore';
import { useSettingsStore } from '@/stores/useSettingsStore';

export const APP_RELEASE_VERSION = '1.0.0';

export function WhatsNewDialog() {
  const t = useT();
  const activeOverlay = usePresentationStore((s) => s.activeOverlay);
  const closeOverlay = usePresentationStore((s) => s.closeOverlay);
  const setLastSeenVersion = useSettingsStore((s) => s.setLastSeenVersion);

  const isOpen = activeOverlay?.kind === 'whats-new';

  const handleClose = () => {
    setLastSeenVersion(APP_RELEASE_VERSION);
    closeOverlay();
  };

  const highlights = [
    {
      icon: Layers,
      title: t('whatsNew.item1.title'),
      desc: t('whatsNew.item1.desc'),
    },
    {
      icon: Sparkles,
      title: t('whatsNew.item2.title'),
      desc: t('whatsNew.item2.desc'),
    },
    {
      icon: ShieldCheck,
      title: t('whatsNew.item3.title'),
      desc: t('whatsNew.item3.desc'),
    },
    {
      icon: Zap,
      title: t('whatsNew.item4.title'),
      desc: t('whatsNew.item4.desc'),
    },
  ];

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      title={t('whatsNew.title')}
      description={t('whatsNew.subtitle')}
      maxWidth="36rem"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Badge variant="accent" className="tabular-nums">
            v{APP_RELEASE_VERSION} Flagship Release
          </Badge>
          <Badge variant="success" dot>
            {t('whatsNew.readyBadge')}
          </Badge>
        </div>

        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {highlights.map(({ icon: Icon, title, desc }) => (
            <li
              key={title}
              className="flex items-start gap-3 rounded-[var(--fb-radius-card)] p-3"
              style={{ background: 'var(--fb-surface-container)' }}
            >
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                style={{
                  background: 'var(--fb-primary-container)',
                  color: 'var(--fb-on-primary-container)',
                }}
              >
                <Icon size={16} />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold" style={{ color: 'var(--fb-on-surface)' }}>
                  {title}
                </div>
                <p
                  className="m-0 mt-0.5 text-[11px] leading-relaxed"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {desc}
                </p>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex justify-end pt-1">
          <Button variant="primary" size="sm" onClick={handleClose}>
            <CheckCircle2 size={14} />
            {t('whatsNew.gotIt')}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
