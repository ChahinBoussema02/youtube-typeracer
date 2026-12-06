import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLiked, parseIsoDuration } from './youtubeApi.js';

function mockGoogleError(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

afterEach(() => vi.unstubAllGlobals());

describe('YouTube API error mapping', () => {
  it('flags a token without the YouTube scope', async () => {
    mockGoogleError(403, {
      error: {
        code: 403,
        message: 'Request had insufficient authentication scopes.',
        errors: [{ reason: 'insufficientPermissions' }],
        details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }],
      },
    });
    await expect(getLiked('token')).rejects.toMatchObject({ status: 403, code: 'insufficient_scope' });
  });

  it('flags a disabled YouTube Data API', async () => {
    mockGoogleError(403, {
      error: { message: 'YouTube Data API v3 has not been used in project 123 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }] },
    });
    await expect(getLiked('token')).rejects.toMatchObject({ code: 'youtube_api_disabled' });
  });

  it('flags quota exhaustion and expired tokens', async () => {
    mockGoogleError(403, { error: { message: 'quota', errors: [{ reason: 'quotaExceeded' }] } });
    await expect(getLiked('token')).rejects.toMatchObject({ status: 429, code: 'quota_exceeded' });
    mockGoogleError(401, { error: { message: 'Invalid Credentials' } });
    await expect(getLiked('token')).rejects.toMatchObject({ status: 401, code: 'unauthenticated' });
  });
});

describe('parseIsoDuration', () => {
  it('converts ISO-8601 durations', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723);
    expect(parseIsoDuration('PT45S')).toBe(45);
    expect(parseIsoDuration(undefined)).toBe(0);
  });
});
