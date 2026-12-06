import { describe, expect, it } from 'vitest';
import type { SegmentResult } from '../types';
import { analyzeBigrams, bigramDrillSentences, stumbleChips } from './bigrams';
import { blankMask, blankWordIndices, isFunctionWord, maskedText, wordIndexAt } from './blanks';
import { sprintError, sprintRemaining, sprintSentence, sprintSummary, startSprint } from './sprint';

const hiddenWords = (text: string, mask: boolean[]) =>
  text
    .split(' ')
    .reduce<{ out: string[]; at: number }>(
      (acc, w) => {
        if (mask.slice(acc.at, acc.at + w.length).some(Boolean)) acc.out.push(w);
        acc.at += w.length + 1;
        return acc;
      },
      { out: [], at: 0 },
    ).out;

describe('smart blanks', () => {
  const s = 'The cat sat on the mat in the sun.';

  it('function words: hides articles and prepositions, keeps content words as anchors', () => {
    expect(hiddenWords(s, blankMask(s, 'function'))).toEqual(['The', 'on', 'the', 'in', 'the']);
  });

  it('content words: hides the meaning-carrying words', () => {
    expect(hiddenWords(s, blankMask(s, 'content'))).toEqual(['cat', 'sat', 'mat', 'sun.']);
  });

  it('every nth word', () => {
    expect(hiddenWords(s, blankMask(s, 'nth', { every: 3 }))).toEqual(['sat', 'mat', 'sun.']);
  });

  it('hides letters only, so punctuation stays as a hint', () => {
    const text = 'Hello, the world!';
    const m = blankMask(text, 'content');
    expect(m.map((h, i) => (h ? '_' : text[i])).join('')).toBe('_____, the _____!');
    expect(maskedText(text, m)).toBe('blank, the blank!');
  });

  it('always leaves something to recall, and never hides everything', () => {
    expect(blankWordIndices('Wonderful performances everywhere', 'function')).toEqual([1]); // longest word
    expect(blankWordIndices('in on at', 'function')).toEqual([0, 2]);
    expect(blankWordIndices('…', 'content')).toEqual([]);
  });

  it('knows function words in other languages and elisions', () => {
    expect(isFunctionWord('Los', 'es')).toBe(true);
    expect(isFunctionWord("l'homme", 'fr')).toBe(true);
    expect(isFunctionWord('und', 'de-AT')).toBe(true);
    expect(isFunctionWord('Katze', 'de')).toBe(false);
    expect(isFunctionWord('the', 'xx')).toBe(true); // unknown language falls back to English
  });

  it('finds the word at the caret (for reveal)', () => {
    expect(wordIndexAt('ab cd ef', 0)).toBe(0);
    expect(wordIndexAt('ab cd ef', 2)).toBe(1); // on the space: the next word is coming up
    expect(wordIndexAt('ab cd ef', 4)).toBe(1);
    expect(wordIndexAt('ab cd ef', 99)).toBe(2);
  });
});

describe('precision sprint', () => {
  it('is won by clearing every sentence within budget', () => {
    let s = startSprint(2, 1, 7);
    s = sprintError(s);
    expect(s.status).toBe('running');
    s = sprintSentence(s, { wpm: 60, timeMs: 2000 });
    expect(sprintRemaining(s)).toBe(1);
    s = sprintSentence(s, { wpm: 80, timeMs: 1500 });
    expect(s.status).toBe('won');
    expect(sprintSummary(s)).toEqual({ cleared: 2, length: 2, errors: 1, budget: 1, avgWpm: 70, bestWpm: 80, timeMs: 3500, won: true });
  });

  it('ends on the spot when the budget is exceeded (sudden death at 0)', () => {
    let s = startSprint(5, 0, 0);
    s = sprintSentence(s, { wpm: 50, timeMs: 1000 });
    s = sprintError(s);
    expect(s.status).toBe('failed');
    expect(s.startIndex).toBe(0);
    // nothing changes once it's over
    expect(sprintSentence(s, { wpm: 99, timeMs: 1 })).toBe(s);
    expect(sprintError(s)).toBe(s);
    expect(sprintSummary(s)).toMatchObject({ cleared: 1, won: false, errors: 1 });
  });

  it('clamps nonsense settings', () => {
    expect(startSprint(0, -2, 3)).toMatchObject({ length: 1, budget: 0 });
  });
});

const result = (index: number, text: string, charTimes: number[], errorPositions: number[] = []): SegmentResult => ({
  index,
  text,
  wpm: 60,
  rawWpm: 60,
  accuracy: 100,
  errors: errorPositions.length,
  keystrokes: text.length,
  correctChars: text.length,
  timeMs: 1000,
  skipped: false,
  errorPositions,
  charTimes,
});

/** Steady 100ms per key, with extra delay before the given positions. */
const timesFor = (text: string, slowAt: Record<number, number> = {}) => {
  let t = 0;
  return Array.from(text, (_, i) => {
    if (i > 0) t += 100 + (slowAt[i] ?? 0);
    return t;
  });
};

describe('bigram stumbles', () => {
  it('finds transitions that are consistently slower than your rhythm', () => {
    // "q" → "u" is slow every time; everything else is a steady 100ms
    const a = 'quiet queen';
    const b = 'quick quest';
    const results = [result(0, a, timesFor(a, { 1: 300, 7: 300 })), result(3, b, timesFor(b, { 1: 300, 7: 300 }))];
    const { slow, medianMs } = analyzeBigrams(results);
    expect(medianMs).toBe(100);
    expect(slow[0]).toMatchObject({ bigram: 'qu', count: 4, avgMs: 400, slowness: 4, sentences: [0, 3] });
    expect(slow.map((s) => s.bigram)).toEqual(['qu']);
  });

  it('attributes wrong keys to the transition into that letter, case-insensitively', () => {
    const t = 'The theme';
    const { missed } = analyzeBigrams([result(2, t, timesFor(t), [1, 5])]);
    expect(missed[0]).toMatchObject({ bigram: 'th', errors: 2, count: 2, sentences: [2] });
  });

  it('ignores spaces, long thinking pauses, skipped and untimed sentences', () => {
    const t = 'ab cd';
    const r = [
      result(0, t, [0, 5000, 5100, 5200, 5300]), // a→b took 5s: listening, not typing
      { ...result(1, 'zz zz', timesFor('zz zz'), [1]), skipped: true },
      { ...result(2, 'xy', []), charTimes: undefined },
    ];
    const out = analyzeBigrams(r);
    expect(out.missed).toEqual([]);
    expect(out.slow).toEqual([]);
  });

  it('drills only sentences where the pattern actually tripped you up', () => {
    const fast = 'quiet';
    const slowOne = 'quite';
    const insights = analyzeBigrams(
      [result(0, fast, timesFor(fast)), result(1, slowOne, timesFor(slowOne, { 1: 600 })), result(2, 'quota', timesFor('quota', { 1: 600 }))],
      { minCount: 2, slowFactor: 1.5 },
    );
    expect(bigramDrillSentences(insights)).toEqual([1, 2]);
    const chips = stumbleChips(insights);
    expect(chips[0]).toMatchObject({ bigram: 'qu', errors: 0 });
    expect(chips[0]!.slowness).toBeGreaterThan(1.5);
  });
});
