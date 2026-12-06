import type { ReactNode } from 'react';

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.5rem] items-center justify-center rounded border border-line bg-surface-2 px-1.5 py-0.5 font-mono text-[0.7rem] text-sub-alt">
      {children}
    </kbd>
  );
}
