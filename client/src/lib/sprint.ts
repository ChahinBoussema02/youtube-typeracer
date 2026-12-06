/**
 * Precision Sprint: a short, high-stakes run of N sentences. Every wrong keystroke spends the
 * error budget; going over it ends the sprint on the spot. Pure state transitions.
 */

export type SprintStatus = 'running' | 'won' | 'failed';

export interface SprintState {
  /** Sentences to clear. */
  length: number;
  /** Wrong keys allowed (going over ends the sprint). */
  budget: number;
  /** Sentence index the sprint started at (where a retry restarts). */
  startIndex: number;
  done: number;
  errors: number;
  wpms: number[];
  timeMs: number;
  status: SprintStatus;
}

export const SPRINT_LENGTHS = [5, 10] as const;
export const SPRINT_BUDGETS = [0, 1, 3] as const;

export function startSprint(length: number, budget: number, startIndex: number): SprintState {
  return { length: Math.max(1, length), budget: Math.max(0, budget), startIndex, done: 0, errors: 0, wpms: [], timeMs: 0, status: 'running' };
}

/** A wrong keystroke. Exceeding the budget fails the sprint immediately. */
export function sprintError(s: SprintState): SprintState {
  if (s.status !== 'running') return s;
  const errors = s.errors + 1;
  return { ...s, errors, status: errors > s.budget ? 'failed' : 'running' };
}

/** A finished sentence. Clearing the last one wins. */
export function sprintSentence(s: SprintState, r: { wpm: number; timeMs: number }): SprintState {
  if (s.status !== 'running') return s;
  const done = s.done + 1;
  return { ...s, done, wpms: [...s.wpms, r.wpm], timeMs: s.timeMs + r.timeMs, status: done >= s.length ? 'won' : 'running' };
}

/** Sentences left before the sprint ends (cut short when the video runs out). */
export function sprintRemaining(s: SprintState): number {
  return Math.max(0, s.length - s.done);
}

export interface SprintSummary {
  cleared: number;
  length: number;
  errors: number;
  budget: number;
  avgWpm: number;
  bestWpm: number;
  timeMs: number;
  won: boolean;
}

export function sprintSummary(s: SprintState): SprintSummary {
  const avg = s.wpms.length ? s.wpms.reduce((a, b) => a + b, 0) / s.wpms.length : 0;
  return {
    cleared: s.done,
    length: s.length,
    errors: s.errors,
    budget: s.budget,
    avgWpm: avg,
    bestWpm: s.wpms.reduce((a, b) => Math.max(a, b), 0),
    timeMs: s.timeMs,
    won: s.status === 'won',
  };
}
