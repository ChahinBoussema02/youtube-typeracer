/** Speed Run: finishing a sentence clearly faster than your own baseline. */

/** Must beat the baseline by at least this ratio. */
export const SPEED_RUN_RATIO = 1.15;
const MIN_CHARS = 12;
const MIN_ACCURACY = 95;

/**
 * Percent faster than baseline (rounded) when this sentence counts as a speed run, else 0.
 * Baseline is the ghost's WPM for this sentence, or the session average so far.
 */
export function speedRunBonus(r: { wpm: number; accuracy: number; text: string }, baselineWpm: number | null | undefined): number {
  if (!baselineWpm || baselineWpm <= 0 || r.text.length < MIN_CHARS || r.accuracy < MIN_ACCURACY) return 0;
  if (r.wpm < baselineWpm * SPEED_RUN_RATIO) return 0;
  return Math.round((r.wpm / baselineWpm - 1) * 100);
}
