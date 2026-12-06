import { useEffect, useState } from 'react';
import { ApiError, api } from '../lib/api';
import type { TranscriptResponse } from '../types';

/** `strict` = exactly this language (an explicit pick); otherwise the server picks the best match. */
export function useTranscript(videoId: string | undefined, lang?: string, strict = false) {
  const [data, setData] = useState<TranscriptResponse | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(Boolean(videoId));

  useEffect(() => {
    if (!videoId) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setData(null);
    api
      .transcript(videoId, { lang, strict }, ctrl.signal)
      .then(setData)
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) setError(err instanceof ApiError ? err : new ApiError(0, 'error', String(err)));
      })
      .finally(() => !ctrl.signal.aborted && setLoading(false));
    return () => ctrl.abort();
  }, [videoId, lang, strict]);

  return { data, error, loading };
}
