import type { FeedKind, FeedPage, TranscriptResponse, User } from '../types';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: 'include', ...init, headers: { Accept: 'application/json', ...init.headers } });
  } catch {
    throw new ApiError(0, 'network', 'Cannot reach the server. Is the backend running?');
  }
  if (!res.ok) {
    let code = 'error';
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      /* non-JSON body */
    }
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

export const api = {
  me: () => request<{ oauthEnabled: boolean; user: User | null; youtubeAccess: boolean | null }>('/api/auth/me'),
  logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST' }),
  loginUrl: '/api/auth/google',
  feed: (kind: FeedKind, pageToken?: string, signal?: AbortSignal) =>
    request<FeedPage>(`/api/youtube/feed/${kind}${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ''}`, { signal }),
  transcript: (videoId: string, opts: { lang?: string; strict?: boolean } = {}, signal?: AbortSignal) => {
    const qs = new URLSearchParams();
    if (opts.lang) qs.set('lang', opts.lang);
    if (opts.strict) qs.set('strict', '1');
    const q = qs.toString();
    return request<TranscriptResponse>(`/api/transcript/${encodeURIComponent(videoId)}${q ? `?${q}` : ''}`, { signal });
  },
  /** Segment captions the user pasted or uploaded (.srt / .vtt / plain text). */
  customTranscript: (videoId: string, body: { content: string; duration?: number }) =>
    request<TranscriptResponse>(`/api/transcript/${encodeURIComponent(videoId)}/custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
};
