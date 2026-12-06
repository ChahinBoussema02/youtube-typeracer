import type { SegmentResult } from '../types';

export interface WordSpan {
  /** index of the first character */
  start: number;
  /** index just past the last character (the trailing space, if any, sits at `end`) */
  end: number;
  text: string;
}

/** Non-space runs of `text` with their character ranges. */
export function wordSpans(text: string): WordSpan[] {
  const spans: WordSpan[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) spans.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  return spans;
}

/** "Hello," → "Hello"; keeps inner apostrophes/hyphens (don't, well-known). */
export function bareWord(word: string): string {
  return word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
}

/**
 * Error positions are attributed to the word they fall in; a wrong key where the space
 * after a word belongs (usually "I thought the word kept going") counts against that word.
 */
function errorsInWord(span: WordSpan, errorPositions: readonly number[]): number {
  let n = 0;
  for (const p of errorPositions) if (p >= span.start && p <= span.end) n++;
  return n;
}

/** Per word: was it typed without a single wrong keystroke? */
export function cleanWordFlags(text: string, errorPositions: readonly number[]): boolean[] {
  return wordSpans(text).map((w) => errorsInWord(w, errorPositions) === 0);
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export interface WordTrouble {
  word: string;
  errors: number;
  /** Longest pause before / inside the word, in ms (0 if it didn't count as a hesitation). */
  hesitationMs: number;
}

export interface TrickyOptions {
  /** A pause shorter than this is never a hesitation. */
  minHesitationMs?: number;
  /** ...and it must also be this many times the typist's median key interval. */
  factor?: number;
}

/**
 * Words the typist stumbled on: any wrong keystroke, or a pause well above their own rhythm.
 * `charTimes[i]` is when character i was accepted, in ms from the first keystroke.
 */
export function findTrickyWords(
  text: string,
  errorPositions: readonly number[],
  charTimes: readonly (number | null | undefined)[],
  { minHesitationMs = 900, factor = 3 }: TrickyOptions = {},
): WordTrouble[] {
  const gapAt = (i: number): number | null => {
    const a = charTimes[i - 1];
    const b = charTimes[i];
    return i > 0 && typeof a === 'number' && typeof b === 'number' ? b - a : null;
  };
  const gaps: number[] = [];
  for (let i = 1; i < text.length; i++) {
    const g = gapAt(i);
    if (g !== null) gaps.push(g);
  }
  const threshold = Math.max(minHesitationMs, median(gaps) * factor);

  const out: WordTrouble[] = [];
  for (const span of wordSpans(text)) {
    const word = bareWord(span.text);
    if (!word) continue;
    let longest = 0;
    // the gap *into* the first letter (after the space) is hesitating before the word
    for (let i = Math.max(1, span.start); i < span.end; i++) longest = Math.max(longest, gapAt(i) ?? 0);
    const errors = errorsInWord(span, errorPositions);
    const hesitated = longest >= threshold;
    if (errors > 0 || hesitated) out.push({ word, errors, hesitationMs: hesitated ? Math.round(longest) : 0 });
  }
  return out;
}

export interface TrickyWord {
  word: string;
  errors: number;
  hesitations: number;
  /** Sentence indices the word gave trouble in. */
  sentences: number[];
}

/** Aggregate trouble words across a session, worst first. */
export function collectTrickyWords(results: readonly SegmentResult[], limit = 12): TrickyWord[] {
  const byWord = new Map<string, TrickyWord>();
  for (const r of results) {
    if (r.skipped || !r.errorPositions) continue;
    for (const t of findTrickyWords(r.text, r.errorPositions, r.charTimes ?? [])) {
      const key = t.word.toLocaleLowerCase();
      const entry = byWord.get(key) ?? { word: t.word, errors: 0, hesitations: 0, sentences: [] };
      entry.errors += t.errors;
      if (t.hesitationMs > 0) entry.hesitations++;
      if (!entry.sentences.includes(r.index)) entry.sentences.push(r.index);
      byWord.set(key, entry);
    }
  }
  const score = (w: TrickyWord) => w.errors * 2 + w.hesitations;
  return [...byWord.values()].sort((a, b) => score(b) - score(a) || a.sentences[0]! - b.sentences[0]!).slice(0, limit);
}

/** Sentence indices worth drilling, in video order. */
export function drillSentences(words: readonly TrickyWord[]): number[] {
  return [...new Set(words.flatMap((w) => w.sentences))].sort((a, b) => a - b);
}
