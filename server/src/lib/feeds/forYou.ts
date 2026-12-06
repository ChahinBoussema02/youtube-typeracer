import { config } from '../../config.js';
import { ytGet, type VideoResource } from '../youtubeApi.js';
import type { IdStream } from './pager.js';
import { SubscriptionStream } from './subscriptions.js';

/**
 * The YouTube Data API does not expose YouTube's own Home recommendations, so "For you" is
 * assembled from the user's own signals:
 *
 *  - interest searches   topics mined from liked videos' tags/titles, captioned videos only
 *  - category trending   what's popular right now in the categories the user likes most
 *  - subscriptions       fresh uploads from followed channels
 *  - trending            general fallback so the feed is never empty
 *
 * Sources are interleaved round-robin and de-duplicated; liked videos are excluded.
 */

export interface InterestProfile {
  categories: string[];
  keywords: string[];
  likedIds: string[];
}

interface Source {
  name: string;
  buffer: string[];
  exhausted: boolean;
  /** How many ids to take from this source per round. */
  weight: number;
  fetch(token: string): Promise<void>;
}

const STOPWORDS = new Set(
  `the a an and or but of to in on for with at by from is are was were be been it this that these those i you he she we they my your our
  how what why when who which vs video videos official full new best top episode part ep live music feat ft lyrics hd 4k 2023 2024 2025 2026
  vlog shorts short trailer review reaction podcast channel youtube`.split(/\s+/),
);

/** YouTube category ids that make poor typing material (music, gaming streams). */
const DEPRIORITISED_CATEGORIES = new Set(['10', '20']);

export function buildProfile(liked: VideoResource[]): InterestProfile {
  const categoryCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();
  const wordCounts = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);

  for (const v of liked) {
    if (v.snippet?.categoryId) bump(categoryCounts, v.snippet.categoryId);
    const channel = (v.snippet?.channelTitle ?? '').toLowerCase();
    for (const raw of v.snippet?.tags ?? []) {
      const tag = raw.toLowerCase().trim();
      if (tag.length < 3 || tag.length > 40 || /^\d+$/.test(tag) || STOPWORDS.has(tag) || tag === channel) continue;
      bump(tagCounts, tag);
    }
    for (const w of (v.snippet?.title ?? '').toLowerCase().split(/[^\p{L}\p{N}']+/u)) {
      if (w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w)) bump(wordCounts, w);
    }
  }

  const ranked = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const categories = ranked(categoryCounts);
  const preferred = categories.filter((c) => !DEPRIORITISED_CATEGORIES.has(c));
  const tags = ranked(tagCounts).filter((t) => (tagCounts.get(t) ?? 0) >= 2);
  const words = ranked(wordCounts).filter((w) => (wordCounts.get(w) ?? 0) >= 2);

  return {
    categories: (preferred.length ? preferred : categories).slice(0, 3),
    keywords: [...new Set([...tags, ...words])].slice(0, 12),
    likedIds: liked.map((v) => v.id),
  };
}

function searchSource(name: string, query: string): Source {
  let pageToken: string | undefined;
  const src: Source = {
    name,
    buffer: [],
    exhausted: false,
    weight: 2,
    async fetch(token) {
      const res = await ytGet<{ items: { id: { videoId?: string } }[]; nextPageToken?: string }>(
        'search',
        {
          part: 'id',
          type: 'video',
          q: query,
          videoCaption: 'closedCaption', // only videos you can actually type along to
          videoEmbeddable: 'true',
          safeSearch: 'moderate',
          maxResults: 25,
          pageToken,
        },
        token,
      );
      src.buffer.push(...res.items.map((i) => i.id.videoId).filter((id): id is string => Boolean(id)));
      pageToken = res.nextPageToken;
      if (!pageToken) src.exhausted = true;
    },
  };
  return src;
}

function chartSource(name: string, categoryId?: string): Source {
  let pageToken: string | undefined;
  const src: Source = {
    name,
    buffer: [],
    exhausted: false,
    weight: 1,
    async fetch(token) {
      const res = await ytGet<{ items: { id: string }[]; nextPageToken?: string }>(
        'videos',
        { part: 'id', chart: 'mostPopular', regionCode: config.youtubeRegion, videoCategoryId: categoryId, maxResults: 25, pageToken },
        token,
      );
      src.buffer.push(...res.items.map((i) => i.id));
      pageToken = res.nextPageToken;
      if (!pageToken) src.exhausted = true;
    },
  };
  return src;
}

function streamSource(name: string, stream: IdStream): Source {
  const src: Source = {
    name,
    buffer: [],
    exhausted: false,
    weight: 1,
    async fetch(token) {
      src.buffer.push(...(await stream.next(token, 8)));
      if (stream.done) src.exhausted = true;
    },
  };
  return src;
}

export class ForYouStream implements IdStream {
  private sources: Source[] | null = null;
  private readonly seen = new Set<string>();
  private finished = false;
  profile: InterestProfile | null = null;

  get done(): boolean {
    return this.finished;
  }

  private async init(token: string): Promise<Source[]> {
    const liked = await ytGet<{ items: VideoResource[] }>('videos', { part: 'snippet', myRating: 'like', maxResults: 50 }, token).catch(
      (err: { status?: number }) => {
        if (err.status === 401 || err.status === 403) throw err;
        return { items: [] as VideoResource[] };
      },
    );
    const profile = buildProfile(liked.items);
    this.profile = profile;
    profile.likedIds.forEach((id) => this.seen.add(id));

    const sources: Source[] = [];
    // YouTube search supports "|" as OR, so two queries cover up to 8 interests for 2×100 quota units per refill.
    const [first, second] = [profile.keywords.slice(0, 4), profile.keywords.slice(4, 8)];
    if (first.length) sources.push(searchSource('interests', first.join('|')));
    for (const c of profile.categories) sources.push(chartSource(`category:${c}`, c));
    sources.push(streamSource('subscriptions', new SubscriptionStream(30)));
    if (second.length) sources.push(searchSource('more-interests', second.join('|')));
    sources.push(chartSource('trending'));
    return sources;
  }

  async next(token: string, count: number): Promise<string[]> {
    this.sources ??= await this.init(token);
    const out: string[] = [];
    let idleRounds = 0;

    while (out.length < count) {
      let progressed = false;
      for (const src of this.sources) {
        if (out.length >= count) break;
        if (!src.buffer.length && !src.exhausted) {
          try {
            await src.fetch(token);
          } catch (err) {
            const status = (err as { status?: number }).status;
            if (status === 401) throw err;
            // Quota/unsupported-chart errors on one source shouldn't empty the whole feed.
            src.exhausted = true;
          }
        }
        let taken = 0;
        while (taken < src.weight && src.buffer.length && out.length < count) {
          const id = src.buffer.shift()!;
          if (this.seen.has(id)) continue;
          this.seen.add(id);
          out.push(id);
          taken++;
          progressed = true;
        }
      }
      idleRounds = progressed ? 0 : idleRounds + 1;
      // Everything drained, or sources keep returning only already-seen videos.
      if (this.sources.every((s) => s.exhausted && !s.buffer.length) || idleRounds >= 5) {
        this.finished = true;
        break;
      }
    }
    return out;
  }
}
