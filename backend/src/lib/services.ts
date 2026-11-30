import nodemailer from 'nodemailer';
import { env } from '../env';
import { supabaseAdmin } from './supabase';
import { ApiError, fail } from './http';
import { renderInvitationEmail, type InvitationEmailData } from './invitationEmail';
import type { DbEvent, DbUser, OutboxKind } from '../types';

/* ------------------------------------------------------------------ activity */

export async function logActivity(actorId: string | null, type: string, message: string) {
  const { error } = await supabaseAdmin.from('activities').insert({ actor_id: actorId, type, message });
  if (error) console.warn('[activity]', error.message); // never fail the request for an audit line
}

/* -------------------------------------------------------------- notifications */

export async function notify(
  userId: string,
  type: string,
  title: string,
  message: string,
  link?: string,
) {
  const { error } = await supabaseAdmin
    .from('notifications')
    .insert({ user_id: userId, type, title, message, link: link ?? null });
  if (error) console.warn('[notify]', error.message);
}

/** Guests don't have staff accounts — their notifications point at rsvp_guests. */
export async function notifyGuest(
  guestId: string,
  type: string,
  title: string,
  message: string,
  link?: string,
) {
  const { error } = await supabaseAdmin
    .from('notifications')
    .insert({ guest_id: guestId, type, title, message, link: link ?? null });
  if (error) console.warn('[notifyGuest]', error.message);
}

/* --------------------------------------------------------------------- email */

export const renderTemplate = (template: string, vars: Record<string, string>) =>
  template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => vars[key] ?? '');

function gmailCredentials() {
  if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) {
    throw new ApiError(503, 'Gmail SMTP is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD in backend/.env.');
  }
  const password = env.GMAIL_APP_PASSWORD.replace(/\s/g, '');
  if (password.length !== 16) {
    throw new ApiError(503, 'GMAIL_APP_PASSWORD must be the 16-character Google App Password. Spaces are allowed.');
  }
  return { user: env.GMAIL_USER, password };
}

export function assertEmailDeliveryConfigured() {
  gmailCredentials();
}

interface MailInput {
  kind: OutboxKind;
  to: string;
  toName: string;
  guestId?: string | null;
  eventId?: string | null;
  registrationId?: string | null;
  vars?: Record<string, string>;
  subject?: string;
  body?: string;
  link?: string;
  invitation?: InvitationEmailData;
  /** Credentials are added to the delivered text only — never stored in the outbox. */
  credentials?: { username: string; password: string };
}

/** Send the email through Gmail SMTP, then store its content in the outbox. */
export async function queueMail(input: MailInput) {
  const { user, password } = gmailCredentials();
  let subject = input.subject;
  let body = input.body;

  if (!subject || !body) {
    const { data: template } = await supabaseAdmin
      .from('message_templates')
      .select('subject, body')
      .eq('kind', input.kind)
      .maybeSingle();

    subject ??= renderTemplate(template?.subject ?? input.kind, input.vars ?? {});
    body ??= renderTemplate(template?.body ?? '', input.vars ?? {});
  }
  const invitationEmail = input.invitation
    ? renderInvitationEmail({
        ...input.invitation,
        messageBody: body ?? '',
        credentials: input.credentials,
      })
    : null;
  const deliveredBody = input.credentials
    ? `${body}\n\nYour Eventopia account\nUsername: ${input.credentials.username}\nTemporary password: ${input.credentials.password}\nOpen your RSVP link to replace this temporary password.\n`
    : body;

  try {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      auth: {
        user,
        pass: password,
      },
    });
    await transporter.sendMail({
      from: `Eventopia <${user}>`,
      to: input.to,
      subject,
      text: deliveredBody,
      ...(invitationEmail ? { html: invitationEmail.html, attachments: invitationEmail.attachments } : {}),
    });
  } catch (error) {
    throw new ApiError(502, `Gmail SMTP failed: ${error instanceof Error ? error.message : 'network error'}`);
  }

  const { data, error } = await supabaseAdmin
    .from('outbox_messages')
    .insert({
      kind: input.kind,
      to_email: input.to,
      to_name: input.toName,
      guest_id: input.guestId ?? null,
      event_id: input.eventId ?? null,
      registration_id: input.registrationId ?? null,
      subject,
      body,
      link: input.link ?? null,
    })
    .select()
    .single();

  if (error) fail(error);
  return data;
}

/* ------------------------------------------------------------------ capacity */

export async function activeCount(eventId: string): Promise<number> {
  const { count, error } = await supabaseAdmin
    .from('registrations')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', eventId)
    .in('status', ['pending', 'approved']);

  if (error) fail(error);
  return count ?? 0;
}

/* ---------------------------------------------------------- invitation expiry */

export function invitationExpiry(
  event: Pick<DbEvent, 'date' | 'start_time' | 'invite_expiry_hours'>,
  issuedAt = new Date(),
): string {
  const doors = new Date(`${event.date}T${event.start_time}`).getTime();
  const wanted = issuedAt.getTime() + (event.invite_expiry_hours || 168) * 3_600_000;
  let cap = doors - 24 * 3_600_000;
  if (cap <= issuedAt.getTime()) cap = doors;
  return new Date(Math.max(issuedAt.getTime(), Math.min(wanted, cap))).toISOString();
}

/* -------------------------------------------------------------------- access */

/** Load an event and require the caller to be its organizer (or an admin). */
export async function eventForStaff(eventId: string, user: DbUser): Promise<DbEvent> {
  const { data, error } = await supabaseAdmin.from('events').select('*').eq('id', eventId).maybeSingle();
  if (error) fail(error);
  if (!data) throw new ApiError(404, 'Event not found.');
  if (user.role !== 'admin' && data.organizer_id !== user.id) {
    throw new ApiError(403, 'This event belongs to another organizer.');
  }
  return data as DbEvent;
}

export function isConfirmed(r: { status: string; rsvp: string | null }) {
  return r.status === 'approved' && (r.rsvp === null || r.rsvp === 'accepted');
}
