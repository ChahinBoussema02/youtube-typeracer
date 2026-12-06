import type { DuckPolicy, SoundPack } from './lib/sound/policy';
import type { AccentId } from './lib/theme';
import type { BlankStrategy } from './lib/blanks';
import type { PassageLength } from './lib/passages';

export interface User {
  id: string;
  name: string;
  email: string;
  picture: string;
}

export interface VideoSummary {
  id: string;
  title: string;
  channelTitle: string;
  thumbnail: string;
  publishedAt: string;
  duration: number;
  hasCaptions: boolean;
}

export interface FeedPage {
  items: VideoSummary[];
  nextPageToken?: string;
}

export type FeedKind = 'foryou' | 'subscriptions' | 'liked' | 'trending';

export interface Segment {
  index: number;
  start: number;
  duration: number;
  text: string;
}

export interface CaptionTrack {
  lang: string;
  name: string;
  kind: 'standard' | 'asr';
  supported: boolean;
  reason?: 'ime' | 'rtl';
}

export interface TranscriptResponse {
  videoId: string;
  lang: string;
  /** 'custom' = captions the user pasted or uploaded. */
  kind: 'standard' | 'asr' | 'custom';
  /** Pasted plain text: timings are estimated. */
  timing?: 'estimated';
  format?: 'srt' | 'vtt' | 'text';
  tracks: CaptionTrack[];
  meta: { title: string; author: string; thumbnail: string } | null;
  segments: Segment[];
}

/** Outcome of typing one sentence. */
export interface SegmentResult {
  index: number;
  text: string;
  wpm: number;
  rawWpm: number;
  accuracy: number;
  errors: number;
  keystrokes: number;
  correctChars: number;
  timeMs: number;
  skipped: boolean;
  /** Target positions of every wrong keystroke (repeats = repeated misses). */
  errorPositions?: number[];
  /** When each character was accepted, ms from the first keystroke. */
  charTimes?: (number | null)[];
  /** Percent faster than baseline when this was a Speed Run. */
  speedRun?: number;
  /** Ghost (previous best) WPM for this sentence, if there was one. */
  ghostWpm?: number;
}

export type DisplayMode = 'visible' | 'blanks' | 'dictation';

export interface PracticeSettings {
  mode: DisplayMode;
  punctuation: boolean;
  capitals: boolean;
  /** Require accented letters (é, ñ, ü…); off lets you type plain letters instead. */
  accents: boolean;
  /** Preferred caption language ('' = English / best available). */
  captionLang: string;
  /** Wrong keys are rejected instead of typed — no backspacing needed. */
  stopOnError: boolean;
  playbackRate: number;
  /** Challenge: wrong keys are typed and locked in — no corrections, raw precision. */
  noBackspace: boolean;
  /** Challenge: flag sentences finished clearly faster than your baseline. */
  speedRun: boolean;
  /** Race a pace marker of your previous best on this video. */
  ghost: boolean;
  /** How much to type between pauses: one sentence, a few, or a paragraph. */
  passage: PassageLength;
  /** Which words Smart Blanks hides. */
  blankStrategy: BlankStrategy;
  /** Replay each accurately typed sentence once so you can speak along before moving on. */
  shadow: boolean;
  /** Precision Sprint length in sentences (0 = off). */
  sprintLength: 0 | 5 | 10;
  /** Wrong keys allowed in a sprint before it ends. */
  sprintBudget: 0 | 1 | 3;
}


/** App-wide look & sound preferences (persisted as `ytr:prefs`). */
export interface AppPrefs {
  soundPack: SoundPack;
  volume: number;
  muted: boolean;
  duck: DuckPolicy;
  accent: AccentId;
}
