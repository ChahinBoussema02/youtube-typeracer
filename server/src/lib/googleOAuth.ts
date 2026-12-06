import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from './httpError.js';
import type { SessionData, SessionUser } from './session.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const SCOPES = ['openid', 'email', 'profile', YOUTUBE_SCOPE];

const parseScopes = (scope?: string) => (scope ? scope.split(' ').filter(Boolean) : undefined);

/** true / false when known, null for sessions created before scopes were tracked. */
export function hasYouTubeScope(session: SessionData): boolean | null {
  return session.scopes ? session.scopes.includes(YOUTUBE_SCOPE) : null;
}

interface TokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
  token_type: string;
  id_token?: string;
}

export function createState(): string {
  return crypto.randomBytes(24).toString('base64url');
}

export function buildAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: config.google.clientId,
    redirect_uri: config.google.redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'consent',
    state,
  });
  return `${AUTH_URL}?${params.toString()}`;
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      ...body,
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new HttpError(401, `Google token request failed: ${text}`, 'oauth_token_failed');
  }
  return (await res.json()) as TokenResponse;
}

export async function exchangeCode(code: string): Promise<SessionData> {
  const tokens = await tokenRequest({
    code,
    grant_type: 'authorization_code',
    redirect_uri: config.google.redirectUri,
  });
  const user = await fetchUser(tokens.access_token);
  return {
    user,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresAt: Date.now() + tokens.expires_in * 1000,
    scopes: parseScopes(tokens.scope),
  };
}

export async function refreshSession(session: SessionData): Promise<SessionData> {
  if (!session.refreshToken) throw new HttpError(401, 'Session expired, please sign in again', 'session_expired');
  const tokens = await tokenRequest({ refresh_token: session.refreshToken, grant_type: 'refresh_token' });
  return {
    ...session,
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + tokens.expires_in * 1000,
    scopes: parseScopes(tokens.scope) ?? session.scopes,
  };
}

export async function revokeToken(token: string): Promise<void> {
  await fetch(REVOKE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
  }).catch(() => undefined);
}

async function fetchUser(accessToken: string): Promise<SessionUser> {
  const res = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new HttpError(401, 'Failed to load Google profile', 'oauth_profile_failed');
  const data = (await res.json()) as { sub: string; name?: string; email?: string; picture?: string };
  return { id: data.sub, name: data.name ?? 'YouTube user', email: data.email ?? '', picture: data.picture ?? '' };
}
