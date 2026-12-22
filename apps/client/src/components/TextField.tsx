import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { useT } from '../i18n';
import { Icon } from './Icon';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  /** Translated error message; marks the field invalid. */
  error?: string | undefined;
  hint?: ReactNode;
  /** Shows a check mark when the value passed live validation. */
  valid?: boolean;
  /** Extra content under the input (rule lists, strength meters). */
  children?: ReactNode;
  labelAside?: ReactNode;
}

export function TextField({
  label,
  error,
  hint,
  valid = false,
  type = 'text',
  children,
  labelAside,
  ...inputProps
}: TextFieldProps) {
  const id = useId();
  const t = useT();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === 'password';
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ');

  return (
    <div className={`field${error ? ' field--invalid' : valid ? ' field--valid' : ''}`}>
      <label className="field__label" htmlFor={id}>
        <span>{label}</span>
        {labelAside}
      </label>
      <div className="field__control">
        <input
          id={id}
          className={`field__input${isPassword ? ' field__input--with-action' : ''}`}
          type={isPassword && revealed ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          {...inputProps}
        />
        {isPassword ? (
          <button
            type="button"
            className="icon-btn field__action"
            onClick={() => setRevealed((value) => !value)}
            aria-label={revealed ? t('common.hidePassword') : t('common.showPassword')}
            aria-pressed={revealed}
          >
            <Icon name={revealed ? 'eyeOff' : 'eye'} size={18} />
          </button>
        ) : (
          valid &&
          !error && (
            <span className="field__status">
              <Icon name="check" size={18} />
            </span>
          )
        )}
      </div>
      {error ? (
        <p className="field__error" id={`${id}-error`} role="alert">
          <Icon name="alert" size={14} />
          {error}
        </p>
      ) : (
        hint && (
          <p className="field__hint" id={`${id}-hint`}>
            {hint}
          </p>
        )
      )}
      {children}
    </div>
  );
}
