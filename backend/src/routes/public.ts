import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, booleanQuery, fail, ok, parse } from '../lib/http';
import { isoDate, referenceCode, ticketCode } from '../lib/ids';
import { activeCount, logActivity, notify, queueMail } from '../lib/services';

export const publicRouter = Router();

const listSchema = z.object({
  category: z.string().optional(),
  q: z.string().trim().max(80).optional(),
  featured: booleanQuery.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Aggregate counts only — never guest identities. Safe to expose on public pages. */
interface PublicStats {
  taken: number;
  vip_taken: number;
  attended: number;
}

interface GuestApplicationRow {
  id: string;
  guest_id: string;
  reference: string;
  status: string;
  rsvp: string | null;
  tier: string;
  registered_at: string;
  decided_at: string | null;
  ticket_code: string;
  checked_in_at: string | null;
  guest: { name: string; email: string } | null;
  event: unknown;
}

interface InvitationPreview {
  issued_at: string;
  expires_at: string;
  responded_at: string | null;
  response: 'accepted' | 'declined' | null;
  revoked_at: string | null;
}

async function statsFor(eventIds: string[]): Promise<Record<string, PublicStats>> {
  const out: Record<string, PublicStats> = Object.fromEntries(
    eventIds.map((id) => [id, { taken: 0, vip_taken: 0, attended: 0 }]),
  );
  if (!eventIds.length) return out;

  const { data, error } = await supabaseAdmin
    .from('registrations')
    .select('event_id,status,tier,checked_in_at')
    .in('event_id', eventIds);
  if (error) fail(error);

  for (const row of data ?? []) {
    const stats = out[row.event_id];
    if (!stats) continue;
    if (row.status === 'pending' || row.status === 'approved') {
      stats.taken += 1;
      if (row.tier === 'vip') stats.vip_taken += 1;
    }
    if (row.checked_in_at) stats.attended += 1;
  }
  return out;
}

const applySchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  company: z.string().trim().max(160).optional(),
  job_title: z.string().trim().max(160).optional(),
  phone: z.string().trim().max(40).optional(),
  tier: z.enum(['general', 'vip', 'speaker']).default('general'),
  needs: z.string().trim().max(2000).optional(),
  note: z.string().trim().max(2000).optional(),
  answers: z.record(z.string()).default({}),
  interests: z.array(z.enum(['Design', 'Sustainability', 'AI & Tech', 'Executive'])).default([]),
  consent: z.literal(true),
});

/* ------------------------------------------------------------ event catalogue */

publicRouter.get(
  '/events',
  asyncHandler(async (req, res) => {
    const q = parse(listSchema, req.query);
    const term = q.q
      ?.replace(/[%,()]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .join('%');

    let query = supabaseAdmin
      .from('events')
      .select(
        'id,title,slug,tagline,category,poster,date,start_time,end_time,venue_id,organizer_name,' +
          'max_participants,access,featured,tags,prices,status,' +
          'venue:venues(id,name,building,location,capacity)',
        { count: 'exact' },
      )
      .eq('status', 'published')
      .order('date', { ascending: true })
      .range(q.offset, q.offset + q.limit - 1);

    if (q.category) query = query.eq('category', q.category);
    if (q.featured) query = query.eq('featured', true);
    if (term) query = query.or(`title.ilike.%${term}%,tagline.ilike.%${term}%,description.ilike.%${term}%`);

    const { data, error, count } = await query;
    if (error) fail(error);
    const rows = (data ?? []) as unknown as { id: string }[];
    const stats = await statsFor(rows.map((e) => e.id));
    ok(res, {
      items: rows.map((e) => ({ ...e, stats: stats[e.id] })),
      total: count ?? 0,
      limit: q.limit,
      offset: q.offset,
    });
  }),
);

publicRouter.get(
  '/events/:slug',
  asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
      .from('events')
      .select(
        '*, venue:venues(*), sessions:sessions(id,title,track,date,start_time,end_time,speaker,speaker_role,description,capacity,kind,venue:venues(id,name,level))',
      )
      .eq('slug', req.params.slug)
      .eq('status', 'published')
      .maybeSingle();

    if (error) fail(error);
    if (!data) throw new ApiError(404, 'Event not found.');

    data.sessions = [...(data.sessions ?? [])].sort((a: any, b: any) =>
      `${a.date}${a.start_time}`.localeCompare(`${b.date}${b.start_time}`),
    );
    const stats = await statsFor([data.id]);
    ok(res, { ...data, stats: stats[data.id] });
  }),
);

/* ----------------------------------------------------------- guest application */

publicRouter.post(
  '/events/:id/apply',
  asyncHandler(async (req, res) => {
    const input = parse(applySchema, req.body);

    const { data: event, error: eventError } = await supabaseAdmin
      .from('events')
      .select('*')
      .eq('id', req.params.id)
      .eq('status', 'published')
      .maybeSingle();

    if (eventError) fail(eventError);
    if (!event) throw new ApiError(404, 'Event not found.');
    if (event.access !== 'application') throw new ApiError(403, 'This event is by invitation only.');
    if (event.registration_deadline && event.registration_deadline < isoDate()) {
      throw new ApiError(409, 'Applications for this event have closed.');
    }
    if ((await activeCount(event.id)) >= event.max_participants) {
      throw new ApiError(409, 'This event is at full capacity.');
    }

    const email = input.email.toLowerCase();

    let { data: guest, error: guestError } = await supabaseAdmin
      .from('rsvp_guests')
      .select('*')
      .eq('email', email)
      .maybeSingle();

    if (guestError) fail(guestError);

    if (!guest) {
      const { data: created, error } = await supabaseAdmin
        .from('rsvp_guests')
        .insert({
          name: input.name,
          email,
          department: input.company || 'Guest',
          job_title: input.job_title ?? null,
          phone: input.phone ?? null,
          interests: input.interests,
        })
        .select()
        .single();
      if (error) fail(error);
      guest = created;
    }

    const { data: existing } = await supabaseAdmin
      .from('registrations')
      .select('id,reference,status')
      .eq('event_id', event.id)
      .eq('guest_id', guest.id)
      .in('status', ['pending', 'approved'])
      .maybeSingle();

    if (existing) {
      throw new ApiError(409, `You already have an application for this event (${existing.reference}).`);
    }

    const { data: registration, error } = await supabaseAdmin
      .from('registrations')
      .insert({
        event_id: event.id,
        guest_id: guest.id,
        status: 'pending',
        reference: referenceCode(),
        source: 'public',
        answers: input.answers,
        needs: input.needs ?? null,
        note: input.note ?? null,
        consent_at: new Date().toISOString(),
        ticket_code: ticketCode(),
        tier: input.tier,
        amount: Number(event.prices?.[input.tier] ?? 0),
      })
      .select()
      .single();

    if (error) fail(error);

    await queueMail({
      kind: 'application_received',
      to: guest.email,
      toName: guest.name,
      guestId: guest.id,
      eventId: event.id,
      registrationId: registration.id,
      vars: { name: guest.name.split(' ')[0], event: event.title },
    });

    await notify(
      event.organizer_id,
      'registration',
      'New application',
      `${guest.name} applied to “${event.title}”.`,
      `/organizer/applications?event=${event.id}`,
    );

    await logActivity(guest.id, 'registration', `applied to ${event.title}`);

    ok(res, { reference: registration.reference, status: registration.status }, 201);
  }),
);

/* ------------------------------------------------------------- application status */

/** Reference AND email are required: a reference on its own must reveal nothing. */
async function guestApplication(reference: string, email: string) {
  const q = parse(
    z.object({
      reference: z.string().trim().min(4).max(40),
      email: z.string().trim().email(),
    }),
    { reference, email },
  );

  const { data, error } = await supabaseAdmin
    .from('registrations')
    .select(
      'id,reference,status,rsvp,tier,registered_at,decided_at,ticket_code,checked_in_at,' +
        'guest:rsvp_guests(name,email),' +
        'event:events(id,title,slug,date,start_time,end_time,status,venue_id,venue:venues(name))',
    )
    .eq('reference', q.reference.toUpperCase())
    .maybeSingle();

  if (error) fail(error);
  if (!data) return null;

  const row = data as unknown as GuestApplicationRow;
  const guest = row.guest;
  // The same neutral 404 is used for an unknown reference and a wrong email.
  if (!guest || guest.email.trim().toLowerCase() !== q.email.trim().toLowerCase()) return null;

  const { data: invitations } = await supabaseAdmin
    .from('invitations')
    .select('issued_at,expires_at,responded_at,response,revoked_at')
    .eq('registration_id', row.id)
    .order('issued_at', { ascending: false })
    .limit(1);

  return {
    registration: row,
    guest,
    invitation: ((invitations ?? []) as unknown as InvitationPreview[])[0] ?? null,
  };
}

publicRouter.get(
  '/status/:reference',
  asyncHandler(async (req, res) => {
    const q = parse(z.object({ email: z.string().trim().email() }), req.query);
    const found = await guestApplication(req.params.reference, q.email);
    if (!found) throw new ApiError(404, 'No application matches those details.');

    const { registration: reg, guest, invitation } = found;
    // Only reveal the pass once the guest is actually confirmed.
    const showTicket =
      reg.status === 'approved' && (reg.rsvp === null || reg.rsvp === 'accepted');

    ok(res, {
      registration_id: reg.id,
      reference: reg.reference,
      status: reg.status,
      rsvp: reg.rsvp,
      tier: reg.tier,
      registered_at: reg.registered_at,
      decided_at: reg.decided_at,
      checked_in_at: reg.checked_in_at,
      guest_first_name: guest.name.split(' ')[0],
      ticket_code: showTicket ? reg.ticket_code : null,
      event: reg.event,
      invitation,
    });
  }),
);

/** A guest withdraws their own application. Requires the same two factors as status lookup. */
publicRouter.post(
  '/status/:reference/withdraw',
  asyncHandler(async (req, res) => {
    const input = parse(z.object({ email: z.string().trim().email() }), req.body);
    const found = await guestApplication(req.params.reference, input.email);
    if (!found) throw new ApiError(404, 'No application matches those details.');

    const reg = found.registration;
    if (!['pending', 'approved'].includes(reg.status)) {
      throw new ApiError(409, 'This application can no longer be withdrawn.');
    }

    const { data, error } = await supabaseAdmin
      .from('registrations')
      .update({ status: 'cancelled', rsvp: null, table_id: null })
      .eq('id', reg.id)
      .select('reference,status')
      .single();
    if (error) fail(error);

    await logActivity(reg.guest_id, 'registration', `withdrew an application (${reg.reference})`);
    ok(res, data);
  }),
);

/* ------------------------------------------------------------- QR pass (phone) */

/**
 * A scanned pass QR opens this on a phone. The ticket code is the bearer credential (the same one
 * the door scanner accepts), so no account or password is needed. Only event-level facts and the
 * guest's first name are returned — never their email, answers or other applicants' details.
 */
publicRouter.get(
  '/pass/:regId',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({ code: z.string().trim().min(4).max(40) }),
      req.query,
    );
    const { data, error } = await supabaseAdmin
      .from('registrations')
      .select(
        'id,reference,status,rsvp,tier,ticket_code,checked_in_at,registered_at,' +
          'guest:rsvp_guests(name),event:events(id,title,slug,date,start_time,end_time,status,venue:venues(name,building))',
      )
      .eq('id', req.params.regId)
      .maybeSingle();

    if (error) fail(error);
    if (!data) throw new ApiError(404, 'This pass is not valid.');
    const registration = data as unknown as {
      reference: string; status: string; rsvp: string | null; tier: string;
      ticket_code: string; checked_in_at: string | null; registered_at: string;
      guest: { name: string } | null; event: unknown;
    };
    if (
      registration.ticket_code.toUpperCase() !== input.code.toUpperCase() ||
      registration.status !== 'approved' ||
      registration.rsvp === 'declined'
    ) {
      throw new ApiError(404, 'This pass is not valid.');
    }

    ok(res, {
      reference: registration.reference,
      tier: registration.tier,
      rsvp: registration.rsvp,
      checked_in_at: registration.checked_in_at,
      registered_at: registration.registered_at,
      guest_first_name: registration.guest?.name.split(' ')[0] ?? 'Guest',
      event: registration.event,
    });
  }),
);

/* ------------------------------------------------------------------ reports */

publicRouter.post(
  '/reports',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        event_id: z.string().uuid(),
        reason: z.enum(['misleading', 'inappropriate', 'spam', 'safety', 'other']),
        details: z.string().trim().min(5).max(2000),
        reporter_email: z.string().email().optional(),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('content_reports')
      .insert({
        event_id: input.event_id,
        reason: input.reason,
        details: input.details,
        reporter_email: input.reporter_email ?? null,
      })
      .select('id,status,created_at')
      .single();

    if (error) fail(error);
    ok(res, data, 201);
  }),
);

/* ---------------------------------------------------------- support tickets */

publicRouter.post(
  '/support-tickets',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().email(),
        role: z.enum(['organizer', 'guest']).default('guest'),
        subject: z.string().trim().min(3).max(160),
        body: z.string().trim().min(10).max(5000),
        priority: z.enum(['low', 'normal', 'high']).default('normal'),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('support_tickets')
      .insert(input)
      .select('id,status,created_at')
      .single();

    if (error) fail(error);
    ok(res, data, 201);
  }),
);
