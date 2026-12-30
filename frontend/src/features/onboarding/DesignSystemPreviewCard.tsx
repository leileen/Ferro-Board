import { Check, Layers, Sparkles } from 'lucide-react';

import { hexToRgb, mixHex } from '@/design-system/spaceTheme';
import type { DesignSystem } from '@/lib/types';

interface DesignSystemPreviewCardProps {
  kind: DesignSystem;
  selected: boolean;
  isDark: boolean;
  accentHex: string;
  title: string;
  description: string;
  onSelect: () => void;
}

function rgba(hex: string, alpha: number): string {
  const rgb = hexToRgb(hex) ?? [0.35, 0.34, 0.84];
  return `rgba(${Math.round(rgb[0] * 255)}, ${Math.round(rgb[1] * 255)}, ${Math.round(rgb[2] * 255)}, ${alpha})`;
}

export function DesignSystemPreviewCard({
  kind,
  selected,
  isDark,
  accentHex,
  title,
  description,
  onSelect,
}: DesignSystemPreviewCardProps) {
  const isGlass = kind === 'liquid-glass';
  const accentSoft = isDark ? mixHex(accentHex, '#181A26', 0.65) : mixHex(accentHex, '#FFFFFF', 0.82);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className="fb-btn group flex w-full cursor-pointer flex-col gap-3 p-3 text-left"
      style={{
        background: 'var(--fb-card-bg)',
        border: selected
          ? '2px solid var(--fb-primary)'
          : '1px solid var(--fb-outline-variant)',
        borderRadius: 'var(--fb-radius-card)',
        boxShadow: selected
          ? '0 0 0 3px var(--fb-focus-ring-soft), var(--fb-shadow-elevated)'
          : 'var(--fb-shadow-card)',
      }}
    >
      {/* Live Mini-UI Board Thumbnail */}
      <div
        className="relative aspect-[16/10] w-full overflow-hidden rounded-xl"
        style={
          isGlass
            ? {
                background: isDark
                  ? `radial-gradient(circle at 18% 20%, ${rgba(accentHex, 0.72)}, transparent 58%), radial-gradient(circle at 86% 24%, rgba(14, 165, 233, 0.56), transparent 56%), radial-gradient(circle at 55% 88%, rgba(168, 85, 247, 0.48), transparent 60%), #0a0d18`
                  : `radial-gradient(circle at 18% 20%, ${rgba(accentHex, 0.52)}, transparent 58%), radial-gradient(circle at 86% 24%, rgba(56, 189, 248, 0.55), transparent 56%), radial-gradient(circle at 55% 88%, rgba(192, 132, 252, 0.42), transparent 60%), #e9effc`,
                padding: '8px',
              }
            : {
                background: isDark
                  ? mixHex('#111218', accentHex, 0.08)
                  : mixHex('#F6F7FC', accentHex, 0.06),
              }
        }
      >
        {isGlass ? (
          /* Floating Glass Islands Mini-Board */
          <div className="flex h-full w-full flex-col gap-1.5">
            {/* Floating Header Island */}
            <div
              className="flex h-5 items-center justify-between px-2"
              style={{
                borderRadius: '8px',
                background: isDark ? 'rgba(28, 31, 44, 0.52)' : 'rgba(255, 255, 255, 0.58)',
                border: isDark
                  ? '1px solid rgba(255, 255, 255, 0.24)'
                  : '1px solid rgba(255, 255, 255, 0.82)',
                backdropFilter: 'blur(8px)',
                boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.45)',
              }}
            >
              <div className="flex items-center gap-1">
                <span
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ background: accentHex }}
                />
                <span
                  className="h-1.5 w-9 rounded-full"
                  style={{
                    background: isDark
                      ? 'rgba(255,255,255,0.48)'
                      : 'rgba(15,23,42,0.38)',
                  }}
                />
              </div>
              <span
                className="h-2.5 w-8 rounded-full"
                style={{
                  background: accentHex,
                  boxShadow: `0 0 8px ${rgba(accentHex, 0.55)}`,
                }}
              />
            </div>

            <div className="flex min-h-0 flex-1 gap-1.5">
              {/* Floating Glass Sidebar */}
              <div
                className="flex w-11 flex-col gap-1 p-1.5"
                style={{
                  borderRadius: '9px',
                  background: isDark ? 'rgba(28, 31, 44, 0.48)' : 'rgba(255, 255, 255, 0.52)',
                  border: isDark
                    ? '1px solid rgba(255, 255, 255, 0.22)'
                    : '1px solid rgba(255, 255, 255, 0.78)',
                  backdropFilter: 'blur(8px)',
                }}
              >
                <span
                  className="h-2.5 w-full rounded-md"
                  style={{
                    background: rgba(accentHex, isDark ? 0.34 : 0.22),
                    border: `1px solid ${rgba(accentHex, 0.48)}`,
                  }}
                />
                <span
                  className="h-1.5 w-4/5 rounded-full"
                  style={{
                    background: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.16)',
                  }}
                />
                <span
                  className="h-1.5 w-3/4 rounded-full"
                  style={{
                    background: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.14)',
                  }}
                />
              </div>

              {/* Two Floating Glass Columns */}
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
                {[2, 1].map((cardCount, colIdx) => (
                  <div
                    key={colIdx}
                    className="flex flex-col gap-1 p-1.5"
                    style={{
                      borderRadius: '9px',
                      background: isDark
                        ? 'rgba(28, 31, 44, 0.44)'
                        : 'rgba(255, 255, 255, 0.48)',
                      border: isDark
                        ? '1px solid rgba(255, 255, 255, 0.2)'
                        : '1px solid rgba(255, 255, 255, 0.76)',
                      backdropFilter: 'blur(8px)',
                    }}
                  >
                    <span
                      className="mb-0.5 h-1.5 w-8 rounded-full"
                      style={{
                        background: isDark ? 'rgba(255,255,255,0.38)' : 'rgba(15,23,42,0.32)',
                      }}
                    />
                    {Array.from({ length: cardCount }).map((_, idx) => (
                      <div
                        key={idx}
                        className="flex flex-col gap-1 rounded-md p-1.5"
                        style={{
                          background: isDark
                            ? 'rgba(255, 255, 255, 0.14)'
                            : 'rgba(255, 255, 255, 0.76)',
                          border: isDark
                            ? '1px solid rgba(255, 255, 255, 0.2)'
                            : '1px solid rgba(255, 255, 255, 0.9)',
                        }}
                      >
                        <span
                          className="h-1.5 w-4/5 rounded-full"
                          style={{
                            background: isDark ? 'rgba(255,255,255,0.68)' : 'rgba(15,23,42,0.48)',
                          }}
                        />
                        <span
                          className="h-1 w-1/2 rounded-full"
                          style={{
                            background: colIdx === 0 && idx === 0 ? accentHex : isDark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.2)',
                          }}
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Borderless Tonal Material 3 Expressive Mini-Board */
          <div className="flex h-full w-full flex-col">
            {/* Edge-to-edge Tonal Header */}
            <div
              className="flex h-6 items-center justify-between px-2.5"
              style={{
                background: isDark
                  ? mixHex('#181a24', accentHex, 0.1)
                  : mixHex('#eef0fa', accentHex, 0.1),
              }}
            >
              <div className="flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ background: accentHex }}
                />
                <span
                  className="h-1.5 w-10 rounded-full"
                  style={{
                    background: isDark ? '#d8dcf0' : '#2a2f45',
                  }}
                />
              </div>
              <span
                className="h-3 w-10 rounded-full"
                style={{ background: accentHex }}
              />
            </div>

            <div className="flex min-h-0 flex-1">
              {/* Edge-to-edge Tonal Sidebar */}
              <div
                className="flex w-12 flex-col gap-1.5 p-1.5"
                style={{
                  background: isDark
                    ? mixHex('#181a24', accentHex, 0.1)
                    : mixHex('#eef0fa', accentHex, 0.1),
                }}
              >
                <span
                  className="h-3 w-full rounded-full"
                  style={{ background: accentSoft }}
                />
                <span
                  className="h-1.5 w-4/5 rounded-full"
                  style={{
                    background: isDark ? '#3a3f57' : '#c6cbe0',
                  }}
                />
                <span
                  className="h-1.5 w-3/4 rounded-full"
                  style={{
                    background: isDark ? '#31364c' : '#d2d7ea',
                  }}
                />
              </div>

              {/* Large-radius Borderless Tonal Lanes */}
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 p-2">
                {[2, 1].map((cardCount, colIdx) => (
                  <div
                    key={colIdx}
                    className="flex flex-col gap-1.5 p-1.5"
                    style={{
                      borderRadius: '11px',
                      background: isDark
                        ? mixHex('#202332', accentHex, 0.12)
                        : mixHex('#e5e8f6', accentHex, 0.13),
                    }}
                  >
                    <span
                      className="h-1.5 w-9 rounded-full"
                      style={{
                        background: isDark ? '#b8bed8' : '#3a405a',
                      }}
                    />
                    {Array.from({ length: cardCount }).map((_, idx) => (
                      <div
                        key={idx}
                        className="flex flex-col gap-1 p-1.5"
                        style={{
                          borderRadius: '8px',
                          background: isDark
                            ? mixHex('#2b2f42', accentHex, 0.1)
                            : '#FFFFFF',
                        }}
                      >
                        <span
                          className="h-1.5 w-4/5 rounded-full"
                          style={{
                            background: isDark ? '#e6e9f7' : '#2b3048',
                          }}
                        />
                        <span
                          className="h-1.5 w-2/5 rounded-full"
                          style={{
                            background: colIdx === 0 && idx === 0 ? accentHex : accentSoft,
                          }}
                        />
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Selected Badge */}
        {selected ? (
          <span
            className="absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full shadow-sm"
            style={{
              background: 'var(--fb-primary)',
              color: 'var(--fb-on-primary)',
            }}
          >
            <Check size={12} strokeWidth={3} />
          </span>
        ) : null}
      </div>

      {/* Label & Description */}
      <div className="flex flex-col gap-0.5 px-0.5">
        <div
          className="flex items-center gap-1.5 text-sm font-semibold"
          style={{ color: 'var(--fb-on-surface)' }}
        >
          {isGlass ? <Layers size={14} /> : <Sparkles size={14} />}
          <span>{title}</span>
        </div>
        <p
          className="m-0 text-xs leading-snug"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {description}
        </p>
      </div>
    </button>
  );
}
