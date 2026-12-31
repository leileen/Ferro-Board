import { useEffect, useId, useRef } from 'react';

import { prefersReducedMotion } from '@/design-system/motion';
import type { CompanionSkin, DesignSystem, PetState } from '@/lib/types';

export interface PetAvatarProps {
  skin: CompanionSkin;
  state: PetState;
  designSystem: DesignSystem;
  resolvedTheme: 'light' | 'dark';
  size?: number;
  /** 0..1 progress ring value shown during `focus` state */
  progress?: number;
  /** Enables 60fps pointer eye-tracking (automatically disabled when hidden / sleep / reduced motion) */
  interactive?: boolean;
  className?: string;
}

const FLOWER_PATH =
  'M50 8 C58 8 60 18 67 21 C74 24 83 18 88 24 C93 30 86 38 89 45 C92 52 96 58 91 65 C86 72 78 70 73 76 C68 82 70 91 62 93 C54 95 50 86 43 87 C36 88 29 94 23 89 C17 84 22 75 18 68 C14 61 6 58 8 50 C10 42 18 39 20 31 C22 23 18 15 26 12 C34 9 42 16 50 8 Z';

const RING_RADIUS = 43;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function PetAvatar({
  skin,
  state,
  designSystem,
  resolvedTheme,
  size = 68,
  progress = 0,
  interactive = true,
  className = '',
}: PetAvatarProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const rootRef = useRef<HTMLDivElement>(null);
  const pupilsRef = useRef<SVGGElement>(null);
  const isGlass = designSystem === 'liquid-glass';
  const isDark = resolvedTheme === 'dark';

  // Keep global document visibility attr synced so CSS GPU animations pause when hidden
  useEffect(() => {
    const syncVisibility = () => {
      document.documentElement.setAttribute(
        'data-doc-hidden',
        document.hidden ? 'true' : 'false',
      );
    };
    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => document.removeEventListener('visibilitychange', syncVisibility);
  }, []);

  // 60fps cursor eye-tracking directly on SVG transform (zero React re-renders!)
  useEffect(() => {
    if (!interactive || state === 'sleep' || prefersReducedMotion()) {
      if (pupilsRef.current) {
        pupilsRef.current.style.transform = 'translate(0px, 0px)';
      }
      return;
    }

    let rafId = 0;
    let lastX = 0;
    let lastY = 0;
    let active = true;

    const applyLook = () => {
      rafId = 0;
      if (!active || document.hidden || !rootRef.current || !pupilsRef.current) {
        return;
      }
      const rect = rootRef.current.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const vx = lastX - cx;
      const vy = lastY - cy;
      const dist = Math.hypot(vx, vy) || 1;
      const maxOffset = 5.5;
      const strength = Math.min(1, dist / 180) * maxOffset;
      const dx = (vx / dist) * strength;
      const dy = (vy / dist) * strength;
      pupilsRef.current.style.transform = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (document.hidden) return;
      lastX = e.clientX;
      lastY = e.clientY;
      if (!rafId) {
        rafId = window.requestAnimationFrame(applyLook);
      }
    };

    const onPointerLeave = () => {
      if (pupilsRef.current) {
        pupilsRef.current.style.transform = 'translate(0px, 0px)';
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    return () => {
      active = false;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [interactive, state]);

  const wrapperMotion =
    state === 'celebrate'
      ? 'fc-pet-celebrate'
      : state === 'sleep' || state === 'ghost'
        ? ''
        : 'fc-pet-float';

  const clampedProgress = Math.min(1, Math.max(0, progress));
  const ringOffset = RING_CIRCUMFERENCE * (1 - clampedProgress);

  const gradId = `fc-grad-${uid}`;
  const specId = `fc-spec-${uid}`;
  const glowId = `fc-glow-${uid}`;

  // Palette derives from active --fb-primary so every Accent Color & theme adapts automatically
  const eyeColor =
    skin === 'bot'
      ? isDark
        ? '#7ef9ff'
        : '#38f2ff'
      : isGlass
        ? isDark
          ? '#f8fafc'
          : '#0f172a'
        : 'var(--fb-on-primary, #ffffff)';

  const renderEyes = (centerY: number, eyeSpan: number, radius: number) => {
    if (state === 'sleep') {
      return (
        <g stroke={eyeColor} strokeWidth="2.8" strokeLinecap="round" fill="none">
          <path d={`M${50 - eyeSpan - 5} ${centerY} Q${50 - eyeSpan} ${centerY + 4} ${50 - eyeSpan + 5} ${centerY}`} />
          <path d={`M${50 + eyeSpan - 5} ${centerY} Q${50 + eyeSpan} ${centerY + 4} ${50 + eyeSpan + 5} ${centerY}`} />
        </g>
      );
    }

    if (state === 'break' || state === 'celebrate') {
      return (
        <g stroke={eyeColor} strokeWidth="3.2" strokeLinecap="round" fill="none">
          <path d={`M${50 - eyeSpan - 5.5} ${centerY + 2} Q${50 - eyeSpan} ${centerY - 5.5} ${50 - eyeSpan + 5.5} ${centerY + 2}`} />
          <path d={`M${50 + eyeSpan - 5.5} ${centerY + 2} Q${50 + eyeSpan} ${centerY - 5.5} ${50 + eyeSpan + 5.5} ${centerY + 2}`} />
        </g>
      );
    }

    if (state === 'overdue') {
      return (
        <g>
          <g stroke={eyeColor} strokeWidth="2.4" strokeLinecap="round">
            <line x1={50 - eyeSpan - 5} y1={centerY - 6} x2={50 - eyeSpan + 4} y2={centerY - 9} />
            <line x1={50 + eyeSpan - 4} y1={centerY - 9} x2={50 + eyeSpan + 5} y2={centerY - 6} />
          </g>
          <circle cx={50 - eyeSpan} cy={centerY} r={radius * 0.92} fill={eyeColor} />
          <circle cx={50 + eyeSpan} cy={centerY} r={radius * 0.92} fill={eyeColor} />
          <circle cx={50 - eyeSpan + 1.4} cy={centerY - 1.5} r={1.4} fill="#ffffff" opacity="0.9" />
          <circle cx={50 + eyeSpan + 1.4} cy={centerY - 1.5} r={1.4} fill="#ffffff" opacity="0.9" />
        </g>
      );
    }

    if (skin === 'bot') {
      return (
        <g>
          <rect
            x={50 - eyeSpan - 4.5}
            y={centerY - (state === 'focus' ? 3 : 5)}
            width={9}
            height={state === 'focus' ? 6 : 10}
            rx={3.5}
            fill={eyeColor}
          />
          <rect
            x={50 + eyeSpan - 4.5}
            y={centerY - (state === 'focus' ? 3 : 5)}
            width={9}
            height={state === 'focus' ? 6 : 10}
            rx={3.5}
            fill={eyeColor}
          />
        </g>
      );
    }

    return (
      <g>
        <ellipse
          cx={50 - eyeSpan}
          cy={centerY}
          rx={radius}
          ry={state === 'focus' ? radius * 0.78 : radius * 1.15}
          fill={eyeColor}
        />
        <ellipse
          cx={50 + eyeSpan}
          cy={centerY}
          rx={radius}
          ry={state === 'focus' ? radius * 0.78 : radius * 1.15}
          fill={eyeColor}
        />
        <circle cx={50 - eyeSpan + 1.3} cy={centerY - 1.8} r={1.5} fill="#ffffff" opacity="0.88" />
        <circle cx={50 + eyeSpan + 1.3} cy={centerY - 1.8} r={1.5} fill="#ffffff" opacity="0.88" />
      </g>
    );
  };

  const renderMouth = (y: number) => {
    if (state === 'celebrate') {
      return (
        <path
          d={`M43 ${y - 1} Q50 ${y + 7} 57 ${y - 1}`}
          fill="none"
          stroke={eyeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      );
    }
    if (state === 'overdue') {
      return (
        <path
          d={`M45 ${y + 3} Q50 ${y - 2} 55 ${y + 3}`}
          fill="none"
          stroke={eyeColor}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      );
    }
    if (state === 'sleep' || state === 'focus') {
      return (
        <path
          d={`M47 ${y} L53 ${y}`}
          fill="none"
          stroke={eyeColor}
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.7"
        />
      );
    }
    return (
      <path
        d={`M45.5 ${y - 0.5} Q50 ${y + 3.5} 54.5 ${y - 0.5}`}
        fill="none"
        stroke={eyeColor}
        strokeWidth="2.1"
        strokeLinecap="round"
        opacity="0.88"
      />
    );
  };

  const renderOrbBody = () => {
    const isMorphFocus = !isGlass && state === 'focus';
    const isMorphFlower = !isGlass && state === 'celebrate';

    return (
      <g>
        {isMorphFlower ? (
          <path
            d={FLOWER_PATH}
            className="fc-pet-flower-spin"
            fill={`url(#${gradId})`}
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="1.4"
          />
        ) : isMorphFocus ? (
          <rect
            x="17"
            y="17"
            width="66"
            height="66"
            rx="22"
            fill={`url(#${gradId})`}
            stroke="rgba(255,255,255,0.4)"
            strokeWidth="1.4"
          />
        ) : (
          <circle
            cx="50"
            cy="50"
            r="34"
            fill={`url(#${gradId})`}
            stroke={
              isGlass
                ? isDark
                  ? 'rgba(255,255,255,0.58)'
                  : 'rgba(255,255,255,0.88)'
                : 'rgba(255,255,255,0.28)'
            }
            strokeWidth={isGlass ? 2.1 : 1.2}
          />
        )}

        {/* Liquid Glass specular highlight arcs */}
        {isGlass ? (
          <g pointerEvents="none">
            <ellipse
              cx="39"
              cy="31"
              rx="14"
              ry="7.5"
              transform="rotate(-24 39 31)"
              fill={`url(#${specId})`}
            />
            <path
              d="M27 65 A28 28 0 0 0 71 67"
              fill="none"
              stroke="rgba(255,255,255,0.52)"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </g>
        ) : null}

        {/* Blush cheeks in friendly/break/celebrate states */}
        {state === 'break' || state === 'celebrate' || state === 'normal' ? (
          <g opacity="0.28" fill="#ff6b8b">
            <ellipse cx="32" cy="56" rx="4.5" ry="2.6" />
            <ellipse cx="68" cy="56" rx="4.5" ry="2.6" />
          </g>
        ) : null}

        <g
          ref={pupilsRef}
          style={{ transition: 'transform 60ms linear' }}
        >
          {renderEyes(48, 12, 4.4)}
          {renderMouth(58)}
        </g>
      </g>
    );
  };

  const renderBotBody = () => {
    const antennaGlow = state === 'mcp' ? '#f59e0b' : 'var(--fb-primary)';
    return (
      <g>
        {/* Antenna */}
        <line
          x1="50"
          y1="23"
          x2="50"
          y2="13"
          stroke={isDark ? 'rgba(255,255,255,0.65)' : '#475569'}
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle
          cx="50"
          cy="11"
          r={state === 'mcp' ? 5.8 : 4.6}
          fill={antennaGlow}
          stroke="rgba(255,255,255,0.75)"
          strokeWidth="1.2"
        />

        {/* Side ear bolts */}
        <rect x="13" y="42" width="7" height="18" rx="3.5" fill="var(--fb-primary)" opacity="0.9" />
        <rect x="80" y="42" width="7" height="18" rx="3.5" fill="var(--fb-primary)" opacity="0.9" />

        {/* Chassis */}
        <rect
          x="18"
          y="23"
          width="64"
          height="56"
          rx="20"
          fill={`url(#${gradId})`}
          stroke={isGlass ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.28)'}
          strokeWidth={isGlass ? 2 : 1.2}
        />

        {/* Curved dark LED visor */}
        <rect
          x="25"
          y="33"
          width="50"
          height="31"
          rx="12"
          fill="#0b1020"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="1"
        />
        {/* Visor glass reflection */}
        <path
          d="M30 37 H58"
          stroke="rgba(255,255,255,0.28)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        <g ref={pupilsRef} style={{ transition: 'transform 60ms linear' }}>
          {renderEyes(48.5, 11.5, 4.2)}
        </g>

        {/* Bottom status bar */}
        <rect x="38" y="69" width="24" height="4" rx="2" fill="rgba(255,255,255,0.52)" />
      </g>
    );
  };

  const renderCatBody = () => {
    const innerEar = isDark ? 'rgba(255,150,180,0.45)' : 'rgba(255,130,170,0.52)';
    return (
      <g>
        {/* Wagging tail */}
        <path
          d="M73 68 Q91 66 87 49"
          className={state === 'sleep' ? '' : 'fc-pet-tail'}
          fill="none"
          stroke="var(--fb-primary)"
          strokeWidth="7"
          strokeLinecap="round"
        />

        {/* Left ear (subtle twitch) */}
        <g className={state === 'sleep' ? '' : 'fc-pet-ear-twitch'}>
          <path
            d="M23 36 L26 14 L42 29 Z"
            fill={`url(#${gradId})`}
            stroke={isGlass ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.28)'}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path d="M27.5 31 L28.5 21 L36.5 28 Z" fill={innerEar} />
        </g>

        {/* Right ear */}
        <path
          d="M77 36 L74 14 L58 29 Z"
          fill={`url(#${gradId})`}
          stroke={isGlass ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.28)'}
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
        <path d="M72.5 31 L71.5 21 L63.5 28 Z" fill={innerEar} />

        {/* Cat head/body */}
        <ellipse
          cx="50"
          cy="53"
          rx="32"
          ry="29"
          fill={`url(#${gradId})`}
          stroke={isGlass ? 'rgba(255,255,255,0.82)' : 'rgba(255,255,255,0.28)'}
          strokeWidth={isGlass ? 2 : 1.2}
        />

        {isGlass ? (
          <ellipse
            cx="40"
            cy="35"
            rx="12"
            ry="5.5"
            transform="rotate(-18 40 35)"
            fill={`url(#${specId})`}
          />
        ) : null}

        {/* Whiskers */}
        <g stroke={eyeColor} strokeWidth="1.5" strokeLinecap="round" opacity="0.5">
          <line x1="22" y1="54" x2="12" y2="52" />
          <line x1="22" y1="58" x2="13" y2="60" />
          <line x1="78" y1="54" x2="88" y2="52" />
          <line x1="78" y1="58" x2="87" y2="60" />
        </g>

        <g ref={pupilsRef} style={{ transition: 'transform 60ms linear' }}>
          {renderEyes(50, 12, 4.1)}
          {/* Tiny nose + smile */}
          <path d="M47.5 56.5 L52.5 56.5 L50 59.2 Z" fill={eyeColor} opacity="0.85" />
          <path
            d="M45 61 Q47.5 64 50 61 Q52.5 64 55 61"
            fill="none"
            stroke={eyeColor}
            strokeWidth="1.9"
            strokeLinecap="round"
            opacity="0.85"
          />
        </g>
      </g>
    );
  };

  const renderProps = () => (
    <g pointerEvents="none">
      {/* Focus: SVG Progress Ring + Headphones */}
      {state === 'focus' ? (
        <>
          <circle
            cx="50"
            cy="50"
            r={RING_RADIUS}
            fill="none"
            stroke={isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)'}
            strokeWidth="4.2"
          />
          <circle
            cx="50"
            cy="50"
            r={RING_RADIUS}
            fill="none"
            stroke="var(--fb-primary)"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={ringOffset}
            transform="rotate(-90 50 50)"
            style={{ transition: 'stroke-dashoffset 450ms ease' }}
          />
          {/* Over-ear headphones */}
          <path
            d="M19 46 C19 21 81 21 81 46"
            fill="none"
            stroke={isDark ? '#e2e8f0' : '#1e293b'}
            strokeWidth="4.6"
            strokeLinecap="round"
          />
          <rect x="13" y="42" width="11" height="20" rx="5" fill={isDark ? '#f1f5f9' : '#1e293b'} />
          <rect x="76" y="42" width="11" height="20" rx="5" fill={isDark ? '#f1f5f9' : '#1e293b'} />
          <rect x="15.5" y="46" width="4" height="12" rx="2" fill="var(--fb-primary)" />
          <rect x="80.5" y="46" width="4" height="12" rx="2" fill="var(--fb-primary)" />
        </>
      ) : null}

      {/* Break: Steaming coffee mug */}
      {state === 'break' ? (
        <g transform="translate(68, 56)">
          <rect x="0" y="10" width="19" height="17" rx="4" fill="#ffffff" stroke="#94a3b8" strokeWidth="1.4" />
          <path d="M19 14 H22 C25 14 25 22 22 22 H19" fill="none" stroke="#94a3b8" strokeWidth="1.8" />
          <rect x="2.5" y="12.5" width="14" height="3" rx="1.5" fill="#92400e" />
          <path
            d="M6 7 Q4 3 7 0"
            className="fc-pet-steam"
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M12 6 Q14 2 11 -1"
            className="fc-pet-steam"
            style={{ animationDelay: '0.6s' }}
            fill="none"
            stroke="#cbd5e1"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </g>
      ) : null}

      {/* Overdue: Sweat drop */}
      {state === 'overdue' ? (
        <path
          d="M78 24 C83 31 85 35 85 39 A7 7 0 0 1 71 39 C71 35 73 31 78 24 Z"
          className="fc-pet-sweat"
          fill="#38bdf8"
          stroke="#e0f2fe"
          strokeWidth="1.2"
        />
      ) : null}

      {/* Celebrate: Sparkles */}
      {state === 'celebrate' ? (
        <g fill="#fbbf24">
          <path d="M16 20 L18 13 L20 20 L27 22 L20 24 L18 31 L16 24 L9 22 Z" />
          <path d="M84 18 L85.5 13 L87 18 L92 19.5 L87 21 L85.5 26 L84 21 L79 19.5 Z" />
          <circle cx="82" cy="76" r="3" fill="#34d399" />
          <circle cx="18" cy="74" r="2.6" fill="#60a5fa" />
        </g>
      ) : null}

      {/* MCP Active: Dashed halo + lightning badge */}
      {state === 'mcp' ? (
        <>
          <circle
            cx="50"
            cy="50"
            r="44"
            className="fc-pet-mcp-ring"
            fill="none"
            stroke="#f59e0b"
            strokeWidth="2.6"
            strokeDasharray="7 6"
          />
          <circle cx="80" cy="22" r="11" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.8" />
          <path d="M81 14 L74.5 23 H79.5 L78.5 30 L85.5 20.5 H80.5 Z" fill="#ffffff" />
        </>
      ) : null}

      {/* Sleep: Floating Zz */}
      {state === 'sleep' ? (
        <g fill="var(--fb-on-surface-variant, #64748b)" fontWeight="800">
          <text x="68" y="29" fontSize="13" className="fc-pet-zzz">
            Z
          </text>
          <text x="79" y="19" fontSize="10" className="fc-pet-zzz" style={{ animationDelay: '0.8s' }}>
            z
          </text>
        </g>
      ) : null}
    </g>
  );

  return (
    <div
      ref={rootRef}
      className={`relative inline-flex select-none items-center justify-center ${wrapperMotion} ${className}`}
      style={{
        width: size,
        height: size,
        opacity: state === 'ghost' ? 0.32 : 1,
        transition: 'opacity 220ms ease',
        transform: state === 'sleep' ? 'translateY(14%)' : undefined,
      }}
      data-pet-skin={skin}
      data-pet-state={state}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 100 100"
        overflow="visible"
        role="img"
        aria-label={`Ferro ${skin} (${state})`}
      >
        <defs>
          <radialGradient id={gradId} cx="35%" cy="28%" r="72%">
            {isGlass ? (
              <>
                <stop
                  offset="0%"
                  stopColor="rgba(255,255,255,0.88)"
                />
                <stop
                  offset="42%"
                  stopColor="color-mix(in srgb, var(--fb-primary) 58%, transparent)"
                />
                <stop
                  offset="100%"
                  stopColor="color-mix(in srgb, var(--fb-primary) 88%, #0f172a)"
                />
              </>
            ) : (
              <>
                <stop offset="0%" stopColor="color-mix(in srgb, var(--fb-primary) 78%, #ffffff)" />
                <stop offset="100%" stopColor="var(--fb-primary)" />
              </>
            )}
          </radialGradient>
          <linearGradient id={specId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0.06" />
          </linearGradient>
          <filter id={glowId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Ground shadow (hidden when sleeping flush on edge) */}
        {state !== 'sleep' ? (
          <ellipse
            cx="50"
            cy="91"
            rx="22"
            ry="4.2"
            fill={isDark ? 'rgba(0,0,0,0.42)' : 'rgba(15,23,42,0.16)'}
          />
        ) : null}

        {skin === 'bot' ? renderBotBody() : skin === 'cat' ? renderCatBody() : renderOrbBody()}
        {renderProps()}
      </svg>
    </div>
  );
}
