import { describe, expect, it } from 'vitest';
import type { PracticeSettings } from '../types';
import {
  CHALLENGE_PARAMS,
  MAX_START_S,
  challengeLabels,
  challengePath,
  challengeUrl,
  isLangCode,
  parseChallenge,
  parseStartSeconds,
  pickChallenge,
  withoutChallenge,
  type ChallengeSettings,
} from './challengeLink';

const ID = 'arj7oStGLkU';
const q = (s: string) => new URLSearchParams(s);

const base: PracticeSettings = {
  mode: 'visible',
  punctuation: true,
  capitals: true,
  accents: true,
  captionLang: 'fr',
  stopOnError: true,
  playbackRate: 1,
  noBackspace: false,
  speedRun: false,
  ghost: true,
  passage: 'sentence',
  blankStrategy: 'function',
  shadow: false,
  sprintLength: 0,
  sprintBudget: 1,
};

const hard: ChallengeSettings = {
  ...pickChallenge(base),
  mode: 'blanks',
  blankStrategy: 'content',
  passage: 'long',
  noBackspace: true,
  stopOnError: false,
  speedRun: true,
  shadow: true,
  sprintLength: 10,
  sprintBudget: 0,
  capitals: false,
  playbackRate: 0.75,
};

describe('parseStartSeconds', () => {
  it('accepts plain seconds and YouTube-style durations', () => {
    expect(parseStartSeconds('90')).toBe(90);
    expect(parseStartSeconds('90.7')).toBe(90);
    expect(parseStartSeconds('1m30s')).toBe(90);
    expect(parseStartSeconds('1h2m3s')).toBe(3723);
    expect(parseStartSeconds('45s')).toBe(45);
  });
  it('rejects negative, NaN, junk and absurd values', () => {
    for (const bad of [null, undefined, '', '-5', 'NaN', 'Infinity', '1e9x', 'abc', '0', 'h', '9'.repeat(40), '<script>']) {
      expect(parseStartSeconds(bad)).toBe(0);
    }
    expect(parseStartSeconds('999999999')).toBe(MAX_START_S);
  });
});

describe('isLangCode', () => {
  it('accepts language tags and rejects anything else', () => {
    for (const ok of ['en', 'fr', 'pt-BR', 'zh-Hans', 'fil', 'es-419']) expect(isLangCode(ok)).toBe(true);
    for (const bad of ['', 'e', 'english!', '../x', 'en_US', 'a'.repeat(40), 'en-', 'javascript:alert(1)']) expect(isLangCode(bad)).toBe(false);
  });
});

describe('challenge links', () => {
  it('round-trips every setting through the URL', () => {
    const path = challengePath({ videoId: ID, start: 90, lang: 'pt-BR', settings: hard })!;
    expect(path.startsWith(`/watch/${ID}?`)).toBe(true);
    const parsed = parseChallenge(ID, new URL(path, 'https://x.test').searchParams)!;
    expect(parsed.settings).toEqual(hard);
    expect(parsed.start).toBe(90);
    expect(parsed.lang).toBe('pt-BR');
    expect(parsed.ignored).toEqual([]);
  });

  it('uses the readable parameter names and values', () => {
    const params = new URL(challengePath({ videoId: ID, settings: hard })!, 'https://x.test').searchParams;
    expect(params.get('pace')).toBe('paragraph');
    expect(params.get('mode')).toBe('blanks');
    expect(params.get('blankStrategy')).toBe('content');
    expect(params.get('caseSensitive')).toBe('0');
    expect(params.get('sprintCount')).toBe('10');
    expect(params.get('sprintErrors')).toBe('0');
    expect(params.get('playbackRate')).toBe('0.75');
    expect(params.has('t')).toBe(false);
  });

  it('only includes the blank strategy in blanks mode', () => {
    const params = new URL(challengePath({ videoId: ID, settings: { ...hard, mode: 'dictation' } })!, 'https://x.test').searchParams;
    expect(params.get('mode')).toBe('dictation');
    expect(params.has('blankStrategy')).toBe(false);
  });

  it('maps pace and mode names', () => {
    expect(parseChallenge(ID, q('pace=few&mode=text'))!.settings).toEqual({ passage: 'medium', mode: 'visible' });
    expect(parseChallenge(ID, q('pace=sentence&mode=dictation'))!.settings).toEqual({ passage: 'sentence', mode: 'dictation' });
  });

  it('is not a challenge without challenge parameters (plain ?t= / ?lang= links keep working)', () => {
    expect(parseChallenge(ID, q('t=90&lang=en'))).toBeNull();
    expect(parseChallenge(ID, q(''))).toBeNull();
  });

  it('refuses invalid video ids outright', () => {
    for (const bad of ['', 'short', 'arj7oStGLkU/../../evil', 'https://evil.example', 'arj7oStGLk!']) {
      expect(parseChallenge(bad, q('mode=dictation'))).toBeNull();
      expect(challengePath({ videoId: bad, settings: hard })).toBeNull();
    }
  });

  it('drops malformed values instead of crashing, and reports them', () => {
    const parsed = parseChallenge(
      ID,
      q('pace=forever&mode=__proto__&blankStrategy=constructor&noBackspace=yes&shadow=1&sprintCount=7&sprintErrors=-1&playbackRate=3&t=-20&lang=<b>&speedRun=' + '1'.repeat(50)),
    )!;
    expect(parsed.settings).toEqual({ shadow: true });
    expect(parsed.start).toBeUndefined();
    expect(parsed.lang).toBeUndefined();
    expect(parsed.ignored.sort()).toEqual(['blankStrategy', 'lang', 'mode', 'noBackspace', 'pace', 'playbackRate', 'speedRun', 'sprintCount', 'sprintErrors'].sort());
  });

  it('rejects out-of-range numbers', () => {
    for (const [k, v] of [
      ['playbackRate', '0'],
      ['playbackRate', '2'],
      ['playbackRate', 'NaN'],
      ['playbackRate', '1e0'],
      ['sprintCount', '100'],
      ['sprintErrors', '2'],
    ]) {
      expect(parseChallenge(ID, q(`${k}=${v}`))!.settings).toEqual({});
    }
  });

  it('turns stop-on-error off when no-backspace is on', () => {
    expect(parseChallenge(ID, q('noBackspace=1&stopOnError=1'))!.settings).toEqual({ noBackspace: true, stopOnError: false });
  });

  it('builds absolute links only on http(s) origins', () => {
    const p = { videoId: ID, settings: hard };
    expect(challengeUrl('https://typeracer.example', p)).toMatch(/^https:\/\/typeracer\.example\/watch\/arj7oStGLkU\?/);
    expect(challengeUrl('http://localhost:5173/some/path?x=1', p)).toMatch(/^http:\/\/localhost:5173\/watch\//);
    expect(challengeUrl('javascript:alert(1)', p)).toBeNull();
    expect(challengeUrl('not a url', p)).toBeNull();
  });

  it('clearing strips only the challenge parameters', () => {
    const params = q(`t=90&lang=en&utm=x&${CHALLENGE_PARAMS.map((k) => `${k}=1`).join('&')}`);
    expect(withoutChallenge(params).toString()).toBe('t=90&lang=en&utm=x');
  });

  it('describes a preset in short labels', () => {
    expect(challengeLabels(hard)).toEqual(['blanks · content words', 'paragraphs', 'no backspace', 'sprint 10 · 0 err', 'shadow', 'speed run', 'no caps', '0.75x']);
    expect(challengeLabels(pickChallenge(base))).toEqual(['text', 'sentence pace', 'stop on error']);
    expect(challengeLabels({})).toEqual([]);
  });
});
