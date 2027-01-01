import { useEffect, useRef, useState } from 'react';
import { Keyboard, RotateCcw } from 'lucide-react';

import { Button } from '@/design-system/primitives';
import { useT } from '@/i18n';
import * as api from '@/lib/tauri';

export interface HotkeyValidationResult {
  ok: boolean;
  errorCode?: 'empty' | 'needs-modifier' | 'blocked-system' | 'conflict';
  conflictWith?: string;
}

const BLOCKED_SYSTEM_COMBOS = new Set([
  'alt+f4',
  'alt+tab',
  'ctrl+c',
  'ctrl+v',
  'ctrl+x',
  'ctrl+a',
  'ctrl+z',
  'ctrl+y',
  'meta+l',
  'win+l',
  'super+l',
  'ctrl+alt+delete',
  'ctrl+alt+del',
]);

export function normalizeHotkeyCombo(combo: string): string {
  const parts = combo
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const modifiers: string[] = [];
  let key = '';
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === 'ctrl' || lower === 'control' || lower === 'cmdorctrl') {
      if (!modifiers.includes('Ctrl')) modifiers.push('Ctrl');
    } else if (lower === 'alt' || lower === 'option') {
      if (!modifiers.includes('Alt')) modifiers.push('Alt');
    } else if (lower === 'shift') {
      if (!modifiers.includes('Shift')) modifiers.push('Shift');
    } else if (lower === 'win' || lower === 'meta' || lower === 'super' || lower === 'cmd') {
      if (!modifiers.includes('Win')) modifiers.push('Win');
    } else {
      key =
        part.length === 1
          ? part.toUpperCase()
          : /^f\d+$/i.test(part)
            ? part.toUpperCase()
            : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    }
  }
  return key ? [...modifiers, key].join('+') : modifiers.join('+');
}

export function validateHotkeyCombo(
  rawCombo: string,
  existingCombos: { label: string; combo: string }[] = [],
): HotkeyValidationResult {
  const normalized = normalizeHotkeyCombo(rawCombo);
  if (!normalized) {
    return { ok: false, errorCode: 'empty' };
  }
  const lower = normalized.toLowerCase();
  if (BLOCKED_SYSTEM_COMBOS.has(lower)) {
    return { ok: false, errorCode: 'blocked-system' };
  }
  const parts = normalized.split('+');
  const hasModifier = parts.some((p) =>
    ['Ctrl', 'Alt', 'Shift', 'Win'].includes(p),
  );
  const hasNonModifier = parts.some(
    (p) => !['Ctrl', 'Alt', 'Shift', 'Win'].includes(p),
  );
  if (!hasModifier || !hasNonModifier) {
    return { ok: false, errorCode: 'needs-modifier' };
  }
  const conflict = existingCombos.find(
    (item) =>
      normalizeHotkeyCombo(item.combo).toLowerCase() === lower && item.combo.trim() !== '',
  );
  if (conflict) {
    return { ok: false, errorCode: 'conflict', conflictWith: conflict.label };
  }
  return { ok: true };
}

function eventToCombo(event: KeyboardEvent): string | null {
  const key = event.key;
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(key)) {
    return null;
  }
  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.altKey) parts.push('Alt');
  if (event.shiftKey) parts.push('Shift');
  if (event.metaKey) parts.push('Win');

  let keyName = key;
  if (key === ' ') keyName = 'Space';
  else if (key === 'ArrowUp') keyName = 'Up';
  else if (key === 'ArrowDown') keyName = 'Down';
  else if (key === 'ArrowLeft') keyName = 'Left';
  else if (key === 'ArrowRight') keyName = 'Right';
  else if (key.length === 1) keyName = key.toUpperCase();

  parts.push(keyName);
  return parts.join('+');
}

interface HotkeyRecorderProps {
  value: string;
  otherCombos: { label: string; combo: string }[];
  onApply: (combo: string) => Promise<void> | void;
  ariaLabel: string;
  presets?: string[];
}

export function HotkeyRecorder({
  value,
  otherCombos,
  onApply,
  ariaLabel,
  presets = [],
}: HotkeyRecorderProps) {
  const t = useT();
  const [recording, setRecording] = useState(false);
  const [draft, setDraft] = useState(value);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const suspendedRef = useRef(false);

  useEffect(() => {
    if (!recording) setDraft(value);
  }, [value, recording]);

  const suspendOnce = () => {
    if (!suspendedRef.current) {
      suspendedRef.current = true;
      void api.suspendGlobalShortcuts();
    }
  };

  const resumeIfSuspended = () => {
    if (suspendedRef.current) {
      suspendedRef.current = false;
      void api.resumeGlobalShortcuts();
    }
  };

  useEffect(() => {
    return () => {
      resumeIfSuspended();
    };
  }, []);

  const formatValidationError = (res: HotkeyValidationResult): string => {
    if (res.errorCode === 'blocked-system') return t('hotkey.errorBlocked');
    if (res.errorCode === 'needs-modifier') return t('hotkey.errorModifier');
    if (res.errorCode === 'conflict') {
      return t('hotkey.errorConflict', { name: res.conflictWith ?? '' });
    }
    return t('hotkey.errorEmpty');
  };

  const handleCancel = () => {
    setRecording(false);
    setDraft(value);
    setErrorMsg(null);
    resumeIfSuspended();
  };

  const handleCommit = async (nextRaw: string) => {
    const check = validateHotkeyCombo(nextRaw, otherCombos);
    if (!check.ok) {
      setErrorMsg(formatValidationError(check));
      return;
    }
    const normalized = normalizeHotkeyCombo(nextRaw);
    setErrorMsg(null);
    setRecording(false);
    await onApply(normalized);
    suspendedRef.current = false;
    await api.resumeGlobalShortcuts();
  };

  const isDirty = normalizeHotkeyCombo(draft) !== normalizeHotkeyCombo(value);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex min-w-[12rem] flex-1 items-center">
          <Keyboard
            size={13}
            className="pointer-events-none absolute left-2.5"
            style={{ color: recording ? 'var(--fb-primary)' : 'var(--fb-on-surface-variant)' }}
          />
          <input
            type="text"
            value={draft}
            aria-label={ariaLabel}
            readOnly={recording}
            placeholder={recording ? t('hotkey.pressKeys') : 'Ctrl+Shift+Space'}
            onFocus={() => {
              setRecording(true);
              setErrorMsg(null);
              suspendOnce();
            }}
            onKeyDown={(e) => {
              if (!recording) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                handleCancel();
                return;
              }
              if (e.key === 'Enter' && draft.trim()) {
                e.preventDefault();
                void handleCommit(draft);
                return;
              }
              e.preventDefault();
              const combo = eventToCombo(e.nativeEvent);
              if (combo) {
                setDraft(combo);
                const check = validateHotkeyCombo(combo, otherCombos);
                setErrorMsg(check.ok ? null : formatValidationError(check));
              }
            }}
            onChange={(e) => {
              setDraft(e.target.value);
              setErrorMsg(null);
            }}
            className="fb-input h-8 w-full pl-8 pr-2.5 font-mono text-xs"
            style={
              recording
                ? {
                    borderColor: 'var(--fb-primary)',
                    boxShadow: '0 0 0 2px var(--fb-focus-ring-soft)',
                  }
                : undefined
            }
          />
        </div>

        <Button
          variant="primary"
          size="sm"
          disabled={!isDirty && !recording}
          onClick={() => void handleCommit(draft)}
        >
          {t('settings.quickCaptureApply')}
        </Button>

        {recording || isDirty ? (
          <Button variant="ghost" size="sm" onClick={handleCancel}>
            <RotateCcw size={12} />
            {t('common.cancel')}
          </Button>
        ) : null}
      </div>

      {recording ? (
        <p className="m-0 text-[11px]" style={{ color: 'var(--fb-primary)' }}>
          {t('hotkey.suspendedHint')}
        </p>
      ) : null}

      {presets.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((preset) => (
            <Button
              key={preset}
              variant={value === preset ? 'tonal' : 'secondary'}
              size="sm"
              className="h-6 px-2 font-mono text-[10px]"
              onClick={() => void handleCommit(preset)}
            >
              {preset}
            </Button>
          ))}
        </div>
      ) : null}

      {errorMsg ? (
        <p role="alert" className="m-0 text-xs" style={{ color: 'var(--fb-error)' }}>
          {errorMsg}
        </p>
      ) : null}
    </div>
  );
}
