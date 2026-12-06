import { describe, expect, it } from 'vitest';
import { chooseTrack, languageSupport, normalizeTracks, trackFromTimedtextUrl, type RawCaptionTrack } from './languages.js';

const raw = (languageCode: string, asr = false, name = languageCode): RawCaptionTrack => ({
  languageCode,
  vssId: `${asr ? 'a' : ''}.${languageCode}`,
  kind: asr ? 'asr' : undefined,
  name: { simpleText: name },
});

describe('languageSupport', () => {
  it('allows space-separated scripts and flags IME / right-to-left ones', () => {
    expect(languageSupport('es-419')).toEqual({ supported: true });
    expect(languageSupport('ru')).toEqual({ supported: true });
    expect(languageSupport('zh-Hans')).toEqual({ supported: false, reason: 'ime' });
    expect(languageSupport('ja')).toEqual({ supported: false, reason: 'ime' });
    expect(languageSupport('ar')).toEqual({ supported: false, reason: 'rtl' });
    expect(languageSupport('iw')).toEqual({ supported: false, reason: 'rtl' });
  });
});

describe('normalizeTracks', () => {
  it('keeps one track per language, preferring human-made captions, typeable first', () => {
    const tracks = normalizeTracks([raw('en', true, 'English (auto)'), raw('ja', false, 'Japanese'), raw('en', false, 'English'), raw('fr', true, 'French (auto)')]);
    expect(tracks.map((t) => `${t.lang}:${t.kind}`)).toEqual(['en:standard', 'fr:asr', 'ja:standard']);
    expect(tracks.at(-1)?.supported).toBe(false);
  });

  it('reads names from runs and ignores tracks without a language', () => {
    const tracks = normalizeTracks([{ languageCode: 'de', name: { runs: [{ text: 'Deutsch' }] } }, { vssId: '.xx' }]);
    expect(tracks).toEqual([{ lang: 'de', name: 'Deutsch', kind: 'standard', supported: true }]);
  });
});

describe('chooseTrack', () => {
  const tracks = normalizeTracks([raw('en-GB'), raw('es', true), raw('es-419'), raw('ja')]);

  it('matches the exact code, then the base language', () => {
    expect(chooseTrack(tracks, 'es-419')?.lang).toBe('es-419');
    expect(chooseTrack(tracks, 'es')?.lang).toBe('es'); // exact code wins even though it is auto-generated
    expect(chooseTrack(tracks, 'en')?.lang).toBe('en-GB');
  });

  it('falls back to English, then to any typeable track, never to unsupported ones', () => {
    expect(chooseTrack(tracks, 'de')?.lang).toBe('en-GB');
    expect(chooseTrack(normalizeTracks([raw('ja'), raw('it', true)]), 'de')?.lang).toBe('it');
    expect(chooseTrack(normalizeTracks([raw('ja'), raw('ar')]), 'en')).toBeNull();
  });
});

describe('trackFromTimedtextUrl', () => {
  it('reads language and kind from the caption download URL', () => {
    expect(trackFromTimedtextUrl('https://www.youtube.com/api/timedtext?v=x&lang=fr&kind=asr&fmt=json3')).toEqual({ lang: 'fr', kind: 'asr' });
    expect(trackFromTimedtextUrl('https://www.youtube.com/api/timedtext?v=x&lang=de')).toEqual({ lang: 'de', kind: 'standard' });
    expect(trackFromTimedtextUrl('https://www.youtube.com/api/timedtext?v=x&lang=en&tlang=fr')).toBeNull(); // machine translation
    expect(trackFromTimedtextUrl(undefined)).toBeNull();
  });
});
