import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { isoDate, referenceCode, ticketCode } from '../lib/ids';
import {
  activeCount,
  eventForStaff,
  isConfirmed,
  logActivity,
  notify,
  notifyGuest,
  queueMail,
} from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';
import type { CheckInMethod, DbRegistration, DbUser } from '../types';

export const registrationsRouter = Router();
registrationsRouter.use(authenticate, requireRole('admin', 'organizer'));

const guestSelect = 'guest:rsvp_guests(id,name,email,department,job_title,phone,avatar,status)';

async function registrationForStaff(id: string, user: DbUser) {
  const { data: registration, error } = await supabaseAdmin
    .from('registrations')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) fail(error);
  if (!registration) throw new ApiError(404, 'Registration not found.');

  const event = await eventForStaff(registration.event_id, user);
  return { registration: registration as DbRegistration, event };
}

/* ---------------------------------------------------------------- list / add */

registrationsRouter.get(
  '/events/:eventId/registrations',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const q = parse(
      z.object({
        status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      req.query,
    );

    let query = supabaseAdmin
      .from('registrations')
      .select(`*, ${guestSelect}, table:seat_tables(id,name)`, { count: 'exact' })
      .eq('event_id', event.id)
      .order('registered_at', { ascending: false })
      .range(q.offset, q.offset + q.limit - 1);

    if (q.status) query = query.eq('status', q.status);

    const { data, error, count } = await query;
    if (error) fail(error);
    ok(res, { items: data ?? [], total: count ?? 0 });
  }),
);

const manualSchema = z.object({
  guest_id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120).optional(),
  email: z.string().trim().email().optional(),
  department: z.string().trim().max(160).optional(),
  tier: z.enum(['general', 'vip', 'speaker']).default('general'),
});

registrationsRouter.post(
  '/events/:eventId/registrations',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const input = parse(manualSchema, req.body);

    if (!input.guest_id && (!input.name || !input.email)) {
      throw new ApiError(422, 'Provide a guest_id, or a name and email.');
    }

    let guest: any;
    if (input.guest_id) {
      const { data, error } = await supabaseAdmin.from('rsvp_guests').select('*').eq('id', input.guest_id).maybeSingle();
      if (error) fail(error);
      if (!data) throw new ApiError(404, 'Guest not found.');
      guest = data;
    } else {
      const email = input.email!.toLowerCase();
      const { data: existing, error: findError } = await supabaseAdmin
        .from('rsvp_guests')
        .select('*')
        .eq('email', email)
        .maybeSingle();
      if (findError) fail(findError);

      if (existing) {
        guest = existing;
      } else {
        const { data, error } = await supabaseAdmin
          .from('rsvp_guests')
          .insert({
            name: input.name!,
            email,
            department: input.department || 'Walk-in guest',
          })
          .select()
          .single();
        if (error) fail(error);
        guest = data;
      }
    }

    const { data: duplicate } = await supabaseAdmin
      .from('registrations')
      .select('id,reference')
      .eq('event_id', event.id)
      .eq('guest_id', guest.id)
      .in('status', ['pending', 'approved'])
      .maybeSingle();

    if (duplicate) throw new ApiError(409, `Already registered (${duplicate.reference}).`);
    if ((await activeCount(event.id)) >= event.max_participants) {
      throw new ApiError(409, 'Event is at full capacity.');
    }

    const { data: registration, error } = await supabaseAdmin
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
        decided_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) fail(error);

    await notifyGuest(
      guest.id,
      'approval',
      'Registered by organizer',
      `You were added to “${event.title}”. Your digital pass is ready.`,
      '/guest/access',
    );
    await logActivity(req.user!.id, 'registration', `manually registered ${guest.name} for ${event.title}`);

    ok(res, registration, 201);
  }),
);

/* -------------------------------------------------------------- decisions */

async function decide(registrationId: string, status: 'approved' | 'rejected', actor: DbUser) {
  const { registration, event } = await registrationForStaff(registrationId, actor);

  const { data: guest } = await supabaseAdmin
    .from('rsvp_guests')
    .select('id,name,email')
    .eq('id', registration.guest_id)
    .maybeSingle();

  const { data: updated, error } = await supabaseAdmin
    .from('registrations')
    .update({
      status,
      decided_at: new Date().toISOString(),
      rsvp: null,
      ...(status === 'rejected' ? { table_id: null } : {}),
    })
    .eq('id', registration.id)
    .select()
    .single();

  if (error) fail(error);

  if (guest) {
    await queueMail({
      kind: status === 'approved' ? 'decision_approved' : 'decision_rejected',
      to: guest.email,
      toName: guest.name,
      guestId: guest.id,
      eventId: event.id,
      registrationId: registration.id,
      vars: { name: guest.name.split(' ')[0], event: event.title },
    });
    await notifyGuest(
      guest.id,
      status === 'approved' ? 'approval' : 'rejection',
      status === 'approved' ? 'Application approved' : 'Application update',
      status === 'approved'
        ? `Your place at “${event.title}” is approved.`
        : `Your application for “${event.title}” was not successful.`,
      status === 'approved' ? '/guest/access' : '/status',
    );
  }

  await logActivity(actor.id, 'registration', `${status} ${guest?.name ?? 'a guest'} for ${event.title}`);
  return updated;
}

registrationsRouter.patch(
  '/registrations/:id/decision',
  asyncHandler(async (req, res) => {
    const input = parse(z.object({ status: z.enum(['approved', 'rejected']) }), req.body);
    ok(res, await decide(req.params.id, input.status, req.user!));
  }),
);

registrationsRouter.post(
  '/registrations/bulk-decision',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        ids: z.array(z.string().uuid()).min(1).max(200),
        status: z.enum(['approved', 'rejected']),
      }),
      req.body,
    );

    const results = await Promise.allSettled(
      input.ids.map((id) => decide(id, input.status, req.user!)),
    );

    ok(res, {
      updated: results.filter((r) => r.status === 'fulfilled').length,
      failed: results
        .map((r, i) => (r.status === 'rejected' ? { id: input.ids[i], reason: (r.reason as Error).message } : null))
        .filter(Boolean),
    });
  }),
);

registrationsRouter.post(
  '/registrations/:id/cancel',
  asyncHandler(async (req, res) => {
    const { registration, event } = await registrationForStaff(req.params.id, req.user!);

    const { data, error } = await supabaseAdmin
      .from('registrations')
      .update({ status: 'cancelled', rsvp: null, table_id: null })
      .eq('id', registration.id)
      .select()
      .single();

    if (error) fail(error);
    await logActivity(req.user!.id, 'registration', `cancelled a registration for ${event.title}`);
    ok(res, data);
  }),
);

/* --------------------------------------------------------------- attendance */

type CheckInOutcome =
  | 'success'
  | 'duplicate'
  | 'not-approved'
  | 'not-confirmed'
  | 'wrong-event'
  | 'invalid';

/** Accept the legacy `EVENTOPIA|id|code`, a bare code, or the QR's public pass URL. */
function parseScanPayload(text: string): { id: string | null; code: string } {
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      const match = url.pathname.match(/\/p\/([0-9a-f-]{36})\/?$/i);
      const code = url.searchParams.get('c');
      if (match && code) return { id: match[1], code: code.toUpperCase() };
    } catch {
      // fall through to the legacy formats
    }
  }
  const parts = text.split('|');
  if (parts[0] === 'EVENTOPIA' && parts.length >= 3) {
    return { id: parts[1], code: parts[2].trim().toUpperCase() };
  }
  return { id: null, code: text.trim().toUpperCase() };
}

async function scanContext(registration: DbRegistration) {
  const [{ data: guest }, { data: event }] = await Promise.all([
    supabaseAdmin
      .from('rsvp_guests')
      .select('id,name,department,job_title,avatar')
      .eq('id', registration.guest_id)
      .maybeSingle(),
    supabaseAdmin
      .from('events')
      .select('id,title,slug,date')
      .eq('id', registration.event_id)
      .maybeSingle(),
  ]);
  return {
    guest: guest
      ? { id: guest.id, name: guest.name, department: guest.department, job_title: guest.job_title, avatar: guest.avatar }
      : null,
    event: event ? { id: event.id, title: event.title, slug: event.slug, date: event.date } : null,
  };
}

async function bumpRunningSession(eventId: string, delta: number) {
  const today = isoDate();
  const nowHM = new Date().toTimeString().slice(0, 5);

  const { data: sessions } = await supabaseAdmin
    .from('sessions')
    .select('id,start_time,end_time,attended,capacity')
    .eq('event_id', eventId)
    .eq('date', today)
    .neq('kind', 'break')
    .order('start_time');

  if (!sessions?.length) return;

  const hm = (t: string) => t.slice(0, 5);
  const target =
    sessions.find((s) => hm(s.start_time) <= nowHM && hm(s.end_time) > nowHM) ??
    sessions.find((s) => hm(s.start_time) > nowHM) ??
    sessions[sessions.length - 1];

  const next = Math.max(0, Math.min(target.capacity, target.attended + delta));
  await supabaseAdmin.from('sessions').update({ attended: next }).eq('id', target.id);
}

async function performCheckIn(
  registration: DbRegistration,
  method: CheckInMethod,
  actor: DbUser,
  eventId?: string | null,
) {
  if (eventId && registration.event_id !== eventId) {
    return { status: 'wrong-event' as CheckInOutcome, registration };
  }
  if (registration.status !== 'approved') {
    return {
      status: (registration.rsvp === 'declined' ? 'not-confirmed' : 'not-approved') as CheckInOutcome,
      registration,
    };
  }
  if (!isConfirmed(registration)) {
    return { status: 'not-confirmed' as CheckInOutcome, registration };
  }
  if (registration.checked_in_at) {
    return { status: 'duplicate' as CheckInOutcome, registration };
  }

  const at = new Date().toISOString();
  const { data: updated, error } = await supabaseAdmin
    .from('registrations')
    .update({ checked_in_at: at, check_in_method: method })
    .eq('id', registration.id)
    .select()
    .single();

  if (error) fail(error);

  await bumpRunningSession(registration.event_id, 1);
  await notifyGuest(
    registration.guest_id,
    'attendance',
    'Welcome — you’re checked in',
    `Your pass was scanned at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`,
    '/guest/access',
  );
  await logActivity(actor.id, 'attendance', `checked in a guest (${method})`);

  return { status: 'success' as CheckInOutcome, registration: updated };
}

registrationsRouter.post(
  '/registrations/:id/check-in',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({ method: z.enum(['camera', 'simulated', 'manual', 'code']).default('manual') }),
      req.body,
    );
    const { registration } = await registrationForStaff(req.params.id, req.user!);
    const result = await performCheckIn(registration, input.method, req.user!);
    // Always 200 with a status field — the caller needs the full outcome (duplicate / not-confirmed).
    ok(res, { ...result, ...(await scanContext(registration)) });
  }),
);

registrationsRouter.patch(
  '/registrations/:id/table',
  asyncHandler(async (req, res) => {
    const input = parse(z.object({ table_id: z.string().uuid().nullable() }), req.body);
    const { registration, event } = await registrationForStaff(req.params.id, req.user!);
    if (input.table_id) {
      if (!isConfirmed(registration)) throw new ApiError(409, 'Only confirmed guests can be assigned a seat.');
      const { data: table, error: tableError } = await supabaseAdmin
        .from('seat_tables')
        .select('id,seats')
        .eq('id', input.table_id)
        .eq('event_id', event.id)
        .maybeSingle();
      if (tableError) fail(tableError);
      if (!table) throw new ApiError(404, 'Seating table not found for this event.');

      const { data: assignments, error: assignmentsError } = await supabaseAdmin
        .from('registrations')
        .select('id,status,rsvp')
        .eq('event_id', event.id)
        .eq('table_id', table.id);
      if (assignmentsError) fail(assignmentsError);
      const occupied = (assignments ?? []).filter((row) => row.id !== registration.id && isConfirmed(row as DbRegistration)).length;
      if (occupied >= table.seats) throw new ApiError(409, 'This table has no available seats.');
    }

    const { data, error } = await supabaseAdmin
      .from('registrations')
      .update({ table_id: input.table_id })
      .eq('id', registration.id)
      .select('table_id')
      .single();
    if (error) fail(error);
    ok(res, { table_id: data.table_id });
  }),
);

registrationsRouter.post(
  '/registrations/:id/undo-check-in',
  asyncHandler(async (req, res) => {
    const { registration } = await registrationForStaff(req.params.id, req.user!);
    if (!registration.checked_in_at) return ok(res, { undone: false });

    const { error } = await supabaseAdmin
      .from('registrations')
      .update({ checked_in_at: null, check_in_method: null })
      .eq('id', registration.id);

    if (error) fail(error);
    await bumpRunningSession(registration.event_id, -1);
    await logActivity(req.user!.id, 'attendance', 'undid a check-in');
    ok(res, { undone: true });
  }),
);

registrationsRouter.post(
  '/check-in/scan',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        payload: z.string().trim().min(3).max(500),
        event_id: z.string().uuid().nullable().optional(),
        method: z.enum(['camera', 'simulated', 'manual', 'code']).default('camera'),
      }),
      req.body,
    );

    const scanned = parseScanPayload(input.payload);
    let registration: DbRegistration | null = null;

    let query = supabaseAdmin.from('registrations').select('*');
    if (scanned.id) query = query.eq('id', scanned.id).eq('ticket_code', scanned.code);
    else query = query.eq('ticket_code', scanned.code);
    const { data } = await query.maybeSingle();
    registration = data as DbRegistration | null;

    if (!registration) {
      return ok(res, { status: 'invalid', message: 'This QR code is not a recognized Eventopia ticket.' });
    }

    // Scanning is a staff action; verify they own the event.
    await eventForStaff(registration.event_id, req.user!);

    const result = await performCheckIn(registration, input.method, req.user!, input.event_id ?? null);
    // Always 200 with a status field — the caller needs the full outcome (duplicate / not-confirmed).
    ok(res, { ...result, ...(await scanContext(registration)) });
  }),
);
