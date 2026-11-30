import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { supabaseAdmin } from './supabase';
import { ApiError, fail } from './http';
import type { DbRsvpGuest } from '../types';

/** Same rule as staff passwords in routes/auth.ts. */
export const guestPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .regex(/[0-9]/, 'Password must include at least one number.');

// Avoid ambiguous characters (O/0, I/1) when the password is copied from an email.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_';

/** A strong one-time password that the guest is asked to replace on their RSVP page. */
export function temporaryPassword(length = 18): string {
  const bytes = randomBytes(length);
  let value = Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('');
  if (!/\d/.test(value)) value = `${value.slice(0, -1)}7`;
  return value;
}

export interface GuestCredentials {
  username: string;
  password: string;
}

/** supabase-js has no "get user by email" admin call, so page through the user list. */
async function findAuthUserByEmail(email: string) {
  const perPage = 200;
  for (let page = 1; page <= 25; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage });
    if (error) fail(error);
    const match = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (match) return match;
    if (data.users.length < perPage) return null;
  }
  return null;
}

/**
 * Make sure the guest has a Supabase Auth account and return a fresh temporary
 * password for the invitation email. Nothing is stored in plaintext: only the
 * linked Auth id and the `password_temporary` flag live in rsvp_guests.
 *
 * Returns null when the guest already replaced their temporary password — a
 * reminder or a fresh RSVP link must never reset a password the guest chose.
 */
export async function ensureGuestAccount(guest: DbRsvpGuest): Promise<GuestCredentials | null> {
  if (guest.auth_user_id && !guest.password_temporary) return null;

  // Never take over a staff login, even if the emails happen to match.
  const { data: staff, error: staffError } = await supabaseAdmin
    .from('users')
    .select('id')
    .eq('email', guest.email)
    .maybeSingle();
  if (staffError) fail(staffError);
  if (staff) {
    throw new ApiError(
      409,
      `${guest.email} already belongs to a staff account. Use a different email for this guest.`,
    );
  }

  const password = temporaryPassword();
  let authUserId = guest.auth_user_id;

  if (authUserId) {
    const { error } = await supabaseAdmin.auth.admin.updateUserById(authUserId, { password });
    if (error) fail(error);
  } else {
    const existing = await findAuthUserByEmail(guest.email);
    if (existing) {
      // Reuse an Auth account only when it is not already linked to another guest.
      const { data: otherGuest, error: otherError } = await supabaseAdmin
        .from('rsvp_guests')
        .select('id')
        .eq('auth_user_id', existing.id)
        .maybeSingle();
      if (otherError) fail(otherError);
      if (otherGuest) {
        throw new ApiError(409, 'This email is already linked to another guest account.');
      }
      authUserId = existing.id;
      const { error } = await supabaseAdmin.auth.admin.updateUserById(authUserId, { password });
      if (error) fail(error);
    } else {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email: guest.email,
        password,
        email_confirm: true,
        user_metadata: { name: guest.name, role: 'guest', guest_id: guest.id },
      });
      if (error) {
        if (error.code === 'email_exists' || error.code === 'user_already_exists') {
          throw new ApiError(409, `${guest.email} already has an account. Ask them to reset their password.`);
        }
        fail(error);
      }
      authUserId = data.user?.id ?? null;
    }
  }

  if (!authUserId) throw new ApiError(502, 'Supabase Auth did not return an account id.');

  const { error: linkError } = await supabaseAdmin
    .from('rsvp_guests')
    .update({
      auth_user_id: authUserId,
      password_temporary: true,
      credentials_sent_at: new Date().toISOString(),
    })
    .eq('id', guest.id);
  if (linkError) fail(linkError);

  return { username: guest.email, password };
}
