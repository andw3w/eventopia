import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, ApiError, ok, parse, fail } from '../lib/http';
import { clearAuthCookies, readRefreshCookie, setAuthCookies } from '../lib/authCookies';
import { createSupabaseAuthClient, supabaseAdmin } from '../lib/supabase';
import { env } from '../env';
import { authenticate } from '../middleware/auth';
import type { DbUser } from '../types';

export const authRouter = Router();

const emailSchema = z.string().trim().email().transform((email) => email.toLowerCase());
const passwordSchema = z.string().min(8).regex(/[0-9]/, 'Password must include at least one number.');
const profileColumns = 'id,auth_user_id,name,email,role,department,job_title,interests,student_id,phone,bio,avatar,status,admin_level,review,suspended_reason,joined_at,last_active_at';

const credentialSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

const signupSchema = z.object({
  name: z.string().trim().min(3).max(120),
  email: emailSchema,
  company: z.string().trim().min(2).max(160),
  job_title: z.string().trim().max(120).optional(),
  password: passwordSchema,
});

const resetRequestSchema = z.object({ email: emailSchema });
const resetCompleteSchema = z.object({
  access_token: z.string().min(1).optional(),
  token_hash: z.string().min(1).optional(),
  password: passwordSchema,
}).refine((value) => !!value.access_token || !!value.token_hash, 'A recovery token is required.');

const passwordChangeSchema = z.object({
  current_password: z.string().min(1),
  new_password: passwordSchema,
});

function signupFailure(error: { status?: number; code?: string | null }): ApiError {
  const code = error.code ?? 'unknown';
  if (code === 'weak_password') {
    return new ApiError(400, 'Choose a password with at least 8 characters and one number.');
  }
  if (error.status === 429) {
    return new ApiError(429, 'Supabase Auth is temporarily limiting account creation. Wait a while and try again.');
  }
  if (code === 'email_exists' || code === 'user_already_exists') {
    return new ApiError(409, 'This email already has a Supabase Auth account. Sign in or reset its password.');
  }
  if (error.status === 403) {
    return new ApiError(403, 'Supabase rejected account creation. Check the backend service-role key and Supabase project URL.');
  }
  const status = error.status && error.status >= 400 && error.status < 500 ? error.status : 502;
  return new ApiError(status, `Supabase Auth could not create the account${code === 'unknown' ? '' : ` (${code})`}. Check the Auth settings and try again.`);
}

async function deleteIncompleteAuthUser(authUserId: string) {
  const { error } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
  if (error) console.error('[Eventopia] Could not clean up an incomplete signup:', error.code);
}

async function loadProfile(authUserId: string): Promise<DbUser | null> {
  const { data, error } = await supabaseAdmin
    .from('users')
    .select(profileColumns)
    .eq('auth_user_id', authUserId)
    .maybeSingle();
  if (error) fail(error, 500);
  return (data as DbUser | null) ?? null;
}

authRouter.post('/login', asyncHandler(async (req, res) => {
  clearAuthCookies(res);
  const { email, password } = parse(credentialSchema, req.body);
  const { data, error } = await createSupabaseAuthClient().auth.signInWithPassword({ email, password });
  if (error?.code === 'email_not_confirmed' || error?.message === 'Email not confirmed') {
    throw new ApiError(403, 'Please confirm your email using the link sent by Supabase before signing in.');
  }
  if (error || !data.session || !data.user) throw new ApiError(401, 'Email or password is incorrect.');

  const profile = await loadProfile(data.user.id);
  if (!profile) throw new ApiError(403, 'No Eventopia profile is linked to this account.');
  if (profile.role === 'participant') throw new ApiError(403, 'A staff account is required to sign in.');
  if (profile.status === 'suspended') throw new ApiError(403, 'This account is suspended.');

  setAuthCookies(res, data.session);
  ok(res, { user: profile });
}));

authRouter.post('/register', asyncHandler(async (req, res) => {
  const input = parse(signupSchema, req.body);
  const { data: existing, error: existingError } = await supabaseAdmin
    .from('users')
    .select('id')
    .eq('email', input.email)
    .maybeSingle();
  if (existingError) fail(existingError, 500);
  if (existing) throw new ApiError(409, 'An account with this email already exists.');

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { name: input.name },
  });
  if (error) {
    console.error('[Eventopia] Supabase Auth rejected organizer signup:', { status: error.status, code: error.code });
    throw signupFailure(error);
  }
  if (!data.user) throw new ApiError(502, 'Supabase Auth did not return the created account.');

  const client = createSupabaseAuthClient();
  const { data: sessionData, error: sessionError } = await client.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });
  if (sessionError || !sessionData.session || !sessionData.user) {
    await deleteIncompleteAuthUser(data.user.id);
    throw new ApiError(502, 'The account was created, but sign-in could not be started. Please try again.');
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('users')
    .insert({
      auth_user_id: data.user.id,
      name: input.name,
      email: input.email,
      role: 'organizer',
      department: input.company,
      job_title: input.job_title || null,
      status: 'active',
      review: 'approved',
    })
    .select(profileColumns)
    .single();

  if (profileError) {
    const { error: signOutError } = await client.auth.signOut({ scope: 'global' });
    if (signOutError) console.error('[Eventopia] Could not end an incomplete signup session:', signOutError.code);
    await deleteIncompleteAuthUser(data.user.id);
    fail(profileError, 500);
  }

  setAuthCookies(res, sessionData.session);
  ok(res, { user: profile as DbUser }, 201);
}));

authRouter.post('/logout', asyncHandler(async (req, res) => {
  const refreshToken = readRefreshCookie(req);
  let signOutError: Error | null = null;
  if (refreshToken) {
    const client = createSupabaseAuthClient();
    const { error } = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (!error) {
      const { error: revokeError } = await client.auth.signOut({ scope: 'global' });
      if (revokeError) signOutError = revokeError;
    }
  }
  clearAuthCookies(res);
  if (signOutError) throw new ApiError(502, 'Could not end the Supabase session.');
  ok(res, { signed_out: true });
}));

authRouter.post('/password-reset', asyncHandler(async (req, res) => {
  const { email } = parse(resetRequestSchema, req.body);
  const { error } = await createSupabaseAuthClient().auth.resetPasswordForEmail(email, {
    redirectTo: `${env.APP_URL.replace(/\/$/, '')}/forgot-password`,
  });
  if (error) throw new ApiError(502, 'Could not send the reset email. Check Supabase Auth email settings.');
  ok(res, { sent: true });
}));

authRouter.post('/password-reset/complete', asyncHandler(async (req, res) => {
  const input = parse(resetCompleteSchema, req.body);
  const client = createSupabaseAuthClient();
  const verified = input.access_token
    ? await supabaseAdmin.auth.getUser(input.access_token).then(({ data, error }) => ({ data: { user: data.user }, error }))
    : await client.auth.verifyOtp({ token_hash: input.token_hash!, type: 'recovery' });
  if (verified.error || !verified.data.user) throw new ApiError(401, 'This password reset link is invalid or has expired.');

  const profile = await loadProfile(verified.data.user.id);
  if (!profile) throw new ApiError(403, 'No Eventopia profile is linked to this account.');
  const { error } = await supabaseAdmin.auth.admin.updateUserById(verified.data.user.id, { password: input.password });
  if (error) throw new ApiError(400, 'Could not update the password. Try requesting a new reset email.');

  clearAuthCookies(res);
  ok(res, { updated: true });
}));

authRouter.post('/password/change', authenticate, asyncHandler(async (req, res) => {
  const input = parse(passwordChangeSchema, req.body);
  const profile = req.user!;
  if (!profile.auth_user_id) throw new ApiError(403, 'This account is not managed by Supabase Auth.');

  const { error: verifyError } = await createSupabaseAuthClient().auth.signInWithPassword({
    email: profile.email,
    password: input.current_password,
  });
  if (verifyError) throw new ApiError(400, 'Current password is incorrect.');

  const { error } = await supabaseAdmin.auth.admin.updateUserById(profile.auth_user_id, { password: input.new_password });
  if (error) throw new ApiError(400, 'Could not update the password.');
  ok(res, { updated: true });
}));
