import type { Request, Response } from 'express';
import type { Session } from '@supabase/supabase-js';
import { env } from '../env';

const ACCESS_COOKIE = 'eventopia_access_token';
const REFRESH_COOKIE = 'eventopia_refresh_token';
const secure = process.env.NODE_ENV === 'production' || env.APP_URL.startsWith('https://');
// Deployed frontends and APIs may use different sites; production cookies need SameSite=None.
const cookieOptions = { httpOnly: true, secure, sameSite: secure ? 'none' as const : 'lax' as const, path: '/api' };

export function readAuthCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;

  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export const readAccessCookie = (req: Request) => readAuthCookie(req, ACCESS_COOKIE);
export const readRefreshCookie = (req: Request) => readAuthCookie(req, REFRESH_COOKIE);

export function setAuthCookies(res: Response, session: Session) {
  res.cookie(ACCESS_COOKIE, session.access_token, {
    ...cookieOptions,
    maxAge: session.expires_in * 1000,
  });
  res.cookie(REFRESH_COOKIE, session.refresh_token, {
    ...cookieOptions,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, cookieOptions);
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
}
