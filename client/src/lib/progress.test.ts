import { describe, expect, it } from 'vitest';
import type { Segment, SegmentResult } from '../types';
import { buildProgress, listProgress, progressKey, progressPercent, pruneProgress, restoreResults, resumeIndex, upsertProgress, withoutProgress, type ProgressStore, type SavedProgress } from './progress';
import { EMPTY_STREAK } from './streaks';

const seg = (index: number, start: number, text = `sentence ${index}`): Segment => ({ index, start, duration: 2, text });
const segments = [seg(0, 0.5), seg(1, 3.1), seg(2, 6.4), seg(3, 9.0)];

const res = (index: number, over: Partial<SegmentResult> = {}): SegmentResult => ({
  index,
  text: `sentence ${index}`,
  wpm: 61.234,
  rawWpm: 70.01,
  accuracy: 97.777,
  errors: 1,
  keystrokes: 12,
  correctChars: 10,
  timeMs: 1999.6,
  skipped: false,
  errorPositions: [3],
  charTimes: [0, 120, 250],
  ...over,
});

const now = new Date('2026-11-20T10:00:00Z');

function snapshot(results: Record<number, SegmentResult>, nextIndex: number): SavedProgress {
  return buildProgress({ videoId: 'vid', lang: 'en', title: 'T', author: 'A', segments, results, nextIndex, streak: { ...EMPTY_STREAK, words: 4 }, now });
}

describe('progress', () => {
  it('snapshots results compactly with the resume timestamp of the next sentence', () => {
    const p = snapshot({ 0: res(0), 1: res(1, { skipped: true }) }, 2);
    expect(p.resumeAt).toBe(6.4);
    expect(p.done).toBe(2);
    expect(p.total).toBe(4);
    expect(p.results[0]).toEqual({
      index: 0,
      text: 'sentence 0',
      start: 0.5,
      wpm: 61.2,
      rawWpm: 70,
      accuracy: 97.8,
      errors: 1,
      keystrokes: 12,
      correctChars: 10,
      timeMs: 2000,
      skipped: false,
      errorPositions: [3],
    });
    expect(p.results[1]!.skipped).toBe(true);
    expect('charTimes' in p.results[0]!).toBe(false);
    expect(p.streak.words).toBe(4);
  });

  it('resume points past the end when every sentence is done, landing on the last one', () => {
    const p = snapshot({ 0: res(0), 1: res(1), 2: res(2), 3: res(3) }, -1);
    expect(p.resumeAt).toBe(11);
    expect(resumeIndex(segments, p.resumeAt)).toBe(3);
  });

  it('resumes by timestamp even if sentences were dropped or shifted', () => {
    const p = snapshot({ 0: res(0), 1: res(1) }, 2);
    // a sentence before the resume point disappeared (e.g. it was punctuation-only)
    const shifted = [seg(0, 0.5), seg(1, 6.4), seg(2, 9.0)];
    expect(resumeIndex(shifted, p.resumeAt)).toBe(1);
    const restored = restoreResults(p, shifted);
    expect(Object.keys(restored)).toEqual(['0']); // sentence 1 (3.1s) no longer exists
    expect(restored[0]).toMatchObject({ index: 0, text: 'sentence 0', wpm: 61.2 });
    expect('start' in restored[0]!).toBe(false);
  });

  it('re-attaches results to their sentences', () => {
    const restored = restoreResults(snapshot({ 0: res(0), 2: res(2) }, 3), segments);
    expect(Object.keys(restored)).toEqual(['0', '2']);
    expect(restored[2]!.index).toBe(2);
  });

  it('keeps one entry per video+language, newest first, pruning old and excess entries', () => {
    let store: ProgressStore = {};
    const entry = (id: string, at: string): SavedProgress => ({ ...snapshot({ 0: res(0) }, 1), videoId: id, updatedAt: at });
    store = upsertProgress(store, entry('a', '2026-11-19T00:00:00Z'), now);
    store = upsertProgress(store, entry('b', '2026-11-20T00:00:00Z'), now);
    store = upsertProgress(store, entry('a', '2026-11-20T09:00:00Z'), now);
    expect(listProgress(store, now).map((p) => p.videoId)).toEqual(['a', 'b']);
    store = upsertProgress(store, entry('old', '2026-09-01T00:00:00Z'), now);
    expect(Object.keys(store)).not.toContain(progressKey('old', 'en'));
    expect(Object.keys(pruneProgress(store, now, 1))).toEqual([progressKey('a', 'en')]);
    expect(Object.keys(withoutProgress(store, 'a', 'en'))).toEqual([progressKey('b', 'en')]);
  });

  it('computes a percentage', () => {
    expect(progressPercent({ done: 42, total: 170 })).toBe(25);
    expect(progressPercent({ done: 0, total: 0 })).toBe(0);
  });
});
