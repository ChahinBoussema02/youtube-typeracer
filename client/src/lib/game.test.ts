import { describe, expect, it } from 'vitest';
import type { SegmentResult } from '../types';
import { speedRunBonus } from './challenges';
import { compareToGhost, ghostChars, lookupGhost, pruneStore, recordRun, recordSentence, sentenceKey, type GhostStore } from './ghost';
import { formatRunSummary, summaryFilename } from './runSummary';
import { summarize } from './stats';
import { EMPTY_STREAK, applySentence, applySkip } from './streaks';
import { EMPTY_KEYSTROKES, applyLockedInput, newErrorIndices } from './typing';
import { cleanWordFlags, collectTrickyWords, drillSentences, findTrickyWords, wordSpans } from './words';

const result = (over: Partial<SegmentResult>): SegmentResult => ({
  index: 0,
  text: '',
  wpm: 60,
  rawWpm: 60,
  accuracy: 100,
  errors: 0,
  keystrokes: 10,
  correctChars: 10,
  timeMs: 1000,
  skipped: false,
  ...over,
});

describe('streaks', () => {
  it('counts error-free sentences and clean words across sentences', () => {
    let u = applySentence(EMPTY_STREAK, { errorFree: true, wordFlags: [true, true, true] });
    u = applySentence(u.state, { errorFree: true, wordFlags: [true, true] });
    expect(u.state).toEqual({ sentences: 2, bestSentences: 2, words: 5, bestWords: 5 });
    expect(u.broke).toBe(false);
  });

  it('a mistake resets both streaks at the right word, keeps bests, and reports the break', () => {
    let s = applySentence(EMPTY_STREAK, { errorFree: true, wordFlags: [true, true] }).state;
    s = applySentence(s, { errorFree: true, wordFlags: [true] }).state;
    const u = applySentence(s, { errorFree: false, wordFlags: [true, false, true, true] });
    expect(u.state).toEqual({ sentences: 0, bestSentences: 2, words: 2, bestWords: 4 });
    expect(u.broke).toBe(true);
  });

  it('only a 2+ sentence streak counts as broken', () => {
    const one = applySentence(EMPTY_STREAK, { errorFree: true, wordFlags: [] }).state;
    expect(applySentence(one, { errorFree: false, wordFlags: [] }).broke).toBe(false);
  });

  it('reports milestones (sentence milestones win over word milestones)', () => {
    let s = { ...EMPTY_STREAK, sentences: 2, words: 20 };
    const u = applySentence(s, { errorFree: true, wordFlags: Array(6).fill(true) });
    expect(u.milestone).toEqual({ kind: 'sentences', value: 3 });
    s = { ...EMPTY_STREAK, sentences: 0, words: 22 };
    expect(applySentence(s, { errorFree: false, wordFlags: [true, true, true, false] }).milestone).toEqual({ kind: 'words', value: 25 });
  });

  it('skipping resets the sentence streak only', () => {
    expect(applySkip({ sentences: 4, bestSentences: 4, words: 30, bestWords: 30 })).toEqual({ sentences: 0, bestSentences: 4, words: 30, bestWords: 30 });
  });
});

describe('words & tricky-word detection', () => {
  it('splits words with ranges', () => {
    expect(wordSpans('hi there, you')).toEqual([
      { start: 0, end: 2, text: 'hi' },
      { start: 3, end: 9, text: 'there,' },
      { start: 10, end: 13, text: 'you' },
    ]);
  });

  it('attributes an error on the trailing space to the word before it', () => {
    expect(cleanWordFlags('one two three', [3])).toEqual([false, true, true]);
    expect(cleanWordFlags('one two three', [5, 5])).toEqual([true, false, true]);
  });

  it('flags words with errors or a pause well above the typist rhythm', () => {
    //            0123456789012345
    const text = 'the quick fox';
    const times = Array.from({ length: text.length }, (_, i) => i * 100);
    // 1.5s hesitation before "fox" (index 10)
    for (let i = 10; i < text.length; i++) times[i] = times[i]! + 1500;
    const out = findTrickyWords(text, [5], times);
    expect(out).toEqual([
      { word: 'quick', errors: 1, hesitationMs: 0 },
      { word: 'fox', errors: 0, hesitationMs: 1600 },
    ]);
  });

  it('strips punctuation from reported words and ignores tiny pauses', () => {
    const text = 'Hello, world.';
    const times = Array.from({ length: text.length }, (_, i) => i * 120);
    expect(findTrickyWords(text, [0], times)).toEqual([{ word: 'Hello', errors: 1, hesitationMs: 0 }]);
  });

  it('aggregates across a session, worst first, and lists drill sentences in order', () => {
    const results = [
      result({ index: 4, text: 'the cat sat', errorPositions: [4], charTimes: [] }),
      result({ index: 1, text: 'a Cat and a dog', errorPositions: [2, 3, 12], charTimes: [] }),
      result({ index: 2, text: 'skipped', skipped: true, errorPositions: [0] }),
    ];
    const words = collectTrickyWords(results);
    expect(words.map((w) => [w.word, w.errors, w.sentences])).toEqual([
      ['cat', 3, [4, 1]],
      ['dog', 1, [1]],
    ]);
    expect(drillSentences(words)).toEqual([1, 4]);
  });
});

describe('ghost pace', () => {
  const now = new Date('2026-01-01T00:00:00Z');

  it('matches sentences regardless of punctuation, case and accents', () => {
    expect(sentenceKey('Él dijo: "¡Hola!"')).toBe(sentenceKey('el dijo hola'));
  });

  it('keeps the faster time per sentence', () => {
    let store: GhostStore = {};
    store = recordSentence(store, 'v:en', 'Hello there.', { wpm: 50, timeMs: 3000 }, now);
    store = recordSentence(store, 'v:en', 'hello there', { wpm: 40, timeMs: 4000 }, now);
    expect(lookupGhost(store['v:en'], 'Hello there!')).toEqual({ wpm: 50, timeMs: 3000 });
    store = recordSentence(store, 'v:en', 'Hello there.', { wpm: 72.345, timeMs: 2100.4 }, now);
    expect(lookupGhost(store['v:en'], 'Hello there.')).toEqual({ wpm: 72.3, timeMs: 2100 });
  });

  it('flags a run personal best only when beating an earlier best', () => {
    const first = recordRun({}, 'v', 60, now);
    expect(first).toMatchObject({ isPb: false, previousBest: 0 });
    expect(recordRun(first.store, 'v', 55, now)).toMatchObject({ isPb: false, previousBest: 60 });
    expect(recordRun(first.store, 'v', 61, now)).toMatchObject({ isPb: true, previousBest: 60 });
  });

  it('moves the ghost at its WPM and compares', () => {
    expect(ghostChars(60, 1000, 100)).toBe(5); // 60 wpm = 5 chars/s
    expect(ghostChars(60, 60_000, 40)).toBe(40);
    expect(ghostChars(0, 1000, 40)).toBe(0);
    expect(compareToGhost(70, { wpm: 65, timeMs: 1 })).toEqual({ delta: 5, beat: true });
    expect(compareToGhost(70, null)).toBeNull();
  });

  it('prunes to the most recently used videos', () => {
    const store: GhostStore = {
      a: { updatedAt: '2026-01-01', bestWpm: 1, sentences: {} },
      b: { updatedAt: '2026-03-01', bestWpm: 1, sentences: {} },
      c: { updatedAt: '2026-02-01', bestWpm: 1, sentences: {} },
    };
    expect(Object.keys(pruneStore(store, 2)).sort()).toEqual(['b', 'c']);
  });
});

describe('challenges', () => {
  it('speed run needs a clear margin over baseline, enough text and accuracy', () => {
    const r = { wpm: 69, accuracy: 100, text: 'a long enough sentence' };
    expect(speedRunBonus(r, 60)).toBe(15);
    expect(speedRunBonus({ ...r, wpm: 68 }, 60)).toBe(0);
    expect(speedRunBonus({ ...r, accuracy: 90 }, 60)).toBe(0);
    expect(speedRunBonus({ ...r, text: 'short' }, 60)).toBe(0);
    expect(speedRunBonus(r, null)).toBe(0);
  });

  it('no-backspace locks every typed character, right or wrong', () => {
    let r = applyLockedInput('cat', '', 'cx', EMPTY_KEYSTROKES);
    expect(r).toEqual({ typed: 'cx', keystrokes: { total: 2, correct: 1, errors: 1 }, errorIndices: [1] });
    // deletion attempts are ignored
    r = applyLockedInput('cat', 'cx', 'c', r.keystrokes);
    expect(r.typed).toBe('cx');
    r = applyLockedInput('cat', 'cx', 'cxtz', r.keystrokes);
    expect(r.typed).toBe('cxt');
    expect(r.keystrokes).toEqual({ total: 3, correct: 2, errors: 1 });
  });

  it('finds new error positions after the shared prefix', () => {
    expect(newErrorIndices('hello', 'he', 'hexlo')).toEqual([2]);
    expect(newErrorIndices('hello', 'hex', 'he')).toEqual([]);
  });
});

describe('run summary', () => {
  it('formats a shareable text card', () => {
    const results = [result({ index: 0, text: 'Hi there friend.', wpm: 80, errors: 1, keystrokes: 17, correctChars: 16, timeMs: 2400 })];
    const text = formatRunSummary({
      title: 'Great Talk',
      author: 'Speaker',
      videoId: 'abc123',
      lang: 'en',
      summary: summarize(results),
      bestSentence: { text: 'Hi there friend.', wpm: 80 },
      bestStreak: 0,
      bestWordStreak: 2,
      speedRuns: 1,
      personalBest: true,
      trickyWords: ['there'],
      date: new Date('2026-05-04T12:00:00Z'),
    });
    expect(text).toContain('Great Talk · Speaker');
    expect(text).toContain('https://youtu.be/abc123 (en captions)');
    expect(text).toContain('WPM 80 🏆 new personal best');
    expect(text).toContain('time 0:02');
    expect(text).toContain('Best streak 0 sentences · 2 clean words in a row');
    expect(text).toContain('⚡ Speed runs 1');
    expect(text).toContain('Tricky words: there');
    expect(text.endsWith('2026-05-04')).toBe(true);
  });

  it('builds a safe filename', () => {
    expect(summaryFilename('Ça va? — The "Best" Talk!', new Date('2026-05-04T00:00:00Z'))).toBe('typeracer-ca-va-the-best-talk-2026-05-04.txt');
    expect(summaryFilename('日本語', new Date('2026-05-04T00:00:00Z'))).toBe('typeracer-run-2026-05-04.txt');
  });
});
