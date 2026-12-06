import { config } from '../config.js';
import { HttpError } from './httpError.js';

const API = 'https://www.googleapis.com/youtube/v3';

export interface VideoSummary {
  id: string;
  title: string;
  channelTitle: string;
  thumbnail: string;
  publishedAt: string;
  /** seconds, 0 when unknown */
  duration: number;
  hasCaptions: boolean;
}

export interface FeedPage {
  items: VideoSummary[];
  nextPageToken?: string;
}

interface Thumbs {
  default?: { url: string };
  medium?: { url: string };
  high?: { url: string };
  standard?: { url: string };
  maxres?: { url: string };
}

export interface VideoResource {
  id: string;
  snippet?: {
    title: string;
    channelTitle: string;
    publishedAt: string;
    thumbnails: Thumbs;
    liveBroadcastContent?: string;
    categoryId?: string;
    tags?: string[];
  };
  contentDetails?: { duration?: string; caption?: string };
}

export async function ytGet<T>(path: string, params: Record<string, string | number | undefined>, token: string): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
  const res = await fetch(`${API}/${path}?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw await toHttpError(res);
  return (await res.json()) as T;
}

interface GoogleErrorBody {
  error?: { message?: string; errors?: { reason?: string }[]; details?: { reason?: string }[] };
}

/** Translate Google API failures into errors the UI can act on. */
async function toHttpError(res: Response): Promise<HttpError> {
  let body: GoogleErrorBody = {};
  try {
    body = (await res.json()) as GoogleErrorBody;
  } catch {
    /* non-JSON body */
  }
  const message = body.error?.message ?? `YouTube API error (${res.status})`;
  const reasons = [...(body.error?.errors ?? []), ...(body.error?.details ?? [])].map((e) => e.reason ?? '');

  if (res.status === 401) return new HttpError(401, 'Your Google session expired. Please sign in again.', 'unauthenticated');
  if (reasons.includes('insufficientPermissions') || reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT') || /insufficient authentication scopes/i.test(message)) {
    return new HttpError(
      403,
      'YouTube access was not granted. Sign in again and tick the "View your YouTube account" box on Google\'s consent screen.',
      'insufficient_scope',
    );
  }
  if (reasons.includes('accessNotConfigured') || reasons.includes('SERVICE_DISABLED') || /has not been used in project|is disabled/i.test(message)) {
    return new HttpError(
      503,
      'The YouTube Data API v3 is not enabled for this Google Cloud project. Enable it in the console, wait a minute, then retry.',
      'youtube_api_disabled',
    );
  }
  if (reasons.includes('quotaExceeded') || reasons.includes('dailyLimitExceeded')) {
    return new HttpError(429, 'The daily YouTube API quota for this project is used up. Try again tomorrow.', 'quota_exceeded');
  }
  return new HttpError(502, message, 'youtube_api_error');
}

/** ISO-8601 duration (PT1H2M3S) → seconds */
export function parseIsoDuration(iso?: string): number {
  if (!iso) return 0;
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!m) return 0;
  const [, d, h, min, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0);
}

function pickThumb(t: Thumbs | undefined, id: string): string {
  return t?.high?.url ?? t?.medium?.url ?? t?.standard?.url ?? t?.default?.url ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

function toSummary(v: VideoResource): VideoSummary | null {
  if (!v.snippet || v.snippet.liveBroadcastContent === 'live' || v.snippet.liveBroadcastContent === 'upcoming') return null;
  return {
    id: v.id,
    title: v.snippet.title,
    channelTitle: v.snippet.channelTitle,
    thumbnail: pickThumb(v.snippet.thumbnails, v.id),
    publishedAt: v.snippet.publishedAt,
    duration: parseIsoDuration(v.contentDetails?.duration),
    hasCaptions: v.contentDetails?.caption === 'true',
  };
}

export function compact(items: VideoResource[]): VideoSummary[] {
  return items.map(toSummary).filter((v): v is VideoSummary => v !== null);
}

/** Shorts are too short to practise on; 0 means unknown duration. */
export function isPracticeable(v: VideoSummary): boolean {
  return v.duration === 0 || v.duration > 60;
}

/** Full details for up to 50 ids, returned in the order given (missing/private videos are dropped). */
export async function getVideos(ids: string[], token: string): Promise<VideoSummary[]> {
  if (!ids.length) return [];
  const data = await ytGet<{ items: VideoResource[] }>(
    'videos',
    { part: 'snippet,contentDetails', id: ids.slice(0, 50).join(','), maxResults: 50 },
    token,
  );
  const byId = new Map(compact(data.items).map((v) => [v.id, v]));
  return ids.map((id) => byId.get(id)).filter((v): v is VideoSummary => v !== undefined);
}

/** Run `fn` over `items` with at most `limit` in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i]!) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

const MAX_RESULTS = 24;

/** The YouTube Data API does not expose the personalised Home feed; "Trending" is the closest public equivalent. */
export async function getTrending(token: string, pageToken?: string): Promise<FeedPage> {
  const data = await ytGet<{ items: VideoResource[]; nextPageToken?: string }>(
    'videos',
    { part: 'snippet,contentDetails', chart: 'mostPopular', regionCode: config.youtubeRegion, maxResults: MAX_RESULTS, pageToken },
    token,
  );
  return { items: compact(data.items), nextPageToken: data.nextPageToken };
}

export async function getLiked(token: string, pageToken?: string): Promise<FeedPage> {
  const data = await ytGet<{ items: VideoResource[]; nextPageToken?: string }>(
    'videos',
    { part: 'snippet,contentDetails', myRating: 'like', maxResults: MAX_RESULTS, pageToken },
    token,
  );
  return { items: compact(data.items), nextPageToken: data.nextPageToken };
}
