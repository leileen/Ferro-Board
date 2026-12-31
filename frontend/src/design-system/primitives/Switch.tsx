import { useId } from 'react';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  'aria-label'?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  'aria-label': ariaLabel,
}: SwitchProps) {
  const id = useId();

  return (
    <div className="inline-flex items-center gap-3">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => onCheckedChange(!checked)}
        className="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        style={{
          borderRadius: 'var(--fb-radius-pill)',
          background: checked ? 'var(--fb-primary)' : 'var(--fb-switch-off-bg)',
          border: checked
            ? '1px solid transparent'
            : '1px solid var(--fb-switch-off-border)',
          transitionDuration: 'var(--fb-duration-fast)',
          transitionTimingFunction: 'var(--fb-ease-spatial)',
        }}
      >
        <span
          aria-hidden="true"
          className="inline-block h-4 w-4 rounded-full shadow-sm transition-transform"
          style={{
            background: checked
              ? 'var(--fb-switch-thumb-on)'
              : 'var(--fb-switch-thumb-off)',
            transform: checked ? 'translateX(22px)' : 'translateX(3px)',
            transitionDuration: 'var(--fb-duration-fast)',
            transitionTimingFunction: 'var(--fb-ease-spatial)',
          }}
        />
      </button>

      {label || description ? (
        <label htmlFor={id} className="cursor-pointer select-none">
          {label ? (
            <span
              className="block text-sm font-medium leading-tight"
              style={{ color: 'var(--fb-on-surface)' }}
            >
              {label}
            </span>
          ) : null}
          {description ? (
            <span
              className="block text-xs"
              style={{ color: 'var(--fb-on-surface-variant)' }}
            >
              {description}
            </span>
          ) : null}
        </label>
      ) : null}
    </div>
  );
}
