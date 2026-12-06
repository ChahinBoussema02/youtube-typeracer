/**
 * Unfinished videos: what you've typed so far and where to pick up, so a long video can be
 * spread over several sittings. Stored locally, one entry per video + caption language.
 *
 * Positions are stored as video timestamps, not sentence numbers, so a resume still lands on
 * the right sentence if the difficulty toggles drop or merge a sentence in between.
 */
import type { Segment, SegmentResult } from '../types';
import { wordCount, type PassageLength } from './passages';
import { EMPTY_STREAK, type StreakState } from './streaks';

/** A sentence result as persisted — without per-character timings (too bulky to keep). */
export type SavedResult = Omit<SegmentResult, 'charTimes'> & {
  /** Start time (s) of the sentence, used to re-attach the result to the transcript. */
  start: number;
};

export interface SavedProgress {
  videoId: string;
  lang: string;
  title: string;
  author: string;
  /** Video time (s) of the next sentence to type. */
  resumeAt: number;
  /** Sentences finished or skipped, and how many the video has. */
  done: number;
  total: number;
  results: SavedResult[];
  streak: StreakState;
  /** Passage length the run was typed in (absent in older saves = one sentence at a time). */
  passage?: PassageLength;
  updatedAt: string;
}

export type ProgressStore = Record<string, SavedProgress>;

const KEY = 'ytr:progress';
export const MAX_ENTRIES = 20;
export const MAX_AGE_DAYS = 30;
const DAY_MS = 86_400_000;

export function progressKey(videoId: string, lang: string): string {
  return `${videoId}:${lang || 'auto'}`;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Snapshot the session for storage. `nextIndex` is the sentence to resume at (-1 when none is left). */
export function buildProgress(input: {
  videoId: string;
  lang: string;
  title: string;
  author: string;
  segments: readonly Segment[];
  results: Record<number, SegmentResult>;
  nextIndex: number;
  streak: StreakState;
  passage?: PassageLength;
  now?: Date;
}): SavedProgress {
  const { segments } = input;
  const last = segments[segments.length - 1];
  const next = segments[input.nextIndex];
  const results: SavedResult[] = Object.values(input.results)
    .filter((r) => segments[r.index])
    .sort((a, b) => a.index - b.index)
    .map(({ charTimes: _drop, ...r }) => ({
      ...r,
      start: segments[r.index]!.start,
      wpm: round1(r.wpm),
      rawWpm: round1(r.rawWpm),
      accuracy: round1(r.accuracy),
      timeMs: Math.round(r.timeMs),
    }));
  return {
    videoId: input.videoId,
    lang: input.lang,
    title: input.title,
    author: input.author,
    resumeAt: next ? next.start : last ? last.start + last.duration : 0,
    done: results.length,
    total: segments.length,
    results,
    streak: input.streak,
    ...(input.passage && input.passage !== 'sentence' ? { passage: input.passage } : {}),
    updatedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** Index of the segment starting at `t` (s), tolerating tiny float drift. */
function indexAt(segments: readonly Segment[], t: number): number {
  return segments.findIndex((s) => Math.abs(s.start - t) < 0.05);
}

/** Where to pick up: the first sentence at or after `resumeAt` (the last one if all are done). */
export function resumeIndex(segments: readonly Segment[], resumeAt: number): number {
  if (!segments.length) return 0;
  const i = segments.findIndex((s) => s.start >= resumeAt - 0.05);
  return i >= 0 ? i : segments.length - 1;
}

/** Re-attach saved results to the current transcript; results whose sentence no longer exists are dropped. */
export function restoreResults(saved: SavedProgress, segments: readonly Segment[]): Record<number, SegmentResult> {
  const out: Record<number, SegmentResult> = {};
  for (const { start, ...r } of saved.results) {
    const index = indexAt(segments, start);
    // Same start but a different length (passages grouped differently) — not the same text.
    if (index >= 0 && wordCount(segments[index]!.text) === wordCount(r.text)) out[index] = { ...r, index };
  }
  return out;
}

/** Drop stale entries and keep the most recently touched ones. */
export function pruneProgress(store: ProgressStore, now = new Date(), max = MAX_ENTRIES, maxAgeDays = MAX_AGE_DAYS): ProgressStore {
  const cutoff = now.getTime() - maxAgeDays * DAY_MS;
  const entries = Object.entries(store)
    .filter(([, p]) => p && typeof p.updatedAt === 'string' && new Date(p.updatedAt).getTime() >= cutoff && Array.isArray(p.results))
    .sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt))
    .slice(0, max);
  return Object.fromEntries(entries);
}

export function upsertProgress(store: ProgressStore, entry: SavedProgress, now = new Date()): ProgressStore {
  return pruneProgress({ ...store, [progressKey(entry.videoId, entry.lang)]: entry }, now);
}

export function withoutProgress(store: ProgressStore, videoId: string, lang: string): ProgressStore {
  const key = progressKey(videoId, lang);
  if (!(key in store)) return store;
  const next = { ...store };
  delete next[key];
  return next;
}

/** Unfinished videos, most recent first. */
export function listProgress(store: ProgressStore, now = new Date()): SavedProgress[] {
  return Object.values(pruneProgress(store, now)).filter((p) => p.done > 0);
}

export function progressPercent(p: Pick<SavedProgress, 'done' | 'total'>): number {
  return p.total > 0 ? Math.min(100, Math.round((p.done / p.total) * 100)) : 0;
}

// ── storage ──────────────────────────────────────────────────────────────────

export function loadProgress(): ProgressStore {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? pruneProgress(parsed as ProgressStore) : {};
  } catch {
    return {};
  }
}

function persist(store: ProgressStore): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* storage full / unavailable — progress is best-effort */
  }
}

export function getProgress(videoId: string, lang: string): SavedProgress | null {
  const p = loadProgress()[progressKey(videoId, lang)];
  return p && p.done > 0 ? { ...p, streak: { ...EMPTY_STREAK, ...p.streak } } : null;
}

export function saveProgress(entry: SavedProgress): void {
  persist(upsertProgress(loadProgress(), entry));
}

export function clearProgress(videoId: string, lang: string): void {
  persist(withoutProgress(loadProgress(), videoId, lang));
}
