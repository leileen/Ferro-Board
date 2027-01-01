import { useEffect, useId, useRef, type ReactNode } from 'react';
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
  /** Default true: scrolls dialog body inside viewport bounds. Set false for custom Master-Detail layouts that own their scroll & sticky footer. */
  bodyScroll?: boolean;
  children: ReactNode;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  maxWidth = '32rem',
  hideHeader = false,
  bodyScroll = true,
  children,
}: DialogProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    // Place initial focus silently on the dialog surface instead of flashing a ring on a random inner button.
    panelRef.current?.focus({ preventScroll: true });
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
      className="fixed inset-0 flex items-center justify-center p-3 sm:p-5"
      style={{ zIndex: 'var(--fb-z-dialog)' }}
    >
      <div
        className="fb-scrim absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        className="fb-dialog-surface relative flex max-h-[calc(100vh-1.5rem)] w-full flex-col overflow-hidden outline-none sm:max-h-[calc(100vh-2.5rem)]"
        style={{ maxWidth }}
      >
        {!hideHeader && (title || description) ? (
          <div
            className="flex shrink-0 items-start justify-between gap-4 px-5 py-3.5 sm:py-4"
            style={{ borderBottom: '1px solid var(--fb-divider-color, var(--fb-outline-variant))' }}
          >
            <div className="min-w-0">
              {title ? (
                <h2
                  id={titleId}
                  className="m-0 text-base font-semibold leading-snug"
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
                  className="m-0 mt-0.5 text-xs leading-relaxed"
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
              className="shrink-0"
            >
              <X size={16} />
            </Button>
          </div>
        ) : null}

        <div
          className={
            bodyScroll
              ? hideHeader
                ? 'min-h-0 flex-1 overflow-y-auto'
                : 'min-h-0 flex-1 overflow-y-auto p-4 sm:p-5'
              : 'flex min-h-0 flex-1 flex-col overflow-hidden'
          }
        >
          {children}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}
