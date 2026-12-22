import { Link } from 'react-router';

/** The DEAD AIR mark: a warning triangle whose signal has gone flat. */
export function LogoMark({ className = 'logo__mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M32 7 60 56H4L32 7Z"
        fill="none"
        stroke="#e2392b"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <path
        d="M17 43h7l4-13 5 19 4-10h10"
        fill="none"
        stroke="#e7e9ee"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ to = '/', large = false }: { to?: string; large?: boolean }) {
  return (
    <Link to={to} className={`logo${large ? ' logo--large' : ''}`} aria-label="DEAD AIR">
      <LogoMark />
      <span className="logo__text">
        DEAD <span className="logo__air">AIR</span>
      </span>
    </Link>
  );
}
