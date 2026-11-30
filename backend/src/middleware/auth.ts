import type { RequestHandler } from 'express';
import { createSupabaseAuthClient, supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler } from '../lib/http';
import { clearAuthCookies, readAccessCookie, readRefreshCookie, setAuthCookies } from '../lib/authCookies';
import type { DbUser } from '../types';

async function resolveUser(req: Parameters<RequestHandler>[0], res: Parameters<RequestHandler>[1], required: boolean): Promise<DbUser | null> {
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice('Bearer '.length).trim()
    : undefined;
  const refreshToken = readRefreshCookie(req);
  let token = bearer || readAccessCookie(req);
  let authUser = token ? await supabaseAdmin.auth.getUser(token) : null;

  if ((!authUser || authUser.error || !authUser.data.user) && refreshToken) {
    const { data, error } = await createSupabaseAuthClient().auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) {
      clearAuthCookies(res);
      if (required) throw new ApiError(401, 'Your sign-in session has expired. Please sign in again.');
      return null;
    }
    setAuthCookies(res, data.session);
    token = data.session.access_token;
    authUser = { data: { user: data.user }, error: null };
  }

  if (!token) return null;
  if (!authUser || authUser.error || !authUser.data.user) {
    clearAuthCookies(res);
    if (required) throw new ApiError(401, 'Invalid or expired session.');
    return null;
  }

  const { data: profile, error } = await supabaseAdmin
    .from('users')
    .select('*')
    .eq('auth_user_id', authUser.data.user.id)
    .maybeSingle();

  if (error) throw new ApiError(500, error.message);
  if (!profile) throw new ApiError(403, 'No Eventopia profile is linked to this account.');
  if (profile.status === 'suspended') throw new ApiError(403, 'This account is suspended.');

  return profile as DbUser;
}

/** Requires a valid Supabase session cookie or legacy Bearer token + linked profile. */
export const authenticate = asyncHandler(async (req, res, next) => {
  req.user = (await resolveUser(req, res, true)) ?? undefined;
  if (!req.user) throw new ApiError(401, 'Sign in required.');
  next();
});

/** Attaches the user when a session cookie or token is present; anonymous requests continue. */
export const optionalAuth = asyncHandler(async (req, res, next) => {
  req.user = (await resolveUser(req, res, false)) ?? undefined;
  next();
});

/** Role gate. Use after `authenticate`. */
export const requireRole =
  (...roles: DbUser['role'][]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(new ApiError(401, 'Sign in required.'));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, 'You do not have permission to do that.'));
    }
    next();
  };
