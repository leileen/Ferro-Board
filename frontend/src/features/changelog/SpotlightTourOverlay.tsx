import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';

import { Badge, Button } from '@/design-system/primitives';
import { useLocaleStore } from '@/i18n';
import { useDemoSandboxStore } from '@/stores/useDemoSandboxStore';
import { useWorkspaceStore } from '@/stores/useWorkspaceStore';

import { pickText } from './registry';

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 8;

export function SpotlightTourOverlay() {
  const locale = useLocaleStore((s) => s.locale);
  const activeFeature = useDemoSandboxStore((s) => s.activeFeature);
  const mode = useDemoSandboxStore((s) => s.mode);
  const stepIndex = useDemoSandboxStore((s) => s.stepIndex);
  const nextStep = useDemoSandboxStore((s) => s.nextStep);
  const prevStep = useDemoSandboxStore((s) => s.prevStep);
  const exitDemo = useDemoSandboxStore((s) => s.exitDemo);
  const setActiveView = useWorkspaceStore((s) => s.setActiveView);

  const [targetRect, setTargetRect] = useState<RectBox | null>(null);

  const steps = activeFeature?.demoConfig.steps ?? [];
  const step = mode === 'spotlight-tour' ? steps[stepIndex] : undefined;

  const measure = useCallback(() => {
    if (!step) {
      setTargetRect(null);
      return;
    }
    const el = document.querySelector<HTMLElement>(`[data-tour-id="${step.targetId}"]`);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setTargetRect(null);
      return;
    }
    setTargetRect({
      top: Math.max(0, r.top - PAD),
      left: Math.max(0, r.left - PAD),
      width: r.width + PAD * 2,
      height: r.height + PAD * 2,
    });
  }, [step]);

  useEffect(() => {
    if (!step) return;
    if (step.view) {
      setActiveView(step.view);
    }

    const scrollAndMeasure = () => {
      const el = document.querySelector<HTMLElement>(`[data-tour-id="${step.targetId}"]`);
      if (el) {
        const r = el.getBoundingClientRect();
        const offscreen =
          r.top < 0 ||
          r.left < 0 ||
          r.bottom > window.innerHeight ||
          r.right > window.innerWidth;
        if (offscreen) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        }
      }
      measure();
    };

    const timer = window.setTimeout(scrollAndMeasure, 90);
    const el = document.querySelector<HTMLElement>(`[data-tour-id="${step.targetId}"]`);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => measure()) : null;
    if (ro) {
      ro.observe(document.body);
      if (el) ro.observe(el);
    }

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.clearTimeout(timer);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step, measure, setActiveView]);

  useEffect(() => {
    if (!step) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        exitDemo();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        nextStep();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevStep();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, nextStep, prevStep, exitDemo]);

  if (!step || typeof document === 'undefined') return null;

  const isVi = locale === 'vi';
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Compute safe popover position that stays inside viewport
  const cardW = 340;
  const cardH = 185;
  let cardTop = Math.round((vh - cardH) / 2);
  let cardLeft = Math.round((vw - cardW) / 2);
  if (targetRect) {
    const place = step.placement ?? 'bottom';
    if (place === 'right' && targetRect.left + targetRect.width + 14 + cardW < vw) {
      cardLeft = targetRect.left + targetRect.width + 14;
      cardTop = Math.min(vh - cardH - 16, Math.max(16, targetRect.top));
    } else if (place === 'left' && targetRect.left - 14 - cardW > 12) {
      cardLeft = targetRect.left - 14 - cardW;
      cardTop = Math.min(vh - cardH - 16, Math.max(16, targetRect.top));
    } else if (place === 'top' && targetRect.top - 14 - cardH > 12) {
      cardTop = targetRect.top - 14 - cardH;
      cardLeft = Math.min(vw - cardW - 16, Math.max(16, targetRect.left));
    } else if (targetRect.top + targetRect.height + 14 + cardH < vh) {
      cardTop = targetRect.top + targetRect.height + 14;
      cardLeft = Math.min(vw - cardW - 16, Math.max(16, targetRect.left));
    } else {
      cardTop = Math.max(16, targetRect.top - cardH - 14);
      cardLeft = Math.min(vw - cardW - 16, Math.max(16, targetRect.left));
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={pickText(step.title, locale)}
      data-tour-overlay="true"
      className="fixed inset-0"
      style={{ zIndex: 9500, pointerEvents: 'auto' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) exitDemo();
      }}
    >
      {/* Dim backdrop with spotlight hole via SVG mask */}
      <svg
        className="pointer-events-none fixed inset-0 h-full w-full"
        width={vw}
        height={vh}
      >
        <defs>
          <mask id="fb-tour-spotlight-mask">
            <rect x="0" y="0" width={vw} height={vh} fill="white" />
            {targetRect ? (
              <rect
                x={targetRect.left}
                y={targetRect.top}
                width={targetRect.width}
                height={targetRect.height}
                rx="12"
                ry="12"
                fill="black"
              />
            ) : null}
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width={vw}
          height={vh}
          fill="rgba(10, 14, 24, 0.56)"
          mask="url(#fb-tour-spotlight-mask)"
        />
      </svg>

      {targetRect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl"
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
            border: '2px solid var(--fb-primary)',
            boxShadow: '0 0 0 4px rgba(91, 106, 240, 0.25)',
            transition: 'top 180ms ease, left 180ms ease, width 180ms ease, height 180ms ease',
          }}
        />
      ) : null}

      <div
        className="fixed flex flex-col gap-2.5 rounded-[var(--fb-radius-card)] p-4 shadow-2xl"
        style={{
          top: cardTop,
          left: cardLeft,
          width: cardW,
          background: 'var(--fb-surface-container-high, var(--fb-surface-container))',
          border: '1px solid var(--fb-card-border, var(--fb-outline-variant))',
          color: 'var(--fb-on-surface)',
          backdropFilter: 'blur(24px) saturate(160%)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <Badge variant="accent" className="tabular-nums text-[10px]">
            {stepIndex + 1} / {steps.length}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={exitDemo}
            aria-label={isVi ? 'Thoát hướng dẫn' : 'Close tour'}
          >
            <X size={13} />
          </Button>
        </div>

        <h4 className="m-0 text-sm font-semibold">{pickText(step.title, locale)}</h4>
        <p
          className="m-0 text-xs leading-relaxed"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {pickText(step.body, locale)}
        </p>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span
            className="text-[10px]"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            ← / → · Esc
          </span>
          <div className="flex items-center gap-1.5">
            {stepIndex > 0 ? (
              <Button variant="secondary" size="sm" onClick={prevStep}>
                <ArrowLeft size={12} />
                {isVi ? 'Trước' : 'Back'}
              </Button>
            ) : null}
            <Button variant="primary" size="sm" onClick={nextStep}>
              {stepIndex === steps.length - 1 ? (
                <>
                  <Check size={12} />
                  {isVi ? 'Hoàn tất' : 'Done'}
                </>
              ) : (
                <>
                  {isVi ? 'Tiếp' : 'Next'}
                  <ArrowRight size={12} />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
