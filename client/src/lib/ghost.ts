/**
 * "Ghost" personal bests: the fastest time you've typed each sentence of a video, so a
 * later run can race a pace marker of your former self. Stored locally, like history.
 */

export interface GhostSentence {
  wpm: number;
  timeMs: number;
}

export interface GhostRecord {
  updatedAt: string;
  /** Best whole-run WPM on this video (0 = no finished run yet). */
  bestWpm: number;
  sentences: Record<string, GhostSentence>;
}

export type GhostStore = Record<string, GhostRecord>;

const KEY = 'ytr:ghosts';
export const MAX_VIDEOS = 40;
export const MAX_SENTENCES = 400;

export function ghostKey(videoId: string, lang?: string): string {
  return `${videoId}:${lang || 'auto'}`;
}

/**
 * Sentences are matched by their words, not exact characters, so the ghost survives
 * toggling punctuation / capitals / accents (pace is compared in WPM, which is length-neutral).
 */
export function sentenceKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function emptyRecord(now: Date): GhostRecord {
  return { updatedAt: now.toISOString(), bestWpm: 0, sentences: {} };
}

/** Keep the most recently used videos. */
export function pruneStore(store: GhostStore, max = MAX_VIDEOS): GhostStore {
  const entries = Object.entries(store);
  if (entries.length <= max) return store;
  entries.sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt));
  return Object.fromEntries(entries.slice(0, max));
}

/** Record a typed sentence; keeps whichever is faster. Returns a new store. */
export function recordSentence(store: GhostStore, video: string, text: string, result: GhostSentence, now = new Date()): GhostStore {
  const key = sentenceKey(text);
  if (!key || !(result.wpm > 0)) return store;
  const rec = store[video] ?? emptyRecord(now);
  const prev = rec.sentences[key];
  let sentences = rec.sentences;
  if (!prev || result.wpm > prev.wpm) {
    sentences = { ...sentences, [key]: { wpm: Math.round(result.wpm * 10) / 10, timeMs: Math.round(result.timeMs) } };
    const keys = Object.keys(sentences);
    if (keys.length > MAX_SENTENCES) sentences = Object.fromEntries(keys.slice(-MAX_SENTENCES).map((k) => [k, sentences[k]!]));
  }
  return pruneStore({ ...store, [video]: { ...rec, sentences, updatedAt: now.toISOString() } });
}

/** Record a finished run. `isPb` only when an earlier best existed and was beaten. */
export function recordRun(store: GhostStore, video: string, wpm: number, now = new Date()): { store: GhostStore; isPb: boolean; previousBest: number } {
  const rec = store[video] ?? emptyRecord(now);
  const previousBest = rec.bestWpm;
  const better = wpm > previousBest;
  return {
    store: better ? pruneStore({ ...store, [video]: { ...rec, bestWpm: Math.round(wpm * 10) / 10, updatedAt: now.toISOString() } }) : store,
    isPb: better && previousBest > 0,
    previousBest,
  };
}

export function lookupGhost(record: GhostRecord | undefined, text: string): GhostSentence | null {
  return record?.sentences[sentenceKey(text)] ?? null;
}

/** How many characters the ghost has typed after `elapsedMs` (WPM-based, so any text length works). */
export function ghostChars(ghostWpm: number, elapsedMs: number, length: number): number {
  if (!(ghostWpm > 0) || elapsedMs <= 0) return 0;
  return Math.min(length, (ghostWpm * 5 * elapsedMs) / 60_000);
}

export interface GhostComparison {
  /** You minus the ghost, in WPM. */
  delta: number;
  beat: boolean;
}

export function compareToGhost(wpm: number, ghost: GhostSentence | null | undefined): GhostComparison | null {
  if (!ghost) return null;
  const delta = wpm - ghost.wpm;
  return { delta, beat: delta > 0 };
}

export function loadGhosts(): GhostStore {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as GhostStore) : {};
  } catch {
    return {};
  }
}

export function saveGhosts(store: GhostStore): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* storage full / unavailable — ghosts are a nicety */
  }
}
