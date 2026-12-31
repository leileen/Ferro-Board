import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

import { Button } from '@/design-system/primitives';
import { useToastStore, type ToastTone } from '@/stores/useToastStore';

const TONE_ICON: Record<ToastTone, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertTriangle,
};

const TONE_ACCENT: Record<ToastTone, string> = {
  info: 'var(--fb-primary)',
  success: 'var(--fb-success)',
  warning: '#d97706',
  error: 'var(--fb-error)',
};

export function ToastHost() {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-5 bottom-5 flex w-full max-w-sm flex-col gap-2"
      style={{ zIndex: 90 }}
    >
      {toasts.map((toast) => {
        const Icon = TONE_ICON[toast.tone];
        const accent = TONE_ACCENT[toast.tone];
        return (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 text-xs"
            style={{
              background: 'var(--fb-overlay-bg, var(--fb-surface-container-highest))',
              color: 'var(--fb-on-surface)',
              border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
              borderLeft: `3px solid ${accent}`,
              borderRadius: 'var(--fb-radius-control, 12px)',
              boxShadow: 'var(--fb-shadow-elevated, 0 12px 32px rgba(0,0,0,0.2))',
              backdropFilter: 'var(--glass-overlay-blur, none)',
              WebkitBackdropFilter: 'var(--glass-overlay-blur, none)',
            }}
          >
            <Icon size={15} className="mt-0.5 shrink-0" style={{ color: accent }} />
            <div className="min-w-0 flex-1">
              <p className="m-0 leading-snug">{toast.message}</p>
              {toast.action ? (
                <Button
                  variant="tonal"
                  size="sm"
                  className="mt-2 h-6 px-2 text-[11px]"
                  onClick={() => {
                    const action = toast.action;
                    dismissToast(toast.id);
                    if (action) void action.onClick();
                  }}
                >
                  {toast.action.label}
                </Button>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
