import { Link } from 'react-router-dom';

export function Logo() {
  return (
    <Link to="/" className="group flex items-center gap-2.5" aria-label="YouTube TypeRacer home">
      <svg viewBox="0 0 32 32" className="h-8 w-8" aria-hidden>
        <rect width="32" height="32" rx="7" className="fill-surface-2 transition-colors group-hover:fill-line" />
        <path d="M12 10.5v11l9-5.5z" className="fill-accent" />
        <rect x="8" y="24" width="16" height="2" rx="1" className="fill-text" />
      </svg>
      <span className="text-lg font-medium tracking-tight text-text">
        youtube<span className="text-accent">type</span>racer
      </span>
    </Link>
  );
}
