export type AccentId = 'amber' | 'mint' | 'cyan' | 'rose';

export const ACCENTS: Record<AccentId, { label: string; accent: string; dim: string }> = {
  amber: { label: 'Amber', accent: '#e2b714', dim: '#a8890f' },
  mint: { label: 'Mint', accent: '#5fd4c0', dim: '#3c9c8c' },
  cyan: { label: 'Cyan', accent: '#4cc4f0', dim: '#2f8db0' },
  rose: { label: 'Rose', accent: '#f0769b', dim: '#b2526f' },
};

export function isAccentId(v: unknown): v is AccentId {
  return typeof v === 'string' && v in ACCENTS;
}

/** Swap the accent tokens Tailwind's `accent` utilities read from. */
export function applyAccent(id: AccentId): void {
  const a = ACCENTS[id] ?? ACCENTS.amber;
  const root = document.documentElement.style;
  root.setProperty('--color-accent', a.accent);
  root.setProperty('--color-accent-dim', a.dim);
}
