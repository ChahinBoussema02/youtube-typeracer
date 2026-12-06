import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { config } from '../config.js';

/**
 * Stateless, encrypted session stored in an httpOnly cookie (AES-256-GCM).
 * Tokens never reach client-side JavaScript and the server needs no session store,
 * so it scales horizontally without sticky sessions.
 */

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  picture: string;
}

export interface SessionData {
  user: SessionUser;
  accessToken: string;
  refreshToken?: string;
  /** epoch ms */
  expiresAt: number;
  /** Scopes the user actually granted (Google's consent screen lets users untick individual ones). */
  scopes?: string[];
}

export const SESSION_COOKIE = 'ytr_session';
export const STATE_COOKIE = 'ytr_oauth_state';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const key = crypto.createHash('sha256').update(config.sessionSecret).digest();

export function encrypt(payload: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, body]).toString('base64url');
}

export function decrypt<T>(token: string): T | null {
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const body = raw.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const json = Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

const cookieBase = {
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: config.isProd,
  path: '/',
};

export function readSession(req: Request): SessionData | null {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  return token ? decrypt<SessionData>(token) : null;
}

export function writeSession(res: Response, data: SessionData): void {
  res.cookie(SESSION_COOKIE, encrypt(data), { ...cookieBase, maxAge: SESSION_MAX_AGE_MS });
}

export function clearSession(res: Response): void {
  res.clearCookie(SESSION_COOKIE, cookieBase);
}

export function writeStateCookie(res: Response, state: string): void {
  res.cookie(STATE_COOKIE, state, { ...cookieBase, maxAge: 10 * 60 * 1000 });
}

export function consumeStateCookie(req: Request, res: Response): string | undefined {
  const state = req.cookies?.[STATE_COOKIE] as string | undefined;
  res.clearCookie(STATE_COOKIE, cookieBase);
  return state;
}
