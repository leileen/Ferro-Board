import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Flag, FolderKanban, Tag, X } from 'lucide-react';

import { useT } from '@/i18n';
import {
  parseSmartTaskInput,
  type SmartTaskParseResult,
  type SmartTokenSpan,
} from '@/lib/smartTaskParser';
import type { Project, TaskLabel } from '@/lib/types';

interface SmartTaskInputProps {
  value: string;
  onChange: (value: string) => void;
  onParsedChange?: (parsed: SmartTaskParseResult) => void;
  onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onFocus?: (event: React.FocusEvent<HTMLInputElement>) => void;
  onBlur?: (event: React.FocusEvent<HTMLInputElement>) => void;
  placeholder?: string;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  labels?: Pick<TaskLabel, 'id' | 'name' | 'color'>[];
  projects?: Pick<Project, 'id' | 'name' | 'key'>[];
  required?: boolean;
  showHint?: boolean;
  compact?: boolean;
  resetToken?: string | number;
}

export function SmartTaskInput({
  value,
  onChange,
  onParsedChange,
  onKeyDown,
  onFocus,
  onBlur,
  placeholder,
  autoFocus,
  inputRef,
  className = 'fb-input h-9 w-full px-3 text-sm',
  style,
  ariaLabel,
  labels = [],
  projects = [],
  required,
  showHint = false,
  compact = false,
  resetToken,
}: SmartTaskInputProps) {
  const t = useT();
  const composingRef = useRef(false);
  const [suppressedIds, setSuppressedIds] = useState<string[]>([]);
  const [stableValue, setStableValue] = useState(value);

  useEffect(() => {
    setSuppressedIds([]);
  }, [resetToken]);

  useEffect(() => {
    if (!composingRef.current) {
      setStableValue(value);
    }
  }, [value]);

  const parsed = useMemo(
    () =>
      parseSmartTaskInput(stableValue, {
        labels,
        projects,
        suppressedTokenIds: suppressedIds,
      }),
    [stableValue, labels, projects, suppressedIds],
  );

  useEffect(() => {
    onParsedChange?.(parsed);
  }, [parsed, onParsedChange]);

  const renderChipLabel = (tok: SmartTokenSpan) => {
    if (tok.kind === 'priority') return t(`priority.${tok.value}` as 'priority.high');
    return tok.displayLabel;
  };

  const renderChipIcon = (kind: SmartTokenSpan['kind']) => {
    if (kind === 'date') return <Calendar size={10} />;
    if (kind === 'priority') return <Flag size={10} />;
    if (kind === 'project') return <FolderKanban size={10} />;
    return <Tag size={10} />;
  };

  return (
    <div className="flex w-full flex-col gap-1.5">
      <input
        ref={inputRef}
        autoFocus={autoFocus}
        required={required}
        value={value}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          setStableValue(e.currentTarget.value);
          onChange(e.currentTarget.value);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          if (!composingRef.current) {
            setStableValue(e.target.value);
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || composingRef.current) return;
          onKeyDown?.(e);
        }}
        onFocus={onFocus}
        onBlur={onBlur}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={className}
        style={style}
      />

      {parsed.tokens.length > 0 ? (
        <div
          className={`flex flex-wrap items-center gap-1 ${compact ? 'pt-0.5' : ''}`}
          aria-live="polite"
        >
          {parsed.tokens.map((tok) => (
            <span
              key={tok.id}
              data-smart-chip={tok.kind}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium"
              style={{
                background:
                  tok.kind === 'priority' && (tok.value === 'urgent' || tok.value === 'high')
                    ? 'var(--fb-warning-container)'
                    : 'var(--fb-primary-container)',
                color:
                  tok.kind === 'priority' && (tok.value === 'urgent' || tok.value === 'high')
                    ? 'var(--fb-on-warning-container)'
                    : 'var(--fb-on-primary-container)',
                borderRadius: 'var(--fb-radius-pill)',
              }}
            >
              {renderChipIcon(tok.kind)}
              <span>{renderChipLabel(tok)}</span>
              <button
                type="button"
                aria-label={t('smartAdd.removeChip', { token: tok.raw })}
                onClick={() =>
                  setSuppressedIds((prev) =>
                    prev.includes(tok.id) ? prev : [...prev, tok.id],
                  )
                }
                className="ml-0.5 inline-flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 opacity-75 hover:opacity-100"
                style={{ color: 'inherit' }}
              >
                <X size={9} />
              </button>
            </span>
          ))}
        </div>
      ) : showHint ? (
        <p
          className="m-0 text-[10px]"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {t('smartAdd.hint')}
        </p>
      ) : null}
    </div>
  );
}
