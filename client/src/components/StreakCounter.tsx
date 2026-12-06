import { isMilestone, type StreakState } from '../lib/streaks';

/** Live streak readout: error-free sentences in a row, and clean words in a row. */
export function StreakCounter({ streak, broken }: { streak: StreakState; broken: boolean }) {
  if (broken) {
    return (
      <span className="font-mono text-xs text-error" aria-live="polite">
        streak lost
      </span>
    );
  }
  const hot = streak.sentences >= 3;
  const milestone = isMilestone('sentences', streak.sentences);
  return (
    <span className="flex items-baseline gap-1.5 font-mono text-xs text-sub tabular-nums" title={`Best this run: ${streak.bestSentences} sentences · ${streak.bestWords} words`}>
      <span aria-hidden className={hot ? '' : 'opacity-40 grayscale'}>
        🔥
      </span>
      <span key={streak.sentences} className={`${milestone ? 'inline-block animate-pop text-accent' : hot ? 'text-accent' : 'text-text'}`}>
        {streak.sentences}
      </span>
      <span>streak</span>
      <span className="text-sub/70">·</span>
      <span className="text-text">{streak.words}</span>
      <span>words</span>
    </span>
  );
}
