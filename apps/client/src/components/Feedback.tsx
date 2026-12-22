import type { ReactNode } from 'react';
import { Icon } from './Icon';

export function Alert({
  tone,
  children,
}: {
  tone: 'error' | 'success' | 'info';
  children: ReactNode;
}) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={tone === 'error' ? 'alert' : tone === 'success' ? 'check' : 'info'} size={18} />
      <div>{children}</div>
    </div>
  );
}

export function Spinner({ large = false, label }: { large?: boolean; label?: string }) {
  return (
    <span role="status" aria-live="polite" style={{ display: 'inline-flex' }}>
      <span className={`spinner${large ? ' spinner--lg' : ''}`} aria-hidden="true" />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

export function StatePanel({
  tone = 'neutral',
  icon,
  title,
  children,
}: {
  tone?: 'neutral' | 'success' | 'error';
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="state-panel">
      <div
        className={`state-panel__icon${tone !== 'neutral' ? ` state-panel__icon--${tone}` : ''}`}
      >
        {icon}
      </div>
      <h1 style={{ fontSize: 28 }}>{title}</h1>
      {children}
    </div>
  );
}
