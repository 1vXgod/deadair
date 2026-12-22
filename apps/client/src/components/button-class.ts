export interface ButtonStyle {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  block?: boolean;
}

/** Button classes, also used to style links that look like buttons. */
export function buttonClass({ variant = 'secondary', size = 'md', block = false }: ButtonStyle) {
  return [
    'btn',
    variant !== 'secondary' && `btn--${variant}`,
    size !== 'md' && `btn--${size}`,
    block && 'btn--block',
  ]
    .filter(Boolean)
    .join(' ');
}
