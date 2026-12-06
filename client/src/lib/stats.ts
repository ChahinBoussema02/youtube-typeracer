import type { SegmentResult } from '../types';
import { wpm } from './typing';

export interface SessionSummary {
  completed: number;
  skipped: number;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  errors: number;
  keystrokes: number;
  timeMs: number;
  bestWpm: number;
}

export function summarize(results: SegmentResult[]): SessionSummary {
  const done = results.filter((r) => !r.skipped);
  const chars = done.reduce((a, r) => a + r.correctChars, 0);
  const keystrokes = done.reduce((a, r) => a + r.keystrokes, 0);
  const errors = done.reduce((a, r) => a + r.errors, 0);
  const timeMs = done.reduce((a, r) => a + r.timeMs, 0);
  return {
    completed: done.length,
    skipped: results.length - done.length,
    wpm: wpm(chars, timeMs),
    rawWpm: wpm(keystrokes, timeMs),
    accuracy: keystrokes ? ((keystrokes - errors) / keystrokes) * 100 : 100,
    errors,
    keystrokes,
    timeMs,
    bestWpm: done.reduce((a, r) => Math.max(a, r.wpm), 0),
  };
}
