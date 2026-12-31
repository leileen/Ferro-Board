import { useCallback, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import type { OriginRect } from '@/lib/types';

import { prefersReducedMotion } from '../motion';
import { Button } from './Button';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  side?: 'right' | 'left';
  width?: string;
  originRect?: OriginRect;
  morphTaskId?: string;
  children: ReactNode;
}

export function Sheet({
  open,
  onClose,
  title,
  description,
  side = 'right',
  width = '24rem',
  originRect,
  morphTaskId,
  children,
}: SheetProps) {
  const titleId = useId();
  const descId = useId();
  const asideRef = useRef<HTMLElement>(null);
  const closingRef = useRef(false);

  const isM3Morph = () =>
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-design-system') === 'm3-expressive' &&
    !prefersReducedMotion();

  useLayoutEffect(() => {
    if (!open) {
      closingRef.current = false;
      return;
    }
    const el = asideRef.current;
    if (!el || !originRect || !isM3Morph()) return;
    const target = el.getBoundingClientRect();
    if (target.width <= 0 || target.height <= 0) return;
    const dx = originRect.left - target.left;
    const dy = originRect.top - target.top;
    const sx = Math.max(0.25, originRect.width / target.width);
    const sy = Math.max(0.1, originRect.height / target.height);
    el.animate(
      [
        {
          transformOrigin: 'top left',
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
          opacity: 0.72,
        },
        {
          transformOrigin: 'top left',
          transform: 'translate3d(0, 0, 0) scale(1, 1)',
          opacity: 1,
        },
      ],
      { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
    );
  }, [open, originRect]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    const el = asideRef.current;
    if (!el || !isM3Morph()) {
      onClose();
      return;
    }
    closingRef.current = true;
    const targetEl = morphTaskId
      ? document.querySelector<HTMLElement>(`[data-task-id="${morphTaskId}"]`)
      : null;
    const dest = targetEl?.getBoundingClientRect();
    const inViewport =
      Boolean(dest) &&
      dest!.bottom > 0 &&
      dest!.top < window.innerHeight &&
      dest!.right > 0 &&
      dest!.left < window.innerWidth;

    const current = el.getBoundingClientRect();
    const keyframes =
      inViewport && dest && current.width > 0 && current.height > 0
        ? [
            {
              transformOrigin: 'top left',
              transform: 'translate3d(0, 0, 0) scale(1, 1)',
              opacity: 1,
            },
            {
              transformOrigin: 'top left',
              transform: `translate3d(${dest.left - current.left}px, ${dest.top - current.top}px, 0) scale(${Math.max(0.2, dest.width / current.width)}, ${Math.max(0.08, dest.height / current.height)})`,
              opacity: 0,
            },
          ]
        : [
            { transform: 'scale(1)', opacity: 1 },
            { transform: 'scale(0.96)', opacity: 0 },
          ];

    const anim = el.animate(keyframes, {
      duration: inViewport ? 160 : 140,
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
    });
    anim.onfinish = () => {
      closingRef.current = false;
      onClose();
    };
    anim.oncancel = () => {
      closingRef.current = false;
      onClose();
    };
  }, [morphTaskId, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleClose]);

  if (!open) return null;

  const content = (
    <div
      className={`fixed inset-0 flex p-2 ${side === 'right' ? 'justify-end' : 'justify-start'}`}
      style={{ zIndex: 'var(--fb-z-sheet)' }}
    >
      <div
        className="fb-scrim absolute inset-0"
        onClick={handleClose}
        aria-hidden="true"
      />

      <aside
        ref={asideRef}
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
              onClick={handleClose}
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

  return typeof document !== 'undefined'
    ? createPortal(content, document.body)
    : content;
}
