import type { AppPrefs } from '../types';
import { DUCK_POLICIES, SOUND_PACKS } from './sound/policy';
import { applyAccent, isAccentId } from './theme';

export const PREFS_KEY = 'ytr:prefs';

export const DEFAULT_PREFS: AppPrefs = {
  soundPack: 'tactile',
  volume: 0.6,
  muted: false,
  duck: 'duck',
  accent: 'amber',
};

/** Read stored prefs, dropping anything malformed. */
export function readPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return sanitizePrefs(raw ? (JSON.parse(raw) as Partial<AppPrefs>) : {});
  } catch {
    return DEFAULT_PREFS;
  }
}

export function sanitizePrefs(p: Partial<AppPrefs>): AppPrefs {
  const d = DEFAULT_PREFS;
  return {
    soundPack: SOUND_PACKS.some((s) => s.id === p.soundPack) ? p.soundPack! : d.soundPack,
    volume: typeof p.volume === 'number' && p.volume >= 0 && p.volume <= 1 ? p.volume : d.volume,
    muted: typeof p.muted === 'boolean' ? p.muted : d.muted,
    duck: DUCK_POLICIES.some((x) => x.id === p.duck) ? p.duck! : d.duck,
    accent: isAccentId(p.accent) ? p.accent : d.accent,
  };
}

/** Apply the stored accent before first paint so there is no amber flash. */
export function bootstrapTheme(): void {
  applyAccent(readPrefs().accent);
}
