import { useEffect, useId, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import { Button } from './Button';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  maxWidth?: string;
  hideHeader?: boolean;
  children: ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  maxWidth = '32rem',
  hideHeader = false,
  children,
}: DialogProps) {
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const content = (
    <div
      className="fixed inset-0 flex items-start justify-center px-4 pt-[12vh]"
      style={{ zIndex: 'var(--fb-z-dialog)' }}
    >
      <div
        className="fb-scrim absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        className="fb-dialog-surface relative w-full overflow-hidden"
        style={{ maxWidth }}
      >
        {!hideHeader && (title || description) ? (
          <div
            className="flex items-start justify-between gap-4 px-5 py-4"
            style={{ borderBottom: '1px solid var(--fb-divider-color, transparent)' }}
          >
            <div className="min-w-0">
              {title ? (
                <h2
                  id={titleId}
                  className="text-base font-semibold"
                  style={{
                    color: 'var(--fb-on-surface)',
                    letterSpacing: 'var(--fb-tracking-title)',
                  }}
                >
                  {title}
                </h2>
              ) : null}
              {description ? (
                <p
                  id={descId}
                  className="mt-0.5 text-xs"
                  style={{ color: 'var(--fb-on-surface-variant)' }}
                >
                  {description}
                </p>
              ) : null}
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close dialog"
            >
              <X size={16} />
            </Button>
          </div>
        ) : null}

        <div className={hideHeader ? '' : 'p-5'}>{children}</div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}
