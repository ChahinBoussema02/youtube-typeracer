import { getSubtitles } from 'youtube-caption-extractor';
import { TtlCache } from '../cache.js';
import { HttpError } from '../httpError.js';
import {
  chooseTrack,
  normalizeTracks,
  trackFromTimedtextUrl,
  type CaptionTrack,
  type RawCaptionTrack,
} from './languages.js';
import { parseCaptions, type CaptionFormat } from './parseCaptions.js';
import { segmentTranscript, type CaptionCue, type Segment } from './segment.js';

export interface VideoMeta {
  title: string;
  author: string;
  thumbnail: string;
}

export interface TranscriptResult {
  videoId: string;
  /** Language actually served ('und' for pasted captions). */
  lang: string;
  /** 'custom' = captions the user pasted or uploaded. */
  kind: CaptionTrack['kind'] | 'custom';
  /** Pasted plain text has estimated, not real, timings. */
  timing?: 'estimated';
  /** Format of pasted captions. */
  format?: CaptionFormat;
  meta: VideoMeta | null;
  segments: Segment[];
  /** Every caption language the video offers. */
  tracks: CaptionTrack[];
}

export interface TranscriptOptions {
  /** Preferred language; defaults to English. */
  lang?: string;
  /** Exactly this language or fail — used when the user picks one explicitly. */
  strict?: boolean;
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const cache = new TtlCache<TranscriptResult>(400, 6 * 60 * 60 * 1000);
const inflight = new Map<string, Promise<TranscriptResult>>();

export function assertVideoId(id: string): void {
  if (!VIDEO_ID.test(id)) throw new HttpError(400, 'Invalid YouTube video id', 'invalid_video_id');
}

interface Download {
  cues: CaptionCue[];
  rawTracks: RawCaptionTrack[];
  served: { lang: string; kind: CaptionTrack['kind'] } | null;
}

/**
 * Download captions while observing the library's own requests (via its documented custom
 * `fetch` option). The player response carries the full track list, and the caption URL tells
 * us which track was actually served — the library silently falls back to the first track when
 * the requested language is missing, so we must check.
 */
async function download(videoId: string, lang: string): Promise<Download> {
  let rawTracks: RawCaptionTrack[] = [];
  let captionUrl: string | undefined;

  const observingFetch: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('/youtubei/v1/player') && !rawTracks.length) {
      try {
        const data = (await res.clone().json()) as {
          captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: RawCaptionTrack[] } };
        };
        rawTracks = data.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
      } catch {
        /* not JSON — leave it to the library */
      }
    } else if (url.includes('/api/timedtext')) {
      captionUrl = url;
    }
    return res;
  };

  const subs = await getSubtitles({ videoID: videoId, lang, fetch: observingFetch });
  const cues = subs
    .map((s) => ({ start: Number(s.start), dur: Number(s.dur), text: s.text }))
    .filter((c) => c.text.trim().length > 0);
  return { cues, rawTracks, served: trackFromTimedtextUrl(captionUrl) };
}

/** Official, key-less oEmbed endpoint for title/channel of any public video. */
async function fetchMeta(videoId: string): Promise<VideoMeta | null> {
  try {
    const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string };
    return { title: data.title ?? '', author: data.author_name ?? '', thumbnail: data.thumbnail_url ?? '' };
  } catch {
    return null;
  }
}

const NO_CAPTIONS = () =>
  new HttpError(404, 'No captions are available for this video. Try one with subtitles or auto-generated captions.', 'no_captions');

function languageLabel(tracks: CaptionTrack[], lang: string): string {
  return tracks.find((t) => t.lang === lang)?.name ?? lang;
}

async function load(videoId: string, { lang, strict = false }: TranscriptOptions): Promise<TranscriptResult> {
  const requested = lang ?? 'en';
  const [first, meta] = await Promise.all([
    download(videoId, requested).catch((err: unknown) => {
      console.warn(`[transcript] ${videoId}:`, (err as Error).message);
      throw NO_CAPTIONS();
    }),
    fetchMeta(videoId),
  ]);

  const tracks = normalizeTracks(first.rawTracks);
  if (!tracks.length && !first.cues.length) throw NO_CAPTIONS();

  // Decide which track we actually want.
  let wanted: CaptionTrack | null;
  if (strict) {
    wanted = tracks.find((t) => t.lang === requested) ?? null;
    if (!wanted && tracks.length) {
      throw new HttpError(404, `This video has no ${requested} captions.`, 'language_unavailable');
    }
    if (wanted && !wanted.supported) {
      throw new HttpError(422, `Typing in ${wanted.name} isn't supported yet.`, 'unsupported_language');
    }
  } else {
    wanted = chooseTrack(tracks, requested);
    if (!wanted && tracks.length) {
      throw new HttpError(
        422,
        `This video only has captions in ${tracks.map((t) => t.name).join(', ')}, which can't be typed here yet.`,
        'unsupported_language',
      );
    }
  }

  let result = first;
  // The library picked something else (e.g. its silent first-track fallback) — ask for the right one.
  if (wanted && first.served && first.served.lang !== wanted.lang) {
    result = await download(videoId, wanted.lang);
    if (result.served && result.served.lang !== wanted.lang) {
      throw new HttpError(502, `Couldn't load the ${languageLabel(tracks, wanted.lang)} captions. Please try again.`, 'caption_fetch_failed');
    }
  }

  const served = result.served ?? (wanted ? { lang: wanted.lang, kind: wanted.kind } : { lang: requested, kind: 'standard' as const });
  const segments = segmentTranscript(result.cues);
  if (!segments.length) throw new HttpError(404, 'Captions for this video contain no typeable text.', 'no_captions');

  return { videoId, lang: served.lang, kind: served.kind, meta, segments, tracks };
}

export async function getTranscript(videoId: string, options: TranscriptOptions = {}): Promise<TranscriptResult> {
  assertVideoId(videoId);
  const key = `${videoId}:${options.lang ?? '*'}:${options.strict ? 'strict' : 'auto'}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const pending = inflight.get(key);
  if (pending) return pending;

  const job = load(videoId, options).then((result) => {
    cache.set(key, result);
    // A resolved track is also the exact answer for a strict request in that language.
    cache.set(`${videoId}:${result.lang}:strict`, result);
    return result;
  });
  inflight.set(key, job);
  try {
    return await job;
  } finally {
    inflight.delete(key);
  }
}

/** Most sentences a pasted transcript may produce (a 3-hour talk is ~2000). */
export const MAX_CUSTOM_SEGMENTS = 5000;

/**
 * Captions supplied by the user (when YouTube's are missing or blocked): parsed, normalised
 * and split into sentences with exactly the same pipeline as YouTube captions. Not cached —
 * the content lives in the user's browser.
 */
export async function customTranscript(videoId: string, content: string, opts: { durationSec?: number } = {}): Promise<TranscriptResult> {
  assertVideoId(videoId);
  const parsed = parseCaptions(content, opts);
  if (!parsed.cues.length) {
    throw new HttpError(
      422,
      parsed.format === 'text' ? 'That text has nothing typeable in it.' : `Couldn't find any timed captions in that ${parsed.format.toUpperCase()} file.`,
      'invalid_captions',
    );
  }
  const segments = segmentTranscript(parsed.cues);
  if (!segments.length) throw new HttpError(422, 'Those captions contain no typeable text.', 'invalid_captions');
  if (segments.length > MAX_CUSTOM_SEGMENTS) throw new HttpError(413, 'That transcript is too long.', 'captions_too_long');
  const meta = await fetchMeta(videoId);
  return {
    videoId,
    lang: 'und',
    kind: 'custom',
    format: parsed.format,
    ...(parsed.estimated ? { timing: 'estimated' as const } : {}),
    meta,
    segments,
    tracks: [],
  };
}
