export interface StreakState {
  /** consecutive error-free sentences */
  sentences: number;
  bestSentences: number;
  /** consecutive words typed without a wrong keystroke (carries across sentences) */
  words: number;
  bestWords: number;
}

export const EMPTY_STREAK: StreakState = { sentences: 0, bestSentences: 0, words: 0, bestWords: 0 };

export const SENTENCE_MILESTONES = [3, 5, 10, 20, 30, 50, 75, 100];
export const WORD_MILESTONES = [25, 50, 100, 200, 300, 500, 750, 1000];

export interface Milestone {
  kind: 'sentences' | 'words';
  value: number;
}

export interface StreakUpdate {
  state: StreakState;
  /** The most notable milestone reached by this sentence, if any. */
  milestone: Milestone | null;
  /** A sentence streak worth mourning (2+) just ended. */
  broke: boolean;
}

/** Below this many sentences a broken streak isn't worth a sound. */
export const BREAK_THRESHOLD = 2;

/** Highest milestone in (from, to]. */
function crossed(list: number[], from: number, to: number): number | null {
  let hit: number | null = null;
  for (const m of list) if (m > from && m <= to) hit = m;
  return hit;
}

/** Fold one finished sentence into the streak. `wordFlags[i]` = word i was clean. */
export function applySentence(state: StreakState, outcome: { errorFree: boolean; wordFlags: readonly boolean[] }): StreakUpdate {
  let { words, bestWords } = state;
  let wordMilestone: number | null = null;
  for (const clean of outcome.wordFlags) {
    if (clean) {
      const before = words;
      words++;
      wordMilestone = crossed(WORD_MILESTONES, before, words) ?? wordMilestone;
    } else {
      words = 0;
    }
    bestWords = Math.max(bestWords, words);
  }

  const sentences = outcome.errorFree ? state.sentences + 1 : 0;
  const sentenceMilestone = outcome.errorFree ? crossed(SENTENCE_MILESTONES, state.sentences, sentences) : null;
  const milestone: Milestone | null =
    sentenceMilestone !== null
      ? { kind: 'sentences', value: sentenceMilestone }
      : wordMilestone !== null
        ? { kind: 'words', value: wordMilestone }
        : null;

  return {
    state: { sentences, bestSentences: Math.max(state.bestSentences, sentences), words, bestWords },
    milestone,
    broke: !outcome.errorFree && state.sentences >= BREAK_THRESHOLD,
  };
}

/** Skipping a sentence ends the sentence streak (quietly) but leaves the word streak alone. */
export function applySkip(state: StreakState): StreakState {
  return { ...state, sentences: 0 };
}

/** True when this streak count is a milestone (for highlighting the live counter). */
export function isMilestone(kind: Milestone['kind'], value: number): boolean {
  return (kind === 'sentences' ? SENTENCE_MILESTONES : WORD_MILESTONES).includes(value);
}
