import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { Logo } from './Logo';

export function Header() {
  const { user, oauthEnabled, loading, login, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  return (
    <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
      <Logo />
      <div className="flex items-center gap-3">
        {loading ? (
          <div className="h-9 w-24 animate-pulse rounded-lg bg-surface" />
        ) : user ? (
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-sub-alt transition-colors hover:bg-surface hover:text-text"
              aria-haspopup="menu"
              aria-expanded={open}
            >
              {user.picture ? (
                <img src={user.picture} alt="" referrerPolicy="no-referrer" className="h-7 w-7 rounded-full" />
              ) : (
                <span className="grid h-7 w-7 place-items-center rounded-full bg-surface-2 text-xs">{user.name[0]}</span>
              )}
              <span className="hidden sm:inline">{user.name}</span>
            </button>
            {open && (
              <div role="menu" className="absolute right-0 z-20 mt-2 w-56 animate-fade-in rounded-lg border border-line bg-surface p-1 shadow-xl">
                <div className="truncate px-3 py-2 text-xs text-sub">{user.email}</div>
                <button
                  role="menuitem"
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void logout();
                  }}
                  className="w-full rounded-md px-3 py-2 text-left text-sm text-text hover:bg-surface-2"
                >
                  Sign out
                </button>
              </div>
            )}
          </div>
        ) : oauthEnabled ? (
          <GoogleButton onClick={login} />
        ) : null}
      </div>
    </header>
  );
}

export function GoogleButton({ onClick, label = 'Sign in with Google' }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-2.5 rounded-lg border border-line bg-surface px-4 py-2 text-sm text-text transition-colors hover:border-sub hover:bg-surface-2"
    >
      <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden>
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {label}
    </button>
  );
}
