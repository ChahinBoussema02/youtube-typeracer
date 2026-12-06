import { describe, expect, it } from 'vitest';
import { accuracy, applyStrictInput, hasLatinAccents, stripLatinAccents, charStates, correctPrefixLength, prepareTarget, scoreInput, wpm, EMPTY_KEYSTROKES } from './typing';
import { parseStartTime, parseVideoId } from './youtubeUrl';

describe('typing math', () => {
  it('classifies characters', () => {
    expect(charStates('cat', 'cu')).toEqual(['correct', 'incorrect', 'pending']);
  });

  it('scores appended keystrokes and ignores deletions', () => {
    const target = 'hello';
    let ks = scoreInput(target, '', 'h', EMPTY_KEYSTROKES);
    ks = scoreInput(target, 'h', 'hx', ks);
    ks = scoreInput(target, 'hx', 'h', ks);
    ks = scoreInput(target, 'h', 'he', ks);
    expect(ks).toEqual({ total: 3, correct: 2, errors: 1 });
    expect(accuracy(ks)).toBeCloseTo(66.67, 1);
  });

  it('handles replacements (autocorrect) as new keystrokes from the divergence point', () => {
    const ks = scoreInput('the cat', 'teh', 'the', EMPTY_KEYSTROKES);
    expect(ks).toEqual({ total: 2, correct: 2, errors: 0 });
  });

  it('computes wpm with 5 chars per word', () => {
    expect(wpm(50, 60_000)).toBe(10);
    expect(wpm(0, 1000)).toBe(0);
    expect(wpm(10, 0)).toBe(0);
  });

  it('measures correct prefix', () => {
    expect(correctPrefixLength('abcdef', 'abxd')).toBe(2);
  });

  it('prepares targets for difficulty settings', () => {
    expect(prepareTarget("Don't stop, well-known Dr. Who!", { punctuation: false, capitals: false })).toBe(
      "don't stop well-known dr who",
    );
    expect(prepareTarget('A - B', { punctuation: false, capitals: true })).toBe('A B');
    expect(prepareTarget('Keep it.', { punctuation: true, capitals: true })).toBe('Keep it.');
  });
});

describe('youtube url parsing', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42', 'dQw4w9WgXcQ'],
    ['youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ?si=x', 'dQw4w9WgXcQ'],
    ['dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://example.com/watch?v=dQw4w9WgXcQ', null],
    ['not a url', null],
  ])('%s → %s', (input, expected) => {
    expect(parseVideoId(input)).toBe(expected);
  });

  it('parses start offsets', () => {
    expect(parseStartTime('https://youtu.be/dQw4w9WgXcQ?t=1m30s')).toBe(90);
    expect(parseStartTime('https://youtu.be/dQw4w9WgXcQ?t=42')).toBe(42);
    expect(parseStartTime('https://youtu.be/dQw4w9WgXcQ')).toBe(0);
  });
});

describe('accents', () => {
  it('strips Latin accents but keeps other scripts intact', () => {
    expect(stripLatinAccents('¿Qué tal, señor Müller? Straße, cœur')).toBe('¿Que tal, senor Muller? Strasse, coeur');
    expect(stripLatinAccents('Привет, йогурт')).toBe('Привет, йогурт');
    expect(hasLatinAccents('Buenos días')).toBe(true);
    expect(hasLatinAccents('Good morning')).toBe(false);
  });

  it('applies accent and locale options in prepareTarget', () => {
    expect(prepareTarget('Él está aquí.', { punctuation: true, capitals: true, accents: false })).toBe('El esta aqui.');
    expect(prepareTarget('¿Dónde?', { punctuation: false, capitals: false, accents: true })).toBe('dónde');
    expect(prepareTarget('İSTANBUL', { punctuation: true, capitals: false, lang: 'tr' })).toBe('istanbul');
  });
});

describe('applyStrictInput (stop on error)', () => {
  const target = 'the cat';

  it('accepts correct characters', () => {
    const r = applyStrictInput(target, 'th', 'the', EMPTY_KEYSTROKES);
    expect(r).toEqual({ typed: 'the', keystrokes: { total: 1, correct: 1, errors: 0 }, rejected: null });
  });

  it('rejects a wrong character without advancing', () => {
    const r = applyStrictInput(target, 'th', 'thx', EMPTY_KEYSTROKES);
    expect(r.typed).toBe('th');
    expect(r.rejected).toEqual({ index: 2, ch: 'x' });
    expect(r.keystrokes).toEqual({ total: 1, correct: 0, errors: 1 });
  });

  it('lets the user continue with the right key after a rejection', () => {
    let r = applyStrictInput(target, 'th', 'thx', EMPTY_KEYSTROKES);
    r = applyStrictInput(target, r.typed, `${r.typed}e`, r.keystrokes);
    expect(r.typed).toBe('the');
    expect(r.rejected).toBeNull();
    expect(r.keystrokes).toEqual({ total: 2, correct: 1, errors: 1 });
  });

  it('stops at the first error in a burst of input', () => {
    const r = applyStrictInput(target, '', 'thx cat', EMPTY_KEYSTROKES);
    expect(r.typed).toBe('th');
    expect(r.rejected).toEqual({ index: 2, ch: 'x' });
  });

  it('ignores deletions so correct text is never lost', () => {
    const r = applyStrictInput(target, 'the', 'th', EMPTY_KEYSTROKES);
    expect(r.typed).toBe('the');
    expect(r.keystrokes).toEqual(EMPTY_KEYSTROKES);
    expect(applyStrictInput(target, 'the c', 'the ', EMPTY_KEYSTROKES).typed).toBe('the c');
    expect(applyStrictInput(target, 'the c', '', EMPTY_KEYSTROKES).typed).toBe('the c');
  });

  it('ignores in-place edits that are not plain appends', () => {
    expect(applyStrictInput(target, 'the', 'xhe c', EMPTY_KEYSTROKES).typed).toBe('the');
  });
});
