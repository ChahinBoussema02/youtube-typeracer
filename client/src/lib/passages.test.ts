import { describe, expect, it } from 'vitest';
import type { Segment, SegmentResult } from '../types';
import { MAX_JOIN_GAP_S, canContinueFrom, endBeforeNext, groupPassages, wordCount } from './passages';
import { buildProgress, restoreResults } from './progress';
import { EMPTY_STREAK } from './streaks';

const words = (n: number, tag = 'w') => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(' ');
/** Back-to-back sentences of `n` words each, 3s long, 0.2s apart. */
function talk(...counts: number[]): Segment[] {
  let t = 1;
  return counts.map((n, index) => {
    const s = { index, start: t, duration: 3, text: words(n, `s${index}_`) };
    t += 3.2;
    return s;
  });
}

describe('wordCount', () => {
  it('counts words with letters or digits, not stray punctuation', () => {
    expect(wordCount('So in college, I was — a major.')).toBe(7);
    expect(wordCount('  ')).toBe(0);
    expect(wordCount('In 2015 — yes!')).toBe(3);
  });
});

describe('groupPassages', () => {
  it('leaves sentences alone in sentence mode', () => {
    const segs = talk(10, 10, 10);
    expect(groupPassages(segs, 'sentence')).toEqual(segs);
  });

  it('joins neighbouring sentences up to about 35 words', () => {
    const out = groupPassages(talk(12, 12, 10, 12, 12), 'medium');
    expect(out.map((p) => wordCount(p.text))).toEqual([34, 24]);
    expect(out.map((p) => p.index)).toEqual([0, 1]);
  });

  it('spans the video from the first sentence start to the last sentence end', () => {
    const segs = talk(10, 10, 10);
    const [p] = groupPassages(segs, 'medium');
    expect(p!.start).toBe(segs[0]!.start);
    expect(p!.start + p!.duration).toBeCloseTo(segs[2]!.start + segs[2]!.duration, 3);
    expect(p!.text).toBe(segs.map((s) => s.text).join(' '));
  });

  it('allows a short passage to run over rather than leave a fragment', () => {
    // 10 words so far is under half of 35, so a 40-word sentence (50 ≤ 52.5) still joins.
    expect(groupPassages(talk(10, 40), 'medium').map((p) => wordCount(p.text))).toEqual([50]);
    // ...but not one that would blow far past the target.
    expect(groupPassages(talk(10, 50), 'medium').map((p) => wordCount(p.text))).toEqual([10, 50]);
  });

  it('paragraph mode makes longer passages', () => {
    const counts = Array.from({ length: 12 }, () => 14);
    expect(groupPassages(talk(...counts), 'long').map((p) => wordCount(p.text))).toEqual([70, 70, 28]);
  });

  it('starts a new passage after a long silence', () => {
    const segs = talk(5, 5, 5);
    segs[2] = { ...segs[2]!, start: segs[1]!.start + segs[1]!.duration + MAX_JOIN_GAP_S + 1 };
    expect(groupPassages(segs, 'long').map((p) => wordCount(p.text))).toEqual([10, 5]);
  });

  it('copes with empty and single-sentence transcripts', () => {
    expect(groupPassages([], 'long')).toEqual([]);
    expect(groupPassages(talk(3), 'long')).toHaveLength(1);
  });
});

describe('endBeforeNext', () => {
  it('trims a sentence that runs into the next one so the pause lands between them', () => {
    const segs: Segment[] = [
      { index: 0, start: 12.645, duration: 1.72, text: 'So in college,' }, // ends 14.365
      { index: 1, start: 14.3, duration: 4, text: 'I was a government major.' },
      { index: 2, start: 20, duration: 2, text: 'Next.' },
    ];
    const out = endBeforeNext(segs);
    expect(out[0]!.start + out[0]!.duration).toBeCloseTo(14.3, 3);
    expect(out[1]).toBe(segs[1]); // already ends before the next one
    expect(out[2]).toBe(segs[2]);
  });

  it('applies to every passage length, including one sentence at a time', () => {
    const segs: Segment[] = [
      { index: 0, start: 0, duration: 3.1, text: 'one two' },
      { index: 1, start: 3, duration: 2, text: 'three four' },
    ];
    expect(groupPassages(segs, 'sentence')[0]!.duration).toBe(3);
  });
});

describe('canContinueFrom', () => {
  const start = 10;
  const end = 15;
  it('continues when the video stopped just before or inside the next passage', () => {
    expect(canContinueFrom(9.9, start, end)).toBe(true); // paused a hair before it begins
    expect(canContinueFrom(10.2, start, end)).toBe(true); // pause overshot into it (overlapping captions)
    expect(canContinueFrom(8.6, start, end)).toBe(true); // within the 1.5s lead-in
  });
  it('seeks for jumps, replays and the very end', () => {
    expect(canContinueFrom(3, start, end)).toBe(false); // far behind (a skip ahead or a drill)
    expect(canContinueFrom(20, start, end)).toBe(false); // already past it (going back)
    expect(canContinueFrom(14.8, start, end)).toBe(false); // nothing left of it to hear
    expect(canContinueFrom(Number.NaN, start, end)).toBe(false);
  });
});

describe('resuming with passages', () => {
  const sentences = talk(12, 12, 10, 12);
  const result = (s: Segment): SegmentResult => ({
    index: s.index,
    text: s.text,
    wpm: 50,
    rawWpm: 55,
    accuracy: 98,
    errors: 0,
    keystrokes: 40,
    correctChars: 40,
    timeMs: 4000,
    skipped: false,
  });

  it('records the passage length (only when it is not the default)', () => {
    const base = { videoId: 'v', lang: 'en', title: 'T', author: 'A', results: {}, nextIndex: 0, streak: EMPTY_STREAK };
    expect(buildProgress({ ...base, segments: sentences }).passage).toBeUndefined();
    const passages = groupPassages(sentences, 'medium');
    expect(buildProgress({ ...base, segments: passages, passage: 'medium' }).passage).toBe('medium');
  });

  it('does not attach a sentence result to a passage that merely starts at the same time', () => {
    const saved = buildProgress({
      videoId: 'v',
      lang: 'en',
      title: 'T',
      author: 'A',
      segments: sentences,
      results: { 0: result(sentences[0]!) },
      nextIndex: 1,
      streak: EMPTY_STREAK,
    });
    expect(restoreResults(saved, sentences)).toHaveProperty('0');
    expect(restoreResults(saved, groupPassages(sentences, 'medium'))).toEqual({});
  });
});
