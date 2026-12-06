import crypto from 'node:crypto';
import { z } from 'zod';
import { TtlCache } from '../cache.js';
import { getVideos, isPracticeable, type FeedPage } from '../youtubeApi.js';

/** A lazily-produced, ordered stream of video ids (e.g. a merged subscriptions timeline). */
export interface IdStream {
  next(token: string, count: number): Promise<string[]>;
  readonly done: boolean;
}

interface StreamState {
  cursor: string;
  createdAt: number;
  stream: IdStream;
  emitted: string[];
  lock: Promise<unknown>;
}

const PAGE_SIZE = 24;
/** Reuse a stream for a fresh first-page load within this window instead of rebuilding it (saves quota). */
const FIRST_PAGE_REUSE_MS = 5 * 60 * 1000;
const states = new TtlCache<StreamState>(1000, 30 * 60 * 1000);

const Token = z.object({ c: z.string().max(40), o: z.number().int().min(0).max(5000) });

function encodeToken(cursor: string, offset: number): string {
  return Buffer.from(JSON.stringify({ c: cursor, o: offset })).toString('base64url');
}

function decodeToken(token: string | undefined): { c: string; o: number } | null {
  if (!token) return null;
  try {
    return Token.parse(JSON.parse(Buffer.from(token, 'base64url').toString('utf8')));
  } catch {
    return null;
  }
}

/**
 * Serve page-sized slices of a per-user stream. The stream lives in memory, so "Load more"
 * continues exactly where the previous page stopped. If the server restarted or the state
 * expired, the stream is rebuilt and advanced to the requested offset.
 */
export async function pageFromStream(
  key: string,
  accessToken: string,
  pageToken: string | undefined,
  create: () => IdStream,
): Promise<FeedPage> {
  const requested = decodeToken(pageToken);
  let state = states.get(key);

  const fresh = () => {
    const s: StreamState = { cursor: crypto.randomBytes(6).toString('base64url'), createdAt: Date.now(), stream: create(), emitted: [], lock: Promise.resolve() };
    states.set(key, s);
    return s;
  };

  if (!requested) {
    if (!state || Date.now() - state.createdAt > FIRST_PAGE_REUSE_MS) state = fresh();
  } else if (!state || state.cursor !== requested.c) {
    state = fresh();
  }

  const offset = requested && requested.c === state.cursor ? requested.o : 0;
  const s = state;

  // Serialise pulls on the same stream (double-clicks, parallel tabs).
  const ensure = (upTo: number) => {
    const run = s.lock.then(async () => {
      const need = upTo - s.emitted.length;
      if (need > 0 && !s.stream.done) s.emitted.push(...(await s.stream.next(accessToken, need)));
    });
    s.lock = run.catch(() => undefined);
    return run;
  };

  // Shorts, live streams and removed videos get filtered out after the fact; if that leaves the
  // page sparse, pull another window (bounded) so "Load more" always shows something new.
  const items: FeedPage['items'] = [];
  let end = offset;
  for (let attempt = 0; attempt < 3 && items.length < PAGE_SIZE / 2; attempt++) {
    await ensure(end + PAGE_SIZE);
    const ids = s.emitted.slice(end, end + PAGE_SIZE);
    if (!ids.length) break;
    items.push(...(await getVideos(ids, accessToken)).filter(isPracticeable));
    end += ids.length;
  }

  const hasMore = end < s.emitted.length || !s.stream.done;
  return { items, nextPageToken: hasMore && end > offset ? encodeToken(s.cursor, end) : undefined };
}
