import { Router } from 'express';
import { config } from '../config.js';
import { buildAuthUrl, createState, exchangeCode, hasYouTubeScope, revokeToken } from '../lib/googleOAuth.js';
import { HttpError } from '../lib/httpError.js';
import { clearSession, consumeStateCookie, readSession, writeSession, writeStateCookie } from '../lib/session.js';

export const authRouter = Router();

/** Current user (never exposes tokens). */
authRouter.get('/me', (req, res) => {
  const session = readSession(req);
  res.json({
    oauthEnabled: config.google.enabled,
    user: session?.user ?? null,
    youtubeAccess: session ? hasYouTubeScope(session) : null,
  });
});

/** Step 1 — redirect to Google's consent screen. */
authRouter.get('/google', (_req, res) => {
  if (!config.google.enabled) {
    throw new HttpError(503, 'Google sign-in is not configured on this server (set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).', 'oauth_disabled');
  }
  const state = createState();
  writeStateCookie(res, state);
  res.redirect(buildAuthUrl(state));
});

/** Step 2 — Google redirects back here with ?code&state. */
authRouter.get('/callback', async (req, res) => {
  const { code, state, error } = req.query as Record<string, string | undefined>;
  const expected = consumeStateCookie(req, res);
  const fail = (reason: string) => res.redirect(`${config.clientUrl}/?auth_error=${encodeURIComponent(reason)}`);

  if (error) return fail(error);
  if (!code || !state || !expected || state !== expected) return fail('invalid_state');

  try {
    const session = await exchangeCode(code);
    writeSession(res, session);
    res.redirect(`${config.clientUrl}/`);
  } catch (err) {
    console.error('[oauth] callback failed:', (err as Error).message);
    fail('token_exchange_failed');
  }
});

authRouter.post('/logout', async (req, res) => {
  const session = readSession(req);
  clearSession(res);
  if (session) await revokeToken(session.refreshToken ?? session.accessToken);
  res.json({ ok: true });
});
