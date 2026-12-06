import { describe, expect, it } from 'vitest';
import type { SessionSummary } from './stats';
import {
  CARD_H,
  CARD_W,
  MAX_TAGS,
  MAX_TRICKY,
  buildCardData,
  cardFilename,
  cardTheme,
  cleanText,
  drawCard,
  fitText,
  formatClock,
  layoutCard,
  type CardContext,
  type CardInput,
  type DrawOp,
} from './statsCard';
import { ACCENTS } from './theme';

/** Monospace-ish measurer: 0.6em per character at the font's px size. */
const measure = (text: string, font: string) => text.length * 0.6 * Number(/(\d+)px/.exec(font)?.[1] ?? 16);

const summary: SessionSummary = { completed: 42, skipped: 3, wpm: 78.6, rawWpm: 84.2, accuracy: 96.44, errors: 17, keystrokes: 2000, timeMs: 754_000, bestWpm: 120 };
const input: CardInput = {
  title: 'Inside the Mind of a Master Procrastinator | Tim Urban | TED',
  author: 'TED',
  lang: 'en',
  tags: ['dictation', 'paragraphs', 'no backspace'],
  summary,
  bestStreak: 9,
  bestWordStreak: 120,
  speedRuns: 2,
  personalBest: true,
  trickyWords: ['procrastinator', 'government', 'civil', 'panic', 'monster', 'deadline'],
  stumbles: ['qu', 'th'],
  date: new Date('2026-12-06T12:00:00Z'),
};

describe('buildCardData', () => {
  it('rounds and formats the headline numbers', () => {
    const d = buildCardData(input);
    expect(d.wpm).toBe('79');
    expect(d.accuracy).toBe('96%');
    expect(d.stats).toContainEqual({ label: 'raw wpm', value: '84' });
    expect(d.stats).toContainEqual({ label: 'sentences', value: '42 +3 skip' });
    expect(d.stats).toContainEqual({ label: 'time', value: '12:34' });
    expect(d.date).toBe('2026-12-06');
  });

  it('collects tags, badges and capped word lists', () => {
    const d = buildCardData(input);
    expect(d.tags).toEqual(['en', 'dictation', 'paragraphs', 'no backspace']);
    expect(d.badges).toEqual(['new personal best', '2 speed runs']);
    expect(d.tricky).toHaveLength(MAX_TRICKY);
    expect(d.stumbles).toEqual(['qu', 'th']);
  });

  it('leaves out what was not earned', () => {
    const d = buildCardData({ ...input, personalBest: false, speedRuns: 0, trickyWords: [], stumbles: [], lang: 'und' });
    expect(d.badges).toEqual([]);
    expect(d.tricky).toEqual([]);
    expect(d.tags[0]).toBe('dictation'); // pasted captions have no language tag
  });

  it('marks drills and caps / de-duplicates tags', () => {
    const d = buildCardData({ ...input, drill: true, tags: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'a'] });
    expect(d.tags[1]).toBe('drill');
    expect(d.tags).toHaveLength(MAX_TAGS);
    expect(new Set(d.tags).size).toBe(d.tags.length);
  });

  it('never shows NaN, negative or impossible numbers', () => {
    const bad = { ...summary, wpm: Number.NaN, rawWpm: -3, accuracy: 140, errors: Number.POSITIVE_INFINITY, timeMs: -1 };
    const d = buildCardData({ ...input, summary: bad, bestStreak: Number.NaN });
    expect(d.wpm).toBe('0');
    expect(d.accuracy).toBe('100%');
    expect(d.stats.map((s) => s.value).join(' ')).not.toMatch(/NaN|Infinity|-/);
  });

  it('cleans titles of control and bidi-override characters', () => {
    expect(cleanText('a‮evil\u0000  title\n')).toBe('a evil title');
    expect(buildCardData({ ...input, title: '   ' }).title).toBe('YouTube video');
  });
});

describe('formatClock', () => {
  it('formats minutes and hours', () => {
    expect(formatClock(5_000)).toBe('0:05');
    expect(formatClock(754_000)).toBe('12:34');
    expect(formatClock(3_723_000)).toBe('1:02:03');
    expect(formatClock(Number.NaN)).toBe('0:00');
  });
});

describe('fitText', () => {
  it('keeps text that fits and ellipsises text that does not', () => {
    const f = '500 10px mono'; // 6px per char
    expect(fitText('short', 100, f, measure)).toBe('short');
    const cut = fitText('a very long video title indeed', 60, f, measure);
    expect(cut.endsWith('…')).toBe(true);
    expect(measure(cut, f)).toBeLessThanOrEqual(60);
  });
});

describe('layoutCard', () => {
  const texts = (ops: DrawOp[]) => ops.flatMap((o) => (o.kind === 'text' ? [o] : []));

  it('draws inside the 1200×630 canvas', () => {
    const ops = layoutCard(buildCardData(input), cardTheme('amber'), measure);
    for (const o of ops) {
      if (o.kind === 'rect') {
        expect(o.x).toBeGreaterThanOrEqual(0);
        expect(o.x + o.w).toBeLessThanOrEqual(CARD_W);
        expect(o.y + o.h).toBeLessThanOrEqual(CARD_H);
      } else {
        expect(o.y).toBeLessThanOrEqual(CARD_H);
        const left = o.align === 'right' ? o.x - measure(o.text, o.font) : o.x;
        const right = o.align === 'right' ? o.x : o.x + measure(o.text, o.font);
        expect(left).toBeGreaterThanOrEqual(0);
        expect(right).toBeLessThanOrEqual(CARD_W);
      }
    }
  });

  it('shows the headline facts in the accent colour', () => {
    const ops = texts(layoutCard(buildCardData(input), cardTheme('mint'), measure));
    const wpm = ops.find((o) => o.text === '79')!;
    expect(wpm.fill).toBe(ACCENTS.mint.accent);
    for (const t of ['youtube', 'type', 'racer', '96%', 'tricky words', 'key stumbles', 'new personal best']) {
      expect(ops.some((o) => o.text === t)).toBe(true);
    }
  });

  it('truncates a very long title to the card width', () => {
    const ops = texts(layoutCard(buildCardData({ ...input, title: 'word '.repeat(80) }), cardTheme('rose'), measure));
    const title = ops.find((o) => o.font.includes('38px'))!;
    expect(title.text.endsWith('…')).toBe(true);
  });

  it('omits empty sections', () => {
    const ops = texts(layoutCard(buildCardData({ ...input, trickyWords: [], stumbles: [], personalBest: false, speedRuns: 0 }), cardTheme('cyan'), measure));
    expect(ops.some((o) => o.text === 'tricky words' || o.text === 'key stumbles' || o.text === 'new personal best')).toBe(false);
  });

  it('falls back to amber for an unknown accent', () => {
    expect(cardTheme('nope' as never).accent).toBe(ACCENTS.amber.accent);
  });
});

describe('drawCard', () => {
  it('replays rects and text on the context', () => {
    const calls: string[] = [];
    const ctx: CardContext = {
      fillStyle: '',
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      beginPath: () => calls.push('begin'),
      roundRect: () => calls.push('roundRect'),
      rect: () => calls.push('rect'),
      fill: () => calls.push('fill'),
      fillText: (t) => calls.push(`text:${t}`),
    };
    drawCard(ctx, [
      { kind: 'rect', x: 0, y: 0, w: 10, h: 10, r: 0, fill: '#000' },
      { kind: 'rect', x: 0, y: 0, w: 10, h: 10, r: 4, fill: '#111' },
      { kind: 'text', x: 1, y: 2, text: 'hi', font: '10px a', fill: '#fff', align: 'right' },
    ]);
    expect(calls).toEqual(['begin', 'rect', 'fill', 'begin', 'roundRect', 'fill', 'text:hi']);
    expect(ctx.textAlign).toBe('right');
  });
});

describe('cardFilename', () => {
  it('makes a safe .png name', () => {
    expect(cardFilename('Café: “Déjà vu” / part 1', new Date('2026-12-06T00:00:00Z'))).toBe('typeracer-cafe-deja-vu-part-1-2026-12-06.png');
    expect(cardFilename('???', new Date('2026-12-06T00:00:00Z'))).toBe('typeracer-run-2026-12-06.png');
  });
});
