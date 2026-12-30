import { useEffect, useId, type ReactNode } from 'react';
import { X } from 'lucide-react';

import { Button } from './Button';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  side?: 'right' | 'left';
  width?: string;
  children: ReactNode;
}

export function Sheet({
  open,
  onClose,
  title,
  description,
  side = 'right',
  width = '24rem',
  children,
}: SheetProps) {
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

  return (
    <div
      className={`fixed inset-0 flex p-2 ${side === 'right' ? 'justify-end' : 'justify-start'}`}
      style={{ zIndex: 'var(--fb-z-sheet)' }}
    >
      <div
        className="fb-scrim absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        data-side={side}
        className="fb-sheet-surface relative flex h-full max-w-[calc(100vw-1rem)] flex-col overflow-hidden"
        style={{
          width,
          border: '1px solid var(--fb-overlay-border)',
        }}
      >
        {title || description ? (
          <div
            className="flex items-start justify-between gap-3 px-5 py-4"
            style={{ borderBottom: '1px solid var(--fb-divider-color, transparent)' }}
          >
            <div className="min-w-0">
              {title ? (
                <h2
                  id={titleId}
                  className="truncate text-base font-semibold"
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
              aria-label="Close panel"
            >
              <X size={16} />
            </Button>
          </div>
        ) : null}

        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}
