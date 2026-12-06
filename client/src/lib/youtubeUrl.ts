const ID = /^[A-Za-z0-9_-]{11}$/;

/** A bare 11-character YouTube video id. */
export function isVideoId(v: unknown): v is string {
  return typeof v === 'string' && ID.test(v);
}

/** Extract an 11-char video id from any common YouTube URL shape (or a bare id). */
export function parseVideoId(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (ID.test(raw)) return raw;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, '');

  if (host === 'youtu.be') {
    const id = url.pathname.split('/')[1] ?? '';
    return ID.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && ID.test(v)) return v;
    const match = /^\/(?:embed|shorts|live|v|e)\/([A-Za-z0-9_-]{11})/.exec(url.pathname);
    if (match?.[1]) return match[1];
  }
  return null;
}

/** Optional ?t= / &t= start offset in seconds (supports 90, 90s, 1m30s, 1h2m3s). */
export function parseStartTime(input: string): number {
  try {
    const url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
    const t = url.searchParams.get('t') ?? url.searchParams.get('start');
    if (!t) return 0;
    if (/^\d+$/.test(t)) return Number(t);
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
    return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
  } catch {
    return 0;
  }
}
