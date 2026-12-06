/**
 * Passage length: type one sentence at a time, or join neighbouring sentences into longer
 * passages so the video plays longer stretches between pauses. Pure — works on the segments
 * the server sends (after the difficulty toggles have been applied to their text).
 */
import type { Segment } from '../types';

export type PassageLength = 'sentence' | 'medium' | 'long';

export const PASSAGE_LENGTHS: { id: PassageLength; label: string; hint: string; words: number }[] = [
  { id: 'sentence', label: 'sentence', hint: 'Pause after every sentence', words: 0 },
  { id: 'medium', label: 'few sentences', hint: 'Pause roughly every 35 words', words: 35 },
  { id: 'long', label: 'paragraph', hint: 'Pause roughly every 70 words', words: 70 },
];

/** A silence longer than this (s) always starts a new passage — it's a natural break in the talk. */
export const MAX_JOIN_GAP_S = 4;

export function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/**
 * Join consecutive segments until a passage reaches about `words` words. A short passage may
 * run up to 1.5× the target rather than leave a tiny fragment. Segments are never split.
 */
export function groupPassages(input: readonly Segment[], length: PassageLength): Segment[] {
  const segments = endBeforeNext(input);
  const target = PASSAGE_LENGTHS.find((p) => p.id === length)?.words ?? 0;
  if (!target || segments.length < 2) return segments.map((s, index) => ({ ...s, index }));

  const out: Segment[] = [];
  let cur = null as Segment | null;
  let curWords = 0;
  for (const seg of segments) {
    const w = wordCount(seg.text);
    if (cur) {
      const gap = seg.start - (cur.start + cur.duration);
      const combined = curWords + w;
      const fits = combined <= target || (curWords < target / 2 && combined <= target * 1.5);
      if (fits && gap <= MAX_JOIN_GAP_S) {
        cur = {
          ...cur,
          duration: Math.max(cur.duration, seg.start + seg.duration - cur.start),
          text: `${cur.text} ${seg.text}`,
        };
        curWords = combined;
        continue;
      }
      out.push(cur);
    }
    cur = { ...seg };
    curWords = w;
  }
  if (cur) out.push(cur);
  return out.map((s, index) => ({ ...s, duration: Math.round(s.duration * 1000) / 1000, index }));
}

/**
 * Make each segment end no later than the next one starts, so the auto-pause lands between
 * sentences rather than on the first syllable of the next. (Older transcripts let the end run
 * a beat into the next sentence; caption timings overlap.)
 */
export function endBeforeNext(segments: readonly Segment[]): Segment[] {
  return segments.map((s, i) => {
    const next = segments[i + 1];
    if (!next || s.start + s.duration <= next.start) return s;
    return { ...s, duration: Math.max(0.3, Math.round((next.start - s.start) * 1000) / 1000) };
  });
}

/**
 * Moving on to the next passage: keep playing from where the video stopped when that's
 * inside (or just before) the passage, instead of seeking back to its start and repeating
 * the words you already heard. Returns false when a seek is needed (a jump, a replay, a drill).
 */
export function canContinueFrom(t: number, start: number, end: number, opts: { lead?: number; tail?: number } = {}): boolean {
  const { lead = 1.5, tail = 0.3 } = opts;
  return Number.isFinite(t) && t >= start - lead && t < end - tail;
}
