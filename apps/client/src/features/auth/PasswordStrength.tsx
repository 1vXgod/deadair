import { useT } from '../../i18n';
import { passwordStrength } from './password-strength';

const LABEL_KEYS = {
  1: 'auth.register.strength.weak',
  2: 'auth.register.strength.fair',
  3: 'auth.register.strength.strong',
} as const;

export function PasswordStrength({ password }: { password: string }) {
  const t = useT();
  const level = passwordStrength(password);
  if (level === 0) return null;
  const label = t(LABEL_KEYS[level]);
  return (
    <div className="strength" data-level={level} aria-live="polite">
      <span className="strength__bar" />
      <span className="strength__bar" />
      <span className="strength__bar" />
      <span aria-label={t('auth.register.strengthLabel', { strength: label })}>{label}</span>
    </div>
  );
}
