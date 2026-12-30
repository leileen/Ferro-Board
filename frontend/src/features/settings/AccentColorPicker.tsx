import { useEffect, useState } from 'react';
import { Check, Palette } from 'lucide-react';

import {
  ACCENT_PRESETS,
  isValidHex,
  normalizeHex,
} from '@/design-system/spaceTheme';
import { Button, Tooltip } from '@/design-system/primitives';
import { useT } from '@/i18n';
import { useSettingsStore } from '@/stores/useSettingsStore';

interface AccentColorPickerProps {
  compact?: boolean;
}

export function AccentColorPicker({ compact = false }: AccentColorPickerProps) {
  const t = useT();
  const accent = useSettingsStore((s) => s.accent);
  const setAccent = useSettingsStore((s) => s.setAccent);

  const [hexDraft, setHexDraft] = useState(accent.customHex);

  useEffect(() => {
    setHexDraft(accent.customHex);
  }, [accent.customHex]);

  const trimmed = hexDraft.trim();
  const hexValid = isValidHex(trimmed);

  const handleHexChange = (value: string) => {
    setHexDraft(value);
    if (isValidHex(value.trim())) {
      setAccent({ mode: 'custom', customHex: normalizeHex(value.trim()) });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Mode selector */}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={accent.mode === 'project' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setAccent({ mode: 'project' })}
        >
          {t('accent.mode.project')}
        </Button>
        <Button
          variant={accent.mode === 'custom' ? 'primary' : 'secondary'}
          size="sm"
          onClick={() => setAccent({ mode: 'custom' })}
        >
          <Palette size={13} />
          {t('accent.mode.custom')}
        </Button>
      </div>

      {/* Swatches + Color Picker */}
      <div className="flex flex-wrap items-center gap-2">
        {ACCENT_PRESETS.map((preset) => {
          const isSelected =
            accent.mode === 'custom' &&
            normalizeHex(accent.customHex) === normalizeHex(preset.hex);
          const name = t(preset.nameKey);
          return (
            <Tooltip key={preset.id} content={`${name} (${preset.hex})`}>
              <button
                type="button"
                aria-label={name}
                aria-pressed={isSelected}
                onClick={() =>
                  setAccent({ mode: 'custom', customHex: preset.hex })
                }
                className="fb-btn relative flex cursor-pointer items-center justify-center rounded-full"
                style={{
                  width: compact ? 28 : 32,
                  height: compact ? 28 : 32,
                  background: preset.hex,
                  border: isSelected
                    ? '2px solid var(--fb-on-surface)'
                    : '2px solid rgba(255,255,255,0.45)',
                  boxShadow: isSelected
                    ? '0 0 0 3px var(--fb-focus-ring-soft)'
                    : '0 2px 5px rgba(0,0,0,0.16)',
                }}
              >
                {isSelected ? (
                  <Check size={compact ? 13 : 15} color="#FFFFFF" strokeWidth={3} />
                ) : null}
              </button>
            </Tooltip>
          );
        })}

        {/* Custom native color picker + hex input */}
        <div
          className="flex items-center gap-1.5 px-2 py-1"
          style={{
            background: 'var(--fb-input-bg)',
            border: '1px solid var(--fb-input-border)',
            borderRadius: 'var(--fb-radius-control)',
          }}
        >
          <input
            type="color"
            aria-label={t('accent.hexLabel')}
            value={isValidHex(accent.customHex) ? accent.customHex : '#5856D6'}
            onChange={(e) =>
              setAccent({
                mode: 'custom',
                customHex: normalizeHex(e.target.value),
              })
            }
            className="h-6 w-6 cursor-pointer border-0 bg-transparent p-0"
          />
          <input
            type="text"
            aria-label={t('accent.hexLabel')}
            value={hexDraft}
            onChange={(e) => handleHexChange(e.target.value)}
            placeholder="#5856D6"
            maxLength={7}
            className="w-[74px] border-0 bg-transparent font-mono text-xs uppercase outline-none"
            style={{ color: 'var(--fb-on-surface)' }}
          />
        </div>
      </div>

      {!hexValid && trimmed.length > 0 ? (
        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-error)' }}>
          {t('accent.invalidHex')}
        </p>
      ) : null}
    </div>
  );
}
