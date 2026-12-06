import { normalizeCaptionText } from './normalize.js';

/** A raw caption cue as delivered by YouTube (seconds). */
export interface CaptionCue {
  start: number;
  dur: number;
  text: string;
}

/** A sentence-level chunk the user will type. */
export interface Segment {
  index: number;
  start: number;
  duration: number;
  text: string;
}

interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface SegmentOptions {
  /** Hard cap on words per segment for punctuated transcripts. */
  maxWords?: number;
  /** Cap for unpunctuated (auto-generated) transcripts. */
  maxWordsUnpunctuated?: number;
  /** Silence (s) that ends a segment even without punctuation. */
  pauseBreak?: number;
  /** Extra seconds of video after the last word so it is not clipped (never past the next sentence). */
  tailPadding?: number;
}

const DEFAULTS: Required<SegmentOptions> = {
  maxWords: 26,
  maxWordsUnpunctuated: 14,
  pauseBreak: 1.2,
  tailPadding: 0.25,
};

const ABBREVIATIONS = new Set([
  'mr.', 'mrs.', 'ms.', 'dr.', 'prof.', 'sr.', 'jr.', 'st.', 'vs.', 'etc.', 'e.g.', 'i.e.', 'inc.', 'ltd.',
  'co.', 'u.s.', 'u.k.', 'a.m.', 'p.m.', 'no.', 'approx.', 'dept.', 'est.', 'fig.', 'mt.',
]);

const TERMINATOR = /[.!?]["')\]]*$/;

function isSentenceEnd(word: string): boolean {
  if (!TERMINATOR.test(word)) return false;
  const lower = word.toLowerCase().replace(/["')\]]+$/, '');
  if (ABBREVIATIONS.has(lower)) return false;
  if (/^[a-z]\.$/i.test(lower)) return false; // initials like "J."
  return true;
}

/** Spread each cue's words across its time window proportionally to character offset. */
function toTimedWords(cues: CaptionCue[]): TimedWord[] {
  const words: TimedWord[] = [];
  for (const cue of cues) {
    const text = normalizeCaptionText(cue.text);
    if (!text) continue;
    const parts = text.split(' ');
    const total = text.length;
    let offset = 0;
    for (const part of parts) {
      const from = offset / total;
      const to = (offset + part.length) / total;
      words.push({ text: part, start: cue.start + cue.dur * from, end: cue.start + cue.dur * to });
      offset += part.length + 1;
    }
  }
  return words;
}

export function isPunctuated(cues: CaptionCue[]): boolean {
  const text = cues.map((c) => c.text).join(' ');
  const words = text.split(/\s+/).filter(Boolean).length;
  const terminators = (text.match(/[.!?](\s|$)/g) ?? []).length;
  // Natural English averages a sentence end every ~15-20 words.
  return words > 0 && terminators / words > 1 / 40;
}

export function segmentTranscript(cues: CaptionCue[], options: SegmentOptions = {}): Segment[] {
  const opts = { ...DEFAULTS, ...options };
  const sorted = [...cues]
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.dur))
    .sort((a, b) => a.start - b.start);
  const words = toTimedWords(sorted);
  if (words.length === 0) return [];

  const punctuated = isPunctuated(sorted);
  const maxWords = punctuated ? opts.maxWords : opts.maxWordsUnpunctuated;

  const groups: TimedWord[][] = [];
  let current: TimedWord[] = [];

  const flush = () => {
    if (current.length) groups.push(current);
    current = [];
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const next = words[i + 1];
    current.push(word);

    const gap = next ? next.start - word.end : Infinity;
    const endsSentence = punctuated && isSentenceEnd(word.text);
    const longPause = gap >= opts.pauseBreak && current.length >= 3;

    if (endsSentence || longPause || !next) {
      flush();
      continue;
    }

    if (current.length >= maxWords) {
      // Prefer splitting after the last comma/semicolon in the back half of the chunk.
      let splitAt = -1;
      for (let j = current.length - 1; j >= Math.floor(current.length / 2); j--) {
        if (/[,;:]$/.test(current[j]!.text)) {
          splitAt = j;
          break;
        }
      }
      if (splitAt >= 0 && splitAt < current.length - 1) {
        const tail = current.slice(splitAt + 1);
        current = current.slice(0, splitAt + 1);
        flush();
        current = tail;
      } else {
        flush();
      }
    }
  }
  flush();

  // Merge orphan fragments of one or two words into their neighbour when they are close in time.
  const merged: TimedWord[][] = [];
  for (const group of groups) {
    const prev = merged[merged.length - 1];
    const prevLast = prev?.[prev.length - 1];
    if (
      prev &&
      prevLast &&
      group.length <= 2 &&
      !isSentenceEnd(prevLast.text) &&
      group[0]!.start - prevLast.end < 0.6 &&
      prev.length + group.length <= maxWords + 4
    ) {
      prev.push(...group);
    } else {
      merged.push(group);
    }
  }

  return merged.map((group, index) => {
    const start = group[0]!.start;
    const nextStart = merged[index + 1]?.[0]?.start ?? Infinity;
    const lastEnd = group[group.length - 1]!.end;
    // Stop at the end of the last word (plus a little room), but never past the moment the next
    // sentence starts: the pause must land between sentences, not on the next one's first word.
    const end = Math.min(lastEnd + opts.tailPadding, nextStart);
    return {
      index,
      start: round(start),
      duration: round(Math.max(0.3, end - start)),
      text: group.map((w) => w.text).join(' '),
    };
  });
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
