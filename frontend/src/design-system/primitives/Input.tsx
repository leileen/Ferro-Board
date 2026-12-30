import { useId, type InputHTMLAttributes, type ReactNode } from 'react';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  leadingIcon?: ReactNode;
  trailing?: ReactNode;
}

export function Input({
  label,
  hint,
  error,
  leadingIcon,
  trailing,
  id,
  className = '',
  style,
  ...props
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint || error ? `${inputId}-desc` : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label
          htmlFor={inputId}
          className="text-xs font-medium"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {label}
        </label>
      ) : null}

      <div className="relative flex items-center">
        {leadingIcon ? (
          <span
            className="pointer-events-none absolute left-3 flex items-center"
            style={{ color: 'var(--fb-on-surface-variant)' }}
          >
            {leadingIcon}
          </span>
        ) : null}
        <input
          id={inputId}
          aria-invalid={Boolean(error)}
          aria-describedby={hintId}
          className={`fb-input h-9 w-full text-sm ${leadingIcon ? 'pl-9' : 'pl-3'} ${trailing ? 'pr-10' : 'pr-3'} ${className}`}
          style={{
            color: 'var(--fb-on-surface)',
            ...(error ? { borderColor: 'var(--fb-error)' } : null),
            ...style,
          }}
          {...props}
        />
        {trailing ? (
          <span className="absolute right-2 flex items-center">{trailing}</span>
        ) : null}
      </div>

      {error ? (
        <p
          id={hintId}
          className="text-xs"
          style={{ color: 'var(--fb-error)' }}
        >
          {error}
        </p>
      ) : hint ? (
        <p
          id={hintId}
          className="text-xs"
          style={{ color: 'var(--fb-on-surface-variant)' }}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}
