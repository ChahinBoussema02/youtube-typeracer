/**
 * Shareable challenge presets: a `/watch/:id?…` link that carries the practice setup
 * (mode, pace, challenges, speed…) so a friend gets exactly the same run.
 *
 * Pure and strict: every parameter is validated against a closed set of values; anything
 * malformed is dropped (never thrown), and links are always built from our own origin +
 * a validated video id, so a crafted link can't redirect anywhere.
 */
import type { DisplayMode, PracticeSettings } from '../types';
import { BLANK_STRATEGIES, type BlankStrategy } from './blanks';
import type { PassageLength } from './passages';
import { isVideoId } from './youtubeUrl';

/** The settings a challenge link carries. */
export type ChallengeSettings = Pick<
  PracticeSettings,
  | 'mode'
  | 'blankStrategy'
  | 'passage'
  | 'noBackspace'
  | 'speedRun'
  | 'shadow'
  | 'sprintLength'
  | 'sprintBudget'
  | 'stopOnError'
  | 'punctuation'
  | 'capitals'
  | 'accents'
  | 'playbackRate'
>;

export interface ChallengePreset {
  videoId: string;
  /** Start offset in whole seconds (the existing `?t=`). */
  start?: number;
  /** Caption language code (the existing `?lang=`). */
  lang?: string;
  settings: Partial<ChallengeSettings>;
}

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5] as const;
export const SPRINT_COUNTS = [0, 5, 10] as const;
export const SPRINT_ERRORS = [0, 1, 3] as const;
/** Longest start offset accepted (12 h — longer than any video we can caption). */
export const MAX_START_S = 12 * 3600;
const MAX_PARAM_LEN = 32;
const LANG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8}){0,3}$/;

const PACE_TO_URL: Record<PassageLength, string> = { sentence: 'sentence', medium: 'few', long: 'paragraph' };
const MODE_TO_URL: Record<DisplayMode, string> = { visible: 'text', blanks: 'blanks', dictation: 'dictation' };
const invert = <K extends string>(m: Record<K, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k])) as Record<string, K>;
const PACE_FROM_URL = invert(PACE_TO_URL);
const MODE_FROM_URL = invert(MODE_TO_URL);
const BLANK_IDS = new Set<string>(BLANK_STRATEGIES.map((s) => s.id));

/** URL parameter → setting. Order is the order they appear in a shared link. */
const BOOL_PARAMS = {
  noBackspace: 'noBackspace',
  speedRun: 'speedRun',
  shadow: 'shadow',
  stopOnError: 'stopOnError',
  punctuation: 'punctuation',
  caseSensitive: 'capitals',
  accents: 'accents',
} as const satisfies Record<string, keyof ChallengeSettings>;

/** Every query parameter that marks a link as a challenge (`t` and `lang` are ordinary links too). */
export const CHALLENGE_PARAMS = ['pace', 'mode', 'blankStrategy', ...Object.keys(BOOL_PARAMS), 'sprintCount', 'sprintErrors', 'playbackRate'] as const;

/** `?t=` → whole seconds in [0, MAX_START_S]; accepts 90, 90s, 1m30s, 1h2m3s. Anything else → 0. */
export function parseStartSeconds(raw: string | null | undefined): number {
  if (!raw || raw.length > MAX_PARAM_LEN) return 0;
  let s: number;
  if (/^\d+(?:\.\d+)?$/.test(raw)) s = Number(raw);
  else {
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
    if (!m || !(m[1] || m[2] || m[3])) return 0;
    s = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
  }
  return Number.isFinite(s) && s > 0 ? Math.min(Math.floor(s), MAX_START_S) : 0;
}

export function isLangCode(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 35 && LANG.test(v);
}

function parseBool(raw: string): boolean | undefined {
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return undefined;
}

function parseOneOf<T extends number>(raw: string, allowed: readonly T[]): T | undefined {
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return undefined;
  const n = Number(raw);
  return allowed.find((a) => a === n);
}

export interface ParsedChallenge extends ChallengePreset {
  /** Challenge parameters that were present but invalid (dropped). */
  ignored: string[];
}

/**
 * Read a challenge from a `/watch/:id` URL. Returns null when the link carries no challenge
 * parameters or the video id is not a valid YouTube id. Invalid values are dropped, never thrown.
 */
export function parseChallenge(videoId: string, params: URLSearchParams): ParsedChallenge | null {
  if (!isVideoId(videoId)) return null;
  if (!CHALLENGE_PARAMS.some((k) => params.has(k))) return null;

  const settings: Partial<ChallengeSettings> = {};
  const ignored: string[] = [];
  const read = (key: string): string | null => {
    const v = params.get(key);
    if (v === null) return null;
    if (v.length > MAX_PARAM_LEN) {
      ignored.push(key);
      return null;
    }
    return v;
  };
  const take = <K extends keyof ChallengeSettings>(key: string, field: K, value: ChallengeSettings[K] | undefined) => {
    if (value === undefined) ignored.push(key);
    else settings[field] = value;
  };

  const pace = read('pace');
  if (pace !== null) take('pace', 'passage', Object.hasOwn(PACE_FROM_URL, pace) ? PACE_FROM_URL[pace] : undefined);
  const mode = read('mode');
  if (mode !== null) take('mode', 'mode', Object.hasOwn(MODE_FROM_URL, mode) ? MODE_FROM_URL[mode] : undefined);
  const strategy = read('blankStrategy');
  if (strategy !== null) take('blankStrategy', 'blankStrategy', BLANK_IDS.has(strategy) ? (strategy as BlankStrategy) : undefined);
  for (const [key, field] of Object.entries(BOOL_PARAMS) as [keyof typeof BOOL_PARAMS, (typeof BOOL_PARAMS)[keyof typeof BOOL_PARAMS]][]) {
    const raw = read(key);
    if (raw !== null) take(key, field, parseBool(raw));
  }
  const count = read('sprintCount');
  if (count !== null) take('sprintCount', 'sprintLength', parseOneOf(count, SPRINT_COUNTS));
  const errs = read('sprintErrors');
  if (errs !== null) take('sprintErrors', 'sprintBudget', parseOneOf(errs, SPRINT_ERRORS));
  const rate = read('playbackRate');
  if (rate !== null) take('playbackRate', 'playbackRate', parseOneOf(rate, PLAYBACK_RATES));

  // No backspace replaces stop-on-error (the same rule the settings panel applies).
  if (settings.noBackspace) settings.stopOnError = false;

  const start = parseStartSeconds(params.get('t'));
  const langRaw = params.get('lang');
  const lang = isLangCode(langRaw) ? langRaw : undefined;
  if (langRaw !== null && !lang) ignored.push('lang');
  return { videoId, ...(start ? { start } : {}), ...(lang ? { lang } : {}), settings, ignored };
}

/** The challenge part of a full settings object. */
export function pickChallenge(s: PracticeSettings): ChallengeSettings {
  return {
    mode: s.mode,
    blankStrategy: s.blankStrategy,
    passage: s.passage ?? 'sentence',
    noBackspace: s.noBackspace,
    speedRun: s.speedRun,
    shadow: s.shadow,
    sprintLength: s.sprintLength,
    sprintBudget: s.sprintBudget,
    stopOnError: s.stopOnError,
    punctuation: s.punctuation,
    capitals: s.capitals,
    accents: s.accents,
    playbackRate: s.playbackRate,
  };
}

/** `/watch/:id?…` for a preset (null for an invalid video id). Every setting is spelled out. */
export function challengePath(p: { videoId: string; start?: number; lang?: string; settings: ChallengeSettings }): string | null {
  if (!isVideoId(p.videoId)) return null;
  const s = p.settings;
  const q = new URLSearchParams();
  const start = p.start ? parseStartSeconds(String(Math.floor(p.start))) : 0;
  if (start) q.set('t', String(start));
  if (p.lang && isLangCode(p.lang)) q.set('lang', p.lang);
  q.set('pace', PACE_TO_URL[s.passage] ?? 'sentence');
  q.set('mode', MODE_TO_URL[s.mode] ?? 'text');
  if (s.mode === 'blanks' && BLANK_IDS.has(s.blankStrategy)) q.set('blankStrategy', s.blankStrategy);
  for (const [key, field] of Object.entries(BOOL_PARAMS) as [string, keyof ChallengeSettings][]) q.set(key, s[field] ? '1' : '0');
  q.set('sprintCount', String(parseOneOf(String(s.sprintLength), SPRINT_COUNTS) ?? 0));
  q.set('sprintErrors', String(parseOneOf(String(s.sprintBudget), SPRINT_ERRORS) ?? 1));
  q.set('playbackRate', String(parseOneOf(String(s.playbackRate), PLAYBACK_RATES) ?? 1));
  return `/watch/${p.videoId}?${q.toString()}`;
}

/** Absolute share link. `origin` must be an http(s) origin (pass `window.location.origin`). */
export function challengeUrl(origin: string, p: Parameters<typeof challengePath>[0]): string | null {
  const path = challengePath(p);
  if (!path) return null;
  let base: URL;
  try {
    base = new URL(origin);
  } catch {
    return null;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;
  return `${base.origin}${path}`;
}

/** The same URL parameters without the challenge ones (keeps `t`, `lang` and anything else). */
export function withoutChallenge(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const k of CHALLENGE_PARAMS) next.delete(k);
  return next;
}

/** Short human labels for a preset — the challenge banner and the stats card tags. */
export function challengeLabels(s: Partial<ChallengeSettings>): string[] {
  const out: string[] = [];
  if (s.mode) out.push(s.mode === 'visible' ? 'text' : s.mode === 'blanks' ? `blanks${s.blankStrategy ? ` · ${BLANK_STRATEGIES.find((b) => b.id === s.blankStrategy)?.label ?? s.blankStrategy}` : ''}` : 'dictation');
  if (s.passage) out.push(s.passage === 'sentence' ? 'sentence pace' : s.passage === 'medium' ? 'few sentences' : 'paragraphs');
  if (s.noBackspace) out.push('no backspace');
  else if (s.stopOnError) out.push('stop on error');
  if (s.sprintLength) out.push(`sprint ${s.sprintLength} · ${s.sprintBudget ?? 1} err`);
  if (s.shadow) out.push('shadow');
  if (s.speedRun) out.push('speed run');
  if (s.punctuation === false) out.push('no punctuation');
  if (s.capitals === false) out.push('no caps');
  if (s.playbackRate !== undefined && s.playbackRate !== 1) out.push(`${s.playbackRate}x`);
  return out;
}
