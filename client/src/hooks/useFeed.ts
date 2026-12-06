import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../lib/api';
import type { FeedKind, VideoSummary } from '../types';

interface FeedState {
  items: VideoSummary[];
  loading: boolean;
  loadingMore: boolean;
  error: ApiError | null;
  /** A failed "Load more" — the already-loaded items stay visible. */
  loadMoreError: ApiError | null;
  hasMore: boolean;
  loadMore: () => void;
  reload: () => void;
}

export function useFeed(kind: FeedKind, enabled: boolean): FeedState {
  const [items, setItems] = useState<VideoSummary[]>([]);
  const [nextToken, setNextToken] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<ApiError | null>(null);
  const [nonce, setNonce] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    setLoadMoreError(null);
    setItems([]);
    setNextToken(undefined);
    api
      .feed(kind, undefined, ctrl.signal)
      .then((page) => {
        setItems(page.items);
        setNextToken(page.nextPageToken);
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setError(err instanceof ApiError ? err : new ApiError(0, 'error', String(err)));
      })
      .finally(() => !ctrl.signal.aborted && setLoading(false));
    return () => ctrl.abort();
  }, [kind, enabled, nonce]);

  const loadMore = useCallback(() => {
    if (!nextToken || loadingMore) return;
    setLoadingMore(true);
    setLoadMoreError(null);
    api
      .feed(kind, nextToken)
      .then((page) => {
        setItems((prev) => {
          const seen = new Set(prev.map((v) => v.id));
          return [...prev, ...page.items.filter((v) => !seen.has(v.id))];
        });
        setNextToken(page.nextPageToken);
      })
      .catch((err: unknown) => setLoadMoreError(err instanceof ApiError ? err : new ApiError(0, 'error', String(err))))
      .finally(() => setLoadingMore(false));
  }, [kind, nextToken, loadingMore]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  return { items, loading, loadingMore, error, loadMoreError, hasMore: Boolean(nextToken), loadMore, reload };
}
