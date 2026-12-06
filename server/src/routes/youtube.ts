import { Router } from 'express';
import { z } from 'zod';
import { ForYouStream } from '../lib/feeds/forYou.js';
import { pageFromStream } from '../lib/feeds/pager.js';
import { SubscriptionStream } from '../lib/feeds/subscriptions.js';
import { HttpError } from '../lib/httpError.js';
import { getLiked, getTrending, type FeedPage } from '../lib/youtubeApi.js';
import { requireAuth } from '../middleware/requireAuth.js';

export const youtubeRouter = Router();

const FeedQuery = z.object({ pageToken: z.string().max(400).optional() });

type FeedLoader = (args: { userId: string; token: string; pageToken?: string }) => Promise<FeedPage>;

const feeds: Record<string, FeedLoader> = {
  foryou: ({ userId, token, pageToken }) => pageFromStream(`${userId}:foryou`, token, pageToken, () => new ForYouStream()),
  subscriptions: ({ userId, token, pageToken }) =>
    pageFromStream(`${userId}:subscriptions`, token, pageToken, () => new SubscriptionStream()),
  liked: ({ token, pageToken }) => getLiked(token, pageToken),
  trending: ({ token, pageToken }) => getTrending(token, pageToken),
};

youtubeRouter.get('/feed/:kind', requireAuth, async (req, res) => {
  const loader = feeds[req.params.kind as string];
  if (!loader) throw new HttpError(404, `Unknown feed "${String(req.params.kind)}"`, 'unknown_feed');
  const { pageToken } = FeedQuery.parse(req.query);
  const session = req.session!;
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(await loader({ userId: session.user.id, token: session.accessToken, pageToken }));
});
