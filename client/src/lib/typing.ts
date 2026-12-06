export type CharState = 'correct' | 'incorrect' | 'pending';

export interface Keystrokes {
  total: number;
  correct: number;
  errors: number;
}

export const EMPTY_KEYSTROKES: Keystrokes = { total: 0, correct: 0, errors: 0 };

const LATIN_LIGATURES: Record<string, string> = { ß: 'ss', æ: 'ae', Æ: 'Ae', œ: 'oe', Œ: 'Oe', ø: 'o', Ø: 'O', ł: 'l', Ł: 'L', đ: 'd', Đ: 'D', ı: 'i' };

/** é → e, ñ → n, ß → ss … Latin script only, so Cyrillic/Greek letters like й keep their identity. */
export function stripLatinAccents(text: string): string {
  return text
    .normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .replace(/[ßæÆœŒøØłŁđĐı]/g, (c) => LATIN_LIGATURES[c] ?? c);
}

export function hasLatinAccents(text: string): boolean {
  return stripLatinAccents(text) !== text;
}

/** Apply user-chosen difficulty to a caption sentence. */
export function prepareTarget(
  text: string,
  opts: { punctuation: boolean; capitals: boolean; accents?: boolean; lang?: string },
): string {
  let out = text;
  if (opts.accents === false) out = stripLatinAccents(out);
  if (!opts.punctuation) {
    out = out
      // keep apostrophes / hyphens inside words (don't, well-known); drop everything else
      .replace(/[^\p{L}\p{N}\s'-]/gu, '')
      .replace(/(?<![\p{L}\p{N}])['-]|['-](?![\p{L}\p{N}])/gu, '');
  }
  if (!opts.capitals) {
    try {
      out = out.toLocaleLowerCase(opts.lang || undefined); // Turkish İ/I etc.
    } catch {
      out = out.toLowerCase();
    }
  }
  return out.replace(/\s+/g, ' ').trim().normalize('NFC');
}

export function charStates(target: string, typed: string): CharState[] {
  const states: CharState[] = new Array(target.length);
  for (let i = 0; i < target.length; i++) {
    states[i] = i >= typed.length ? 'pending' : typed[i] === target[i] ? 'correct' : 'incorrect';
  }
  return states;
}

export function correctCharCount(target: string, typed: string): number {
  let n = 0;
  const len = Math.min(target.length, typed.length);
  for (let i = 0; i < len; i++) if (typed[i] === target[i]) n++;
  return n;
}

/** Length of the leading run of correct characters. */
export function correctPrefixLength(target: string, typed: string): number {
  const len = Math.min(target.length, typed.length);
  let i = 0;
  while (i < len && typed[i] === target[i]) i++;
  return i;
}

/**
 * Score the keystrokes that turned `prev` into `next`.
 * Deletions are free; every inserted character counts as one keystroke,
 * judged against the target character at the position it landed on.
 */
export function scoreInput(target: string, prev: string, next: string, ks: Keystrokes): Keystrokes {
  let common = 0;
  const max = Math.min(prev.length, next.length);
  while (common < max && prev[common] === next[common]) common++;
  if (next.length <= common) return ks;

  let { total, correct, errors } = ks;
  for (let i = common; i < next.length; i++) {
    total++;
    if (next[i] === target[i]) correct++;
    else errors++;
  }
  return { total, correct, errors };
}

/** Standard WPM: five characters = one word. */
export function wpm(chars: number, ms: number): number {
  if (ms <= 0 || chars <= 0) return 0;
  return chars / 5 / (ms / 60_000);
}

export function accuracy(ks: Keystrokes): number {
  return ks.total === 0 ? 100 : (ks.correct / ks.total) * 100;
}

export interface StrictInputResult {
  typed: string;
  keystrokes: Keystrokes;
  /** The wrong character the user just pressed, at the position it was rejected. */
  rejected: { index: number; ch: string } | null;
}

/**
 * "Stop on error" input: correct characters are accepted, the first wrong one is
 * rejected (and counted as an error) so the cursor never moves past a mistake.
 * Everything already typed is correct, so deletions are ignored — progress only moves forward.
 */
export function applyStrictInput(target: string, prev: string, next: string, ks: Keystrokes): StrictInputResult {
  let { total, correct, errors } = ks;
  // Only characters appended after the existing text count; any removal or in-place edit is dropped.
  const inserted = next.length > prev.length && next.startsWith(prev) ? next.slice(prev.length) : '';
  let typed = prev;
  let rejected: StrictInputResult['rejected'] = null;

  for (let i = 0; i < inserted.length && typed.length < target.length; i++) {
    const ch = inserted[i]!;
    total++;
    if (ch === target[typed.length]) {
      typed += ch;
      correct++;
    } else {
      errors++;
      rejected = { index: typed.length, ch };
      break;
    }
  }
  // Keep only the part of the previous text that is still a correct prefix.
  typed = typed.slice(0, correctPrefixLength(target, typed));
  return { typed, keystrokes: { total, correct, errors }, rejected };
}

export interface LockedInputResult {
  typed: string;
  keystrokes: Keystrokes;
  /** Positions where a wrong character was locked in by this input. */
  errorIndices: number[];
}

/**
 * "No backspace" challenge: every appended character is typed and locked in, right or
 * wrong. Nothing can be deleted or edited, so the sentence ends when it's full length.
 */
export function applyLockedInput(target: string, prev: string, next: string, ks: Keystrokes): LockedInputResult {
  let { total, correct, errors } = ks;
  const inserted = next.length > prev.length && next.startsWith(prev) ? next.slice(prev.length) : '';
  let typed = prev;
  const errorIndices: number[] = [];
  for (let i = 0; i < inserted.length && typed.length < target.length; i++) {
    const ch = inserted[i]!;
    total++;
    if (ch === target[typed.length]) correct++;
    else {
      errors++;
      errorIndices.push(typed.length);
    }
    typed += ch;
  }
  return { typed, keystrokes: { total, correct, errors }, errorIndices };
}

/** Positions in `next` (beyond the shared prefix with `prev`) that don't match the target. */
export function newErrorIndices(target: string, prev: string, next: string): number[] {
  let common = 0;
  const max = Math.min(prev.length, next.length);
  while (common < max && prev[common] === next[common]) common++;
  const out: number[] = [];
  for (let i = common; i < next.length; i++) if (next[i] !== target[i]) out.push(i);
  return out;
}
