import { describe, expect, it } from 'vitest';
import { normalizeCaptionText } from './normalize.js';
import { isPunctuated, segmentTranscript } from './segment.js';

describe('normalizeCaptionText', () => {
  it('strips annotations and normalises punctuation', () => {
    expect(normalizeCaptionText('[Music] “It’s” &amp; more…\n>> next')).toBe('"It\'s" & more... next');
    expect(normalizeCaptionText('♪ la la ♪ (Applause)')).toBe('la la');
    expect(normalizeCaptionText('&#39;quoted&#39;')).toBe("'quoted'");
    expect(normalizeCaptionText('(Audience) Good. (baaahhh!!)')).toBe('Good.');
  });
});

describe('segmentTranscript', () => {
  const cues = [
    { start: 0, dur: 2, text: 'Hello there, my friend. How are' },
    { start: 2, dur: 2, text: 'you today? I am Dr. Smith' },
    { start: 4, dur: 2, text: 'and I study elephants.' },
  ];

  it('splits on sentence boundaries across cues and respects abbreviations', () => {
    const segs = segmentTranscript(cues);
    expect(segs.map((s) => s.text)).toEqual([
      'Hello there, my friend.',
      'How are you today?',
      'I am Dr. Smith and I study elephants.',
    ]);
  });

  it('produces monotonically increasing, positive timings', () => {
    const segs = segmentTranscript(cues);
    for (let i = 0; i < segs.length; i++) {
      expect(segs[i]!.duration).toBeGreaterThan(0);
      if (i > 0) expect(segs[i]!.start).toBeGreaterThan(segs[i - 1]!.start);
    }
    expect(segs[0]!.start).toBe(0);
  });

  it('ends every sentence before the next one starts, so the pause never clips its first word', () => {
    const segs = segmentTranscript(cues);
    for (let i = 0; i + 1 < segs.length; i++) {
      expect(segs[i]!.start + segs[i]!.duration).toBeLessThanOrEqual(segs[i + 1]!.start + 1e-9);
    }
  });

  it('keeps a little tail after the last word when there is a gap before the next sentence', () => {
    const segs = segmentTranscript([
      { start: 0, dur: 1, text: 'One sentence.' },
      { start: 3, dur: 1, text: 'Another one.' },
    ]);
    expect(segs[0]!.duration).toBeCloseTo(1.25, 3);
  });

  it('chunks unpunctuated auto-captions by length and pauses', () => {
    const auto = Array.from({ length: 10 }, (_, i) => ({ start: i * 2, dur: 2, text: 'one two three four five' }));
    expect(isPunctuated(auto)).toBe(false);
    const segs = segmentTranscript(auto, { maxWordsUnpunctuated: 10 });
    expect(segs.length).toBeGreaterThan(3);
    for (const s of segs) expect(s.text.split(' ').length).toBeLessThanOrEqual(14);
  });

  it('breaks on long silences', () => {
    const segs = segmentTranscript([
      { start: 0, dur: 1, text: 'first part of talk' },
      { start: 5, dur: 1, text: 'second part of talk' },
    ]);
    expect(segs).toHaveLength(2);
  });

  it('returns nothing for annotation-only captions', () => {
    expect(segmentTranscript([{ start: 0, dur: 3, text: '[Music]' }])).toEqual([]);
  });
});
