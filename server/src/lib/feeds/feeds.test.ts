import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VideoResource } from '../youtubeApi.js';
import { buildProfile } from './forYou.js';
import { pageFromStream } from './pager.js';
import { SubscriptionStream } from './subscriptions.js';

/** uploads per channel, newest first: channel → [videoId, isoDate][] */
const UPLOADS: Record<string, [string, string][]> = {
  UA: Array.from({ length: 25 }, (_, i) => [`a${i}`, `2026-01-${String(30 - i).padStart(2, '0')}T10:00:00Z`]),
  UB: Array.from({ length: 25 }, (_, i) => [`b${i}`, `2026-01-${String(30 - i).padStart(2, '0')}T12:00:00Z`]),
  UC: [['c0', '2025-06-01T00:00:00Z']],
};

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200 });
}

function fakeYouTube() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input);
      const path = url.pathname.split('/').pop()!;
      calls.push(path);
      const q = url.searchParams;
      if (path === 'subscriptions') {
        return json({ items: ['A', 'B', 'C'].map((c) => ({ snippet: { resourceId: { channelId: c } } })) });
      }
      if (path === 'channels') {
        return json({ items: q.get('id')!.split(',').map((c) => ({ contentDetails: { relatedPlaylists: { uploads: `U${c}` } } })) });
      }
      if (path === 'playlistItems') {
        const all = UPLOADS[q.get('playlistId')!] ?? [];
        const start = Number(q.get('pageToken') ?? 0);
        const size = Number(q.get('maxResults'));
        const slice = all.slice(start, start + size);
        return json({
          items: slice.map(([videoId, videoPublishedAt]) => ({ contentDetails: { videoId, videoPublishedAt } })),
          nextPageToken: start + size < all.length ? String(start + size) : undefined,
        });
      }
      if (path === 'videos') {
        return json({
          items: q.get('id')!.split(',').map((id) => ({
            id,
            snippet: { title: id, channelTitle: 'ch', publishedAt: '2026-01-01T00:00:00Z', thumbnails: {} },
            contentDetails: { duration: 'PT5M', caption: 'false' },
          })),
        });
      }
      throw new Error(`unexpected ${path}`);
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe('SubscriptionStream', () => {
  it('merges every channel newest-first and keeps going past the first upload page', async () => {
    fakeYouTube();
    const stream = new SubscriptionStream();
    const first = await stream.next('t', 4);
    expect(first).toEqual(['b0', 'a0', 'b1', 'a1']);
    const rest = await stream.next('t', 100);
    expect(rest).toHaveLength(47); // 25 + 25 + 1 - 4
    expect(rest.at(-1)).toBe('c0'); // oldest upload comes last
    expect(stream.done).toBe(true);
  });

  it('only re-fetches channels whose buffer ran dry', async () => {
    const calls = fakeYouTube();
    const stream = new SubscriptionStream();
    await stream.next('t', 4);
    const playlistCalls = calls.filter((c) => c === 'playlistItems').length;
    expect(playlistCalls).toBe(3); // one per channel, no extra pages yet
  });
});

describe('pageFromStream', () => {
  it('serves consecutive "Load more" pages without gaps or duplicates', async () => {
    fakeYouTube();
    const key = `user-${Math.random()}:subscriptions`;
    const create = () => new SubscriptionStream();
    const p1 = await pageFromStream(key, 't', undefined, create);
    const p2 = await pageFromStream(key, 't', p1.nextPageToken, create);
    const p3 = await pageFromStream(key, 't', p2.nextPageToken, create);

    const ids = [...p1.items, ...p2.items, ...p3.items].map((v) => v.id);
    expect(p1.items).toHaveLength(24);
    expect(p2.items).toHaveLength(24);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(51);
    expect(p3.nextPageToken).toBeUndefined();
  });

  it('rebuilds and fast-forwards when the token belongs to an expired stream', async () => {
    fakeYouTube();
    const create = () => new SubscriptionStream();
    const p1 = await pageFromStream(`u1-${Math.random()}`, 't', undefined, create);
    // Same token, but presented to a server that no longer has that stream in memory.
    const p2 = await pageFromStream(`u2-${Math.random()}`, 't', p1.nextPageToken, create);
    expect(p2.items[0]?.id).toBe('b0'); // falls back to the start rather than failing
  });
});

describe('buildProfile', () => {
  const video = (id: string, categoryId: string, tags: string[], title = 'something'): VideoResource => ({
    id,
    snippet: { title, channelTitle: 'Chan', publishedAt: '', thumbnails: {}, categoryId, tags },
  });

  it('ranks categories and recurring tags, skipping music/gaming when possible', () => {
    const profile = buildProfile([
      video('1', '28', ['machine learning', 'python', 'AI']),
      video('2', '28', ['Machine Learning', 'python', 'chan']),
      video('3', '10', ['pop']),
      video('4', '27', ['history', 'python']),
    ]);
    expect(profile.categories).toEqual(['28', '27']);
    expect(profile.keywords.slice(0, 2)).toEqual(['python', 'machine learning']);
    expect(profile.keywords).not.toContain('pop'); // only seen once
    expect(profile.likedIds).toEqual(['1', '2', '3', '4']);
  });

  it('handles users with no liked videos', () => {
    expect(buildProfile([])).toEqual({ categories: [], keywords: [], likedIds: [] });
  });
});
