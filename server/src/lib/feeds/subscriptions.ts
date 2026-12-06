import { mapLimit, ytGet } from '../youtubeApi.js';
import type { IdStream } from './pager.js';

interface Upload {
  videoId: string;
  publishedAt: string;
}

interface ChannelCursor {
  playlistId: string;
  buffer: Upload[];
  pageToken?: string;
  exhausted: boolean;
}

const UPLOADS_PAGE = 10;

/**
 * Newest-first timeline across every subscribed channel.
 *
 * A k-way merge over each channel's uploads playlist: every channel keeps a small buffer,
 * the newest head wins, and a channel is only re-fetched when its buffer runs dry. That keeps
 * the order correct all the way back while costing 1 quota unit per refill
 * (vs 100 for search.list).
 */
export class SubscriptionStream implements IdStream {
  private channels: ChannelCursor[] | null = null;
  private finished = false;

  constructor(private readonly maxChannels = 150) {}

  get done(): boolean {
    return this.finished;
  }

  private async init(token: string): Promise<ChannelCursor[]> {
    const channelIds: string[] = [];
    let pageToken: string | undefined;
    do {
      const page = await ytGet<{ items: { snippet: { resourceId: { channelId: string } } }[]; nextPageToken?: string }>(
        'subscriptions',
        { part: 'snippet', mine: 'true', maxResults: 50, order: 'relevance', pageToken },
        token,
      );
      channelIds.push(...page.items.map((i) => i.snippet.resourceId.channelId));
      pageToken = page.nextPageToken;
    } while (pageToken && channelIds.length < this.maxChannels);

    const ids = channelIds.slice(0, this.maxChannels);
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
    const results = await Promise.all(
      batches.map((batch) =>
        ytGet<{ items: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(
          'channels',
          { part: 'contentDetails', id: batch.join(','), maxResults: 50 },
          token,
        ),
      ),
    );
    return results
      .flatMap((r) => r.items)
      .map((c) => ({ playlistId: c.contentDetails.relatedPlaylists.uploads, buffer: [], exhausted: false }));
  }

  private async refill(token: string, ch: ChannelCursor): Promise<void> {
    try {
      const page = await ytGet<{ items: { contentDetails: { videoId: string; videoPublishedAt?: string } }[]; nextPageToken?: string }>(
        'playlistItems',
        { part: 'contentDetails', playlistId: ch.playlistId, maxResults: UPLOADS_PAGE, pageToken: ch.pageToken },
        token,
      );
      ch.buffer.push(
        ...page.items
          .filter((i) => i.contentDetails.videoPublishedAt) // unpublished / private entries have no date
          .map((i) => ({ videoId: i.contentDetails.videoId, publishedAt: i.contentDetails.videoPublishedAt! })),
      );
      ch.pageToken = page.nextPageToken;
      if (!page.nextPageToken) ch.exhausted = true;
    } catch (err) {
      // A channel with no uploads playlist (or a transient failure) shouldn't sink the whole feed —
      // unless it is an auth/quota problem the user must see.
      const status = (err as { status?: number }).status;
      if (status === 401 || status === 403 || status === 429) throw err;
      ch.exhausted = true;
    }
  }

  async next(token: string, count: number): Promise<string[]> {
    this.channels ??= await this.init(token);
    const out: string[] = [];
    while (out.length < count) {
      const dry = this.channels.filter((c) => c.buffer.length === 0 && !c.exhausted);
      if (dry.length) {
        const settled = await mapLimit(dry, 10, (c) => this.refill(token, c));
        const fatal = settled.find((r) => r.status === 'rejected');
        if (fatal && fatal.status === 'rejected') throw fatal.reason;
      }
      let best: ChannelCursor | null = null;
      for (const c of this.channels) {
        const head = c.buffer[0];
        if (head && (!best || head.publishedAt > best.buffer[0]!.publishedAt)) best = c;
      }
      if (!best) {
        this.finished = true;
        break;
      }
      out.push(best.buffer.shift()!.videoId);
    }
    return out;
  }
}
