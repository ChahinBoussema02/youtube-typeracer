import type { NextFunction, Request, Response } from 'express';
import { refreshSession } from '../lib/googleOAuth.js';
import { HttpError } from '../lib/httpError.js';
import { clearSession, readSession, writeSession, type SessionData } from '../lib/session.js';

declare module 'express-serve-static-core' {
  interface Request {
    session?: SessionData;
  }
}

const REFRESH_SKEW_MS = 60_000;

/** Ensures a valid Google session, transparently refreshing the access token when it is about to expire. */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    let session = readSession(req);
    if (!session) throw new HttpError(401, 'Sign in with Google to see your YouTube feeds', 'unauthenticated');
    if (session.expiresAt - REFRESH_SKEW_MS < Date.now()) {
      try {
        session = await refreshSession(session);
        writeSession(res, session);
      } catch (err) {
        clearSession(res);
        throw err;
      }
    }
    req.session = session;
    next();
  } catch (err) {
    next(err);
  }
}
