import { Router } from 'express';
import { z } from 'zod';
import { env } from '../env';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { invitationToken, referenceCode, sha256, ticketCode } from '../lib/ids';
import {
  activeCount,
  assertEmailDeliveryConfigured,
  eventForStaff,
  invitationExpiry,
  logActivity,
  notify,
  queueMail,
} from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';
import { ensureGuestAccount, guestPasswordSchema } from '../lib/guestAccounts';
import type { DbEvent, DbInvitation, DbRegistration, DbRsvpGuest, DbUser } from '../types';

export const invitationsRouter = Router();
const staffOnly = [authenticate, requireRole('admin', 'organizer')];

const TOKEN_RE = /^[A-Za-z0-9_-]{20,}$/;

async function loadInvitation(token: string) {
  if (!TOKEN_RE.test(token)) throw new ApiError(400, 'Invalid invitation link.');

  const { data, error } = await supabaseAdmin
    .from('invitations')
    .select('*, event:events(*, venue:venues(id,name,building,location)), guest:rsvp_guests(*), registration:registrations(*, table:seat_tables(id,name))')
    .eq('token_hash', sha256(token))
    .maybeSingle();

  if (error) fail(error);
  if (!data) throw new ApiError(404, 'This invitation link is not valid.');

  const invitation = data as unknown as DbInvitation & {
    event: DbEvent & { venue: { id: string; name: string; building: string; location: string } | null };
    guest: DbRsvpGuest;
    registration: DbRegistration & { table: { id: string; name: string } | null };
  };

  if (!invitation.event || !invitation.guest || !invitation.registration) {
    throw new ApiError(404, 'This invitation link is not valid.');
  }
  if (invitation.revoked_at) throw new ApiError(410, 'This invitation has been revoked.');
  if (invitation.event.status === 'cancelled') throw new ApiError(410, 'This event was cancelled.');

  if (!invitation.opened_at) {
    await supabaseAdmin
      .from('invitations')
      .update({ opened_at: new Date().toISOString() })
      .eq('id', invitation.id);
  }

  return invitation;
}

/* ------------------------------------------------------------------ issue */

type InviteKind = 'invitation' | 'reminder' | 'link_resent';

/** Create or rotate the RSVP link for a registration, then queue the email. */
async function issueForRegistration(
  registration: DbRegistration,
  event: DbEvent,
  guest: DbRsvpGuest,
  actor: DbUser,
  kind: InviteKind,
) {
  const { data: existing } = await supabaseAdmin
    .from('invitations')
    .select('*')
    .eq('registration_id', registration.id)
    .maybeSingle();

  const accepted = registration.rsvp === 'accepted';
  const token = invitationToken();
  const issuedAt = new Date();
  const expiresAt = accepted && existing ? existing.expires_at : invitationExpiry(event, issuedAt);

  const payload = {
    registration_id: registration.id,
    event_id: event.id,
    guest_id: guest.id,
    token_hash: sha256(token),
    issued_at: accepted && existing ? existing.issued_at : issuedAt.toISOString(),
    expires_at: expiresAt,
    send_count: (existing?.send_count ?? 0) + 1,
    revoked_at: null,
    migrated: false,
    direct: registration.source === 'manual',
    ...(accepted ? {} : { response: null, responded_at: null }),
  };

  const { data: invitation, error } = await supabaseAdmin
    .from('invitations')
    .upsert(payload, { onConflict: 'registration_id' })
    .select()
    .single();
  if (error) fail(error);

  if (!accepted) {
    await supabaseAdmin
      .from('registrations')
      .update({
        status: 'approved',
        rsvp: 'invited',
        decided_at: registration.decided_at ?? issuedAt.toISOString(),
      })
      .eq('id', registration.id);
  }

  const link = `${env.APP_URL.replace(/\/+$/, '')}/rsvp/${token}?source=supabase`;
  const mailKind = accepted ? 'link_resent' : kind;
  const { data: venue, error: venueError } = await supabaseAdmin
    .from('venues')
    .select('name,building')
    .eq('id', event.venue_id)
    .maybeSingle();
  if (venueError) fail(venueError);
  const venueName = venue ? `${venue.name}${venue.building ? ` · ${venue.building}` : ''}` : 'To be announced';
  const tierLabels = { general: 'General Pass', vip: 'VIP Champagne Pass', speaker: 'Speaker Pass' } as const;
  // Creates (or rotates) the guest's Supabase account. Null once they have
  // replaced the temporary password — reminders then carry the link only.
  const credentials = await ensureGuestAccount(guest);

  await queueMail({
    kind: mailKind,
    credentials: credentials ?? undefined,
    to: guest.email,
    toName: guest.name,
    guestId: guest.id,
    eventId: event.id,
    registrationId: registration.id,
    link,
    vars: {
      name: guest.name.split(' ')[0],
      event: event.title,
      date: event.date,
      time: `${event.start_time}–${event.end_time}`,
      venue: venueName,
      organizer: event.organizer_name,
      link,
      reference: registration.reference,
      expires: expiresAt,
    },
    invitation: {
      event,
      guestName: guest.name,
      venue: venueName,
      pass: tierLabels[registration.tier],
      reference: registration.reference,
      expiresAt,
      link,
      kind: mailKind,
      direct: registration.source === 'manual',
      credentials: credentials ?? undefined,
    },
  });

  await logActivity(
    actor.id,
    'registration',
    `${mailKind === 'reminder' ? 'sent an RSVP reminder to' : mailKind === 'link_resent' ? 'sent a fresh link to' : 'invited'} ${guest.name} for ${event.title}`,
  );

  const { token_hash: _omit, ...safe } = invitation;
  return { invitation: safe, link };
}

invitationsRouter.post(
  '/registrations/:id/invitation',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({ kind: z.enum(['invitation', 'reminder', 'link_resent']).default('invitation') }),
      req.body,
    );
    assertEmailDeliveryConfigured();

    const { data: registration, error: regError } = await supabaseAdmin
      .from('registrations')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (regError) fail(regError);
    if (!registration) throw new ApiError(404, 'Registration not found.');

    const event = await eventForStaff(registration.event_id, req.user!);

    if (new Date(`${event.date}T${event.end_time}`).getTime() < Date.now()) {
      throw new ApiError(409, 'This event has already taken place.');
    }

    const { data: guest, error: guestError } = await supabaseAdmin
      .from('rsvp_guests')
      .select('*')
      .eq('id', registration.guest_id)
      .maybeSingle();
    if (guestError) fail(guestError);
    if (!guest) throw new ApiError(404, 'Guest not found.');

    const result = await issueForRegistration(
      registration as DbRegistration,
      event,
      guest as DbRsvpGuest,
      req.user!,
      input.kind,
    );
    ok(res, { guest: { id: guest.id, name: guest.name, email: guest.email }, registration, ...result }, 201);
  }),
);

/**
 * Invite a guest directly (no application): creates the guest record if needed,
 * creates/reactivates the registration, and issues the RSVP link.
 */
invitationsRouter.post(
  '/events/:eventId/invitations',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().email(),
        tier: z.enum(['general', 'vip', 'speaker']).default('general'),
        note: z.string().max(2000).optional(),
      }),
      req.body,
    );

    const event = await eventForStaff(req.params.eventId, req.user!);
    assertEmailDeliveryConfigured();
    if (new Date(`${event.date}T${event.end_time}`).getTime() < Date.now()) {
      throw new ApiError(409, 'This event has already taken place.');
    }

    const email = input.email.toLowerCase();
    let { data: guest, error: guestError } = await supabaseAdmin
      .from('rsvp_guests')
      .select('*')
      .eq('email', email)
      .maybeSingle();
    if (guestError) fail(guestError);

    if (!guest) {
      const { data, error } = await supabaseAdmin
        .from('rsvp_guests')
        .insert({
          name: input.name,
          email,
          department: 'Invited guest',
        })
        .select()
        .single();
      if (error) fail(error);
      guest = data;
    }

    const { data: existingReg } = await supabaseAdmin
      .from('registrations')
      .select('*')
      .eq('event_id', event.id)
      .eq('guest_id', guest.id)
      .maybeSingle();

    const alreadyAccepted = existingReg?.status === 'approved' && existingReg.rsvp === 'accepted';
    const needsSeat = !existingReg || (!alreadyAccepted && existingReg.status !== 'pending' && existingReg.status !== 'approved');

    if (needsSeat && (await activeCount(event.id)) >= event.max_participants) {
      throw new ApiError(409, 'Event is at full capacity.');
    }

    let registration: DbRegistration;

    if (existingReg) {
      if (alreadyAccepted) {
        registration = existingReg as DbRegistration;
      } else {
        const { data, error } = await supabaseAdmin
          .from('registrations')
          .update({
            status: 'approved',
            rsvp: 'invited',
            table_id: null,
            tier: input.tier,
            amount: Number(event.prices?.[input.tier] ?? 0),
            note: input.note ?? existingReg.note,
            decided_at: existingReg.decided_at ?? new Date().toISOString(),
          })
          .eq('id', existingReg.id)
          .select()
          .single();
        if (error) fail(error);
        registration = data as DbRegistration;
      }
    } else {
      const { data, error } = await supabaseAdmin
        .from('registrations')
        .insert({
          event_id: event.id,
          guest_id: guest.id,
          status: 'approved',
          reference: referenceCode(),
          source: 'manual',
          ticket_code: ticketCode(),
          tier: input.tier,
          amount: Number(event.prices?.[input.tier] ?? 0),
          manual: true,
          note: input.note ?? null,
          rsvp: 'invited',
          decided_at: new Date().toISOString(),
        })
        .select()
        .single();
      if (error) fail(error);
      registration = data as DbRegistration;
    }

    const result = await issueForRegistration(
      registration,
      event,
      guest as DbRsvpGuest,
      req.user!,
      'invitation',
    );

    ok(
      res,
      {
        guest: { id: guest.id, name: guest.name, email: guest.email },
        registration,
        ...result,
      },
      201,
    );
  }),
);

invitationsRouter.post(
  '/invitations/:id/revoke',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const { data: invitation, error } = await supabaseAdmin
      .from('invitations')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) fail(error);
    if (!invitation) throw new ApiError(404, 'Invitation not found.');

    await eventForStaff(invitation.event_id, req.user!);

    const { data, error: updateError } = await supabaseAdmin
      .from('invitations')
      .update({ revoked_at: new Date().toISOString(), token_hash: null })
      .eq('id', invitation.id)
      .select()
      .single();
    if (updateError) fail(updateError);

    const { error: registrationError } = await supabaseAdmin
      .from('registrations')
      .update({ status: 'cancelled', rsvp: 'declined', table_id: null })
      .eq('id', invitation.registration_id);
    if (registrationError) fail(registrationError);

    await logActivity(req.user!.id, 'registration', 'revoked an RSVP invitation');
    const { token_hash: _omit, ...safe } = data;
    ok(res, safe);
  }),
);

/* -------------------------------------------------------------- public RSVP */

export const rsvpRouter = Router();

const eventSummary = (event: DbEvent) => ({
  id: event.id,
  title: event.title,
  description: event.description,
  slug: event.slug,
  date: event.date,
  start_time: event.start_time,
  end_time: event.end_time,
  venue_id: event.venue_id,
  organizer_id: event.organizer_id,
  organizer_name: event.organizer_name,
  organizer_contact: event.organizer_contact,
  max_participants: event.max_participants,
  registration_deadline: event.registration_deadline,
  requirements: event.requirements,
  invite_expiry_hours: event.invite_expiry_hours,
  questions: event.questions,
  status: event.status,
  access: event.access,
  featured: event.featured,
  budget: event.budget,
  budget_plan: event.budget_plan,
  days: event.days,
  tags: event.tags,
  prices: event.prices,
  vip_seats: event.vip_seats,
  tagline: event.tagline,
  category: event.category,
  poster: event.poster,
});

rsvpRouter.get(
  '/:token',
  asyncHandler(async (req, res) => {
    const invitation = await loadInvitation(req.params.token);
    const { event, guest, registration } = invitation;

    ok(res, {
      guest: {
        id: guest.id,
        name: guest.name,
        email: guest.email,
        password_temporary: guest.password_temporary,
      },
      event: eventSummary(event),
      venue: invitation.event.venue,
      registration: {
        id: registration.id,
        reference: registration.reference,
        status: registration.status,
        rsvp: registration.rsvp,
        tier: registration.tier,
        ticket_code: registration.ticket_code,
        checked_in_at: registration.checked_in_at,
        table_id: registration.table?.id ?? null,
        table: registration.table,
      },
      invitation: {
        id: invitation.id,
        issued_at: invitation.issued_at,
        expires_at: invitation.expires_at,
        opened_at: invitation.opened_at,
        response: invitation.response,
        responded_at: invitation.responded_at,
        revoked_at: invitation.revoked_at,
        direct: invitation.direct,
        expired:
          registration.rsvp !== 'accepted' && new Date(invitation.expires_at).getTime() < Date.now(),
      },
    });
  }),
);

rsvpRouter.post(
  '/:token',
  asyncHandler(async (req, res) => {
    const input = parse(z.object({ response: z.enum(['accepted', 'declined']) }), req.body);
    const invitation = await loadInvitation(req.params.token);
    const { event, guest, registration } = invitation;
    if (input.response === 'accepted') assertEmailDeliveryConfigured();

    if (new Date(`${event.date}T${event.start_time}`).getTime() < Date.now()) {
      throw new ApiError(409, 'This event has already started.');
    }
    if (registration.rsvp !== 'accepted' && new Date(invitation.expires_at).getTime() < Date.now()) {
      throw new ApiError(410, 'This invitation has expired. Ask the organizer for a new link.');
    }

    const at = new Date().toISOString();

    if (input.response === 'accepted') {
      if (registration.status === 'cancelled' && (await activeCount(event.id)) >= event.max_participants) {
        throw new ApiError(409, 'This event is now full.');
      }

      await supabaseAdmin
        .from('invitations')
        .update({ response: 'accepted', responded_at: at, opened_at: invitation.opened_at ?? at })
        .eq('id', invitation.id);

      await supabaseAdmin
        .from('registrations')
        .update({ status: 'approved', rsvp: 'accepted' })
        .eq('id', registration.id);

      await queueMail({
        kind: 'rsvp_confirmed',
        to: guest.email,
        toName: guest.name,
        guestId: guest.id,
        eventId: event.id,
        registrationId: registration.id,
        vars: { name: guest.name.split(' ')[0], event: event.title, link: `${env.APP_URL}/rsvp/${req.params.token}?source=supabase` },
      });
      await notify(
        event.organizer_id,
        'registration',
        'RSVP confirmed',
        `${guest.name} confirmed for “${event.title}”.`,
        `/organizer/invitations?event=${event.id}`,
      );
      await logActivity(guest.id, 'registration', `confirmed their RSVP for ${event.title}`);
    } else {
      await supabaseAdmin
        .from('invitations')
        .update({ response: 'declined', responded_at: at, opened_at: invitation.opened_at ?? at })
        .eq('id', invitation.id);

      await supabaseAdmin
        .from('registrations')
        .update({ status: 'cancelled', rsvp: 'declined', table_id: null })
        .eq('id', registration.id);

      await notify(
        event.organizer_id,
        'registration',
        'RSVP declined',
        `${guest.name} can’t make “${event.title}”. Their place has been released.`,
        `/organizer/invitations?event=${event.id}`,
      );
      await logActivity(guest.id, 'registration', `declined the invitation to ${event.title}`);
    }

    const fresh = await loadInvitation(req.params.token);
    ok(res, {
      guest: {
        id: fresh.guest.id,
        name: fresh.guest.name,
        email: fresh.guest.email,
        password_temporary: fresh.guest.password_temporary,
      },
      event: eventSummary(fresh.event),
      venue: fresh.event.venue,
      registration: {
        id: fresh.registration.id,
        reference: fresh.registration.reference,
        status: fresh.registration.status,
        rsvp: fresh.registration.rsvp,
        tier: fresh.registration.tier,
        ticket_code: fresh.registration.ticket_code,
        checked_in_at: fresh.registration.checked_in_at,
        table_id: fresh.registration.table?.id ?? null,
        table: fresh.registration.table,
      },
      invitation: {
        id: fresh.id,
        issued_at: fresh.issued_at,
        expires_at: fresh.expires_at,
        opened_at: fresh.opened_at,
        response: fresh.response,
        responded_at: fresh.responded_at,
        revoked_at: fresh.revoked_at,
        direct: fresh.direct,
        expired: false,
      },
    });
  }),
);

/** Replace the emailed temporary password. The private RSVP token authorizes the change. */
rsvpRouter.post(
  '/:token/password',
  asyncHandler(async (req, res) => {
    const input = parse(z.object({ new_password: guestPasswordSchema }), req.body);
    const { guest } = await loadInvitation(req.params.token);

    if (!guest.auth_user_id) {
      throw new ApiError(409, 'No guest account is linked to this invitation. Ask the organizer for a new one.');
    }
    const { error } = await supabaseAdmin.auth.admin.updateUserById(guest.auth_user_id, {
      password: input.new_password,
    });
    if (error) fail(error);

    const { error: flagError } = await supabaseAdmin
      .from('rsvp_guests')
      .update({ password_temporary: false })
      .eq('id', guest.id);
    if (flagError) fail(flagError);

    ok(res, { updated: true });
  }),
);
