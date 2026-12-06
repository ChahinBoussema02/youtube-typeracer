/**
 * Key-transition insights: which two-letter transitions (bigrams) slow you down or trip you up.
 * Built from the per-character acceptance times and wrong-key positions the typing engine records.
 */
import type { SegmentResult } from '../types';

export interface BigramStat {
  /** Lower-case pair, e.g. "th". */
  bigram: string;
  count: number;
  /** Mean time from the first key to the second, ms. */
  avgMs: number;
  /** Wrong keys pressed where the second letter belonged. */
  errors: number;
  /** avgMs relative to your overall median transition (1 = typical). */
  slowness: number;
  /** Sentence indices containing this pair, in video order. */
  sentences: number[];
}

export interface BigramInsights {
  /** Transitions noticeably slower than your rhythm, slowest first. */
  slow: BigramStat[];
  /** Transitions you mistype most, worst first. */
  missed: BigramStat[];
  /** Your median key-to-key time, ms (0 if there wasn't enough data). */
  medianMs: number;
}

export interface BigramOptions {
  /** Minimum occurrences before a pair can be called slow (default 2). */
  minCount?: number;
  /** A pair is slow when its mean is at least this many times the median (default 1.5). */
  slowFactor?: number;
  /** Ignore intervals above this — the typist was listening / thinking, not typing (default 2500ms). */
  maxGapMs?: number;
  limit?: number;
}

const LETTER = /\p{L}/u;

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

interface Occurrence {
  key: string;
  sentence: number;
  gap: number | null;
  errors: number;
}

/** Fold every typed sentence into per-bigram timing and error stats. */
export function analyzeBigrams(results: readonly SegmentResult[], opts: BigramOptions = {}): BigramInsights {
  const { minCount = 2, slowFactor = 1.5, maxGapMs = 2500, limit = 8 } = opts;
  const occurrences: Occurrence[] = [];

  for (const r of results) {
    if (r.skipped) continue;
    const text = r.text;
    const times = r.charTimes ?? [];
    const errs = new Map<number, number>();
    for (const p of r.errorPositions ?? []) errs.set(p, (errs.get(p) ?? 0) + 1);

    for (let i = 1; i < text.length; i++) {
      const a = text[i - 1]!;
      const b = text[i]!;
      if (!LETTER.test(a) || !LETTER.test(b)) continue;
      const ta = times[i - 1];
      const tb = times[i];
      const raw = typeof ta === 'number' && typeof tb === 'number' ? tb - ta : null;
      occurrences.push({
        key: (a + b).toLocaleLowerCase(),
        sentence: r.index,
        gap: raw !== null && raw > 0 && raw <= maxGapMs ? raw : null,
        errors: errs.get(i) ?? 0,
      });
    }
  }

  const medianMs = median(occurrences.flatMap((o) => (o.gap === null ? [] : [o.gap])));
  const groups = new Map<string, Occurrence[]>();
  for (const o of occurrences) {
    const g = groups.get(o.key);
    if (g) g.push(o);
    else groups.set(o.key, [o]);
  }

  const stats: BigramStat[] = [...groups.entries()].map(([bigram, list]) => {
    const gaps = list.flatMap((o) => (o.gap === null ? [] : [o.gap]));
    const avgMs = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
    // Drill where this pair actually gave trouble, not everywhere it appears.
    const troubled = list.filter((o) => o.errors > 0 || (medianMs > 0 && o.gap !== null && o.gap >= medianMs * slowFactor));
    return {
      bigram,
      count: list.length,
      avgMs: Math.round(avgMs),
      errors: list.reduce((a, o) => a + o.errors, 0),
      slowness: medianMs > 0 && avgMs > 0 ? Math.round((avgMs / medianMs) * 100) / 100 : 0,
      sentences: [...new Set(troubled.map((o) => o.sentence))].sort((x, y) => x - y),
    };
  });

  const slow = medianMs
    ? stats
        .filter((s) => s.count >= minCount && s.slowness >= slowFactor)
        .sort((x, y) => y.slowness - x.slowness || y.count - x.count)
        .slice(0, limit)
    : [];
  const missed = stats
    .filter((s) => s.errors > 0)
    .sort((x, y) => y.errors - x.errors || y.errors / y.count - x.errors / x.count)
    .slice(0, limit);

  return { slow, missed, medianMs: Math.round(medianMs) };
}

/** Sentences to drill for the given patterns, in video order. */
export function bigramDrillSentences(insights: BigramInsights): number[] {
  return [...new Set([...insights.slow, ...insights.missed].flatMap((s) => s.sentences))].sort((a, b) => a - b);
}

export interface StumbleChip {
  bigram: string;
  /** 0 when the pair wasn't slow, only mistyped. */
  slowness: number;
  errors: number;
  title: string;
}

/** Slow and mistyped pairs merged into one list for display (worst first, each pair once). */
export function stumbleChips(insights: BigramInsights, limit = 8): StumbleChip[] {
  const seen = new Map<string, StumbleChip>();
  const slowSet = new Set(insights.slow.map((s) => s.bigram));
  for (const s of [...insights.missed, ...insights.slow]) {
    if (seen.has(s.bigram)) continue;
    const slowness = slowSet.has(s.bigram) ? s.slowness : 0;
    seen.set(s.bigram, {
      bigram: s.bigram,
      slowness,
      errors: s.errors,
      title: `"${s.bigram}" typed ${s.count}× · avg ${s.avgMs} ms between keys${s.errors ? ` · ${s.errors} wrong key${s.errors === 1 ? '' : 's'}` : ''}`,
    });
  }
  return [...seen.values()].sort((a, b) => b.errors * 2 + b.slowness - (a.errors * 2 + a.slowness)).slice(0, limit);
}
