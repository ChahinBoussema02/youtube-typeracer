/** A caption track the user can pick. */
export interface CaptionTrack {
  /** BCP-47-ish code as YouTube reports it, e.g. "en", "es-419", "pt-BR". */
  lang: string;
  /** YouTube's own label, e.g. "Spanish (auto-generated)". */
  name: string;
  kind: 'standard' | 'asr';
  supported: boolean;
  /** Why typing in this language isn't available yet. */
  reason?: 'ime' | 'rtl';
}

/** Raw shape of an entry in the player's captionTracks list. */
export interface RawCaptionTrack {
  baseUrl?: string;
  languageCode?: string;
  vssId?: string;
  kind?: string;
  name?: { simpleText?: string; runs?: { text: string }[] };
}

/**
 * Scripts the typing engine can't handle yet:
 *  - typed through an input method editor and/or written without spaces (CJK, Thai, …)
 *  - written right-to-left (Arabic, Hebrew, …)
 */
const IME_LANGS = new Set(['zh', 'ja', 'ko', 'th', 'lo', 'km', 'my', 'bo', 'dz']);
const RTL_LANGS = new Set(['ar', 'he', 'iw', 'fa', 'ur', 'yi', 'ps', 'sd', 'ug', 'dv', 'ckb']);

export const baseLang = (code: string) => code.toLowerCase().split(/[-_]/)[0] ?? code.toLowerCase();

export function languageSupport(code: string): Pick<CaptionTrack, 'supported' | 'reason'> {
  const base = baseLang(code);
  if (IME_LANGS.has(base)) return { supported: false, reason: 'ime' };
  if (RTL_LANGS.has(base)) return { supported: false, reason: 'rtl' };
  return { supported: true };
}

/** One entry per language, human-made captions preferred over auto-generated ones. */
export function normalizeTracks(raw: RawCaptionTrack[]): CaptionTrack[] {
  const byLang = new Map<string, CaptionTrack>();
  for (const t of raw) {
    if (!t.languageCode) continue;
    const kind: CaptionTrack['kind'] = t.kind === 'asr' || t.vssId?.startsWith('a.') ? 'asr' : 'standard';
    const name = t.name?.simpleText ?? t.name?.runs?.map((r) => r.text).join('') ?? t.languageCode;
    const existing = byLang.get(t.languageCode);
    if (existing && !(existing.kind === 'asr' && kind === 'standard')) continue;
    byLang.set(t.languageCode, { lang: t.languageCode, name, kind, ...languageSupport(t.languageCode) });
  }
  return [...byLang.values()].sort(
    (a, b) => Number(b.supported) - Number(a.supported) || Number(a.kind === 'asr') - Number(b.kind === 'asr') || a.name.localeCompare(b.name),
  );
}

/**
 * Best track for a preferred language: exact code, then same base language (en → en-GB),
 * then English, then any typeable track. Human-made captions win at each step.
 */
export function chooseTrack(tracks: CaptionTrack[], preferred: string): CaptionTrack | null {
  const typeable = tracks.filter((t) => t.supported);
  const rank = (t: CaptionTrack) => (t.kind === 'standard' ? 0 : 1);
  const pick = (pred: (t: CaptionTrack) => boolean) => typeable.filter(pred).sort((a, b) => rank(a) - rank(b))[0];
  return (
    pick((t) => t.lang.toLowerCase() === preferred.toLowerCase()) ??
    pick((t) => baseLang(t.lang) === baseLang(preferred)) ??
    pick((t) => baseLang(t.lang) === 'en') ??
    typeable.sort((a, b) => rank(a) - rank(b))[0] ??
    null
  );
}

/** The caption download URL carries the track's language (and kind=asr for auto captions). */
export function trackFromTimedtextUrl(url: string | undefined): { lang: string; kind: CaptionTrack['kind'] } | null {
  if (!url) return null;
  try {
    const params = new URL(url).searchParams;
    const lang = params.get('lang');
    if (!lang || params.get('tlang')) return null;
    return { lang, kind: params.get('kind') === 'asr' ? 'asr' : 'standard' };
  } catch {
    return null;
  }
}
