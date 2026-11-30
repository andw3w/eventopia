import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { slugify } from '../lib/ids';
import { eventForStaff, isConfirmed, logActivity } from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';

export const eventsRouter = Router();
eventsRouter.use(authenticate, requireRole('admin', 'organizer'));

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Use HH:mm');
const category = z.enum([
  'Conferences & Conventions',
  'Trade Shows & Exhibitions',
  'Workshops & Training',
  'Product Launches',
  'Team-Building & Appreciation Events',
  'Board, Shareholder & Networking Events',
]);
const interest = z.enum(['Design', 'Sustainability', 'AI & Tech', 'Executive']);
const guestDepartment = (guest: unknown): string => {
  const record = Array.isArray(guest) ? guest[0] : guest;
  return record && typeof record === 'object' && 'department' in record && typeof record.department === 'string'
    ? record.department
    : '';
};

const eventCreate = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().max(5000).default(''),
  category,
  poster: z.string().nullable().optional(),
  date,
  start_time: time,
  end_time: time,
  venue_id: z.string().uuid(),
  max_participants: z.coerce.number().int().min(1),
  registration_deadline: date.nullable().optional(),
  requirements: z.array(z.string()).default([]),
  slug: z.string().trim().max(80).optional(),
  invite_expiry_hours: z.coerce.number().int().positive().default(168),
  questions: z.array(z.string()).default([]),
  status: z.enum(['draft', 'published', 'cancelled']).default('draft'),
  access: z.enum(['application', 'invite']).default('application'),
  featured: z.boolean().default(false),
  budget: z.coerce.number().min(0).default(0),
  budget_plan: z.record(z.coerce.number()).default({}),
  days: z.coerce.number().int().min(1).default(1),
  tags: z.array(interest).default([]),
  prices: z.record(z.coerce.number()).default({}),
  vip_seats: z.coerce.number().int().min(0).default(0),
  tagline: z.string().max(200).nullable().optional(),
  organizer_id: z.string().uuid().optional(),
  organizer_name: z.string().max(120).optional(),
  organizer_contact: z.string().max(200).optional(),
});

const eventPatch = eventCreate.partial().omit({ organizer_id: true });

async function uniqueSlug(base: string) {
  const root = slugify(base);
  for (let i = 0; i < 50; i += 1) {
    const candidate = i === 0 ? root : `${root}-${i + 1}`;
    const { data, error } = await supabaseAdmin.from('events').select('id').eq('slug', candidate).maybeSingle();
    if (error) fail(error);
    if (!data) return candidate;
  }
  throw new ApiError(409, 'Could not allocate a unique slug.');
}

/* --------------------------------------------------------------------- events */

eventsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        status: z.enum(['draft', 'published', 'cancelled']).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      req.query,
    );

    let query = supabaseAdmin
      .from('events')
      .select('*, venue:venues(id,name,building,location,capacity)', { count: 'exact' })
      .order('date', { ascending: false })
      .range(q.offset, q.offset + q.limit - 1);

    if (req.user!.role !== 'admin') query = query.eq('organizer_id', req.user!.id);
    if (q.status) query = query.eq('status', q.status);

    const { data, error, count } = await query;
    if (error) fail(error);
    ok(res, { items: data ?? [], total: count ?? 0 });
  }),
);

eventsRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parse(eventCreate, req.body);
    const organizerId =
      req.user!.role === 'admin' && input.organizer_id ? input.organizer_id : req.user!.id;

    const { data, error } = await supabaseAdmin
      .from('events')
      .insert({
        ...input,
        organizer_id: organizerId,
        organizer_name: input.organizer_name ?? req.user!.name,
        organizer_contact: input.organizer_contact ?? req.user!.email,
        slug: await uniqueSlug(input.slug || input.title),
      })
      .select()
      .single();

    if (error) fail(error);
    await logActivity(req.user!.id, 'event', `created event ${data.title}`);
    ok(res, data, 201);
  }),
);

eventsRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);

    const [{ data: sessions, error: sError }, { data: expenses }, { data: tables }] = await Promise.all([
      supabaseAdmin.from('sessions').select('*').eq('event_id', event.id).order('date').order('start_time'),
      supabaseAdmin.from('expenses').select('*').eq('event_id', event.id).order('date', { ascending: false }),
      supabaseAdmin.from('seat_tables').select('*').eq('event_id', event.id).order('name'),
    ]);

    if (sError) fail(sError);
    ok(res, { ...event, sessions: sessions ?? [], expenses: expenses ?? [], tables: tables ?? [] });
  }),
);

eventsRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const patch = parse(eventPatch, req.body);

    const { data, error } = await supabaseAdmin
      .from('events')
      .update(patch)
      .eq('id', event.id)
      .select()
      .single();

    if (error) fail(error);
    await logActivity(req.user!.id, 'event', `updated event ${data.title}`);
    ok(res, data);
  }),
);

eventsRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const { error } = await supabaseAdmin.from('events').delete().eq('id', event.id);
    if (error) fail(error);
    await logActivity(req.user!.id, 'event', `deleted event ${event.title}`);
    ok(res, { deleted: true });
  }),
);

eventsRouter.post(
  '/:id/publish',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const next = event.status === 'published' ? 'draft' : 'published';

    const { data, error } = await supabaseAdmin
      .from('events')
      .update({ status: next })
      .eq('id', event.id)
      .select()
      .single();

    if (error) fail(error);
    await logActivity(req.user!.id, 'event', `${next === 'published' ? 'published' : 'unpublished'} ${event.title}`);
    ok(res, data);
  }),
);

/* ------------------------------------------------------------------- sessions */

const sessionSchema = z.object({
  title: z.string().trim().min(2).max(200),
  track: z.string().trim().max(80).default('Main'),
  venue_id: z.string().uuid(),
  date,
  start_time: time,
  end_time: time,
  speaker: z.string().trim().max(160).default(''),
  speaker_role: z.string().trim().max(160).nullable().optional(),
  description: z.string().max(3000).default(''),
  capacity: z.coerce.number().int().min(0).default(0),
  kind: z.enum(['keynote', 'talk', 'panel', 'workshop', 'break', 'performance', 'dining']).default('talk'),
});
const seatTableSchema = z.object({
  name: z.string().trim().min(1).max(32),
  seats: z.coerce.number().int().min(1).max(30),
  shape: z.enum(['round', 'long']),
  x: z.coerce.number().min(0).max(100),
  y: z.coerce.number().min(0).max(100),
});

eventsRouter.get(
  '/:id/tables',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const { data, error } = await supabaseAdmin.from('seat_tables').select('*').eq('event_id', event.id).order('name');
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

eventsRouter.post(
  '/:id/tables',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const input = parse(seatTableSchema, req.body);
    const { data, error } = await supabaseAdmin.from('seat_tables').insert({ ...input, event_id: event.id }).select().single();
    if (error) fail(error);
    await logActivity(req.user!.id, 'event', `added ${data.name} to the seating plan for ${event.title}`);
    ok(res, data, 201);
  }),
);

async function tableForStaff(eventId: string, tableId: string, user: Express.Request['user']) {
  const event = await eventForStaff(eventId, user!);
  const { data, error } = await supabaseAdmin.from('seat_tables').select('*').eq('id', tableId).eq('event_id', event.id).maybeSingle();
  if (error) fail(error);
  if (!data) throw new ApiError(404, 'Seating table not found.');
  return data;
}

eventsRouter.patch(
  '/:id/tables/:tableId',
  asyncHandler(async (req, res) => {
    const table = await tableForStaff(req.params.id, req.params.tableId, req.user);
    const input = parse(seatTableSchema.partial(), req.body);
    if (input.seats !== undefined) {
      const { count, error } = await supabaseAdmin
        .from('registrations')
        .select('id', { count: 'exact', head: true })
        .eq('table_id', table.id);
      if (error) fail(error);
      if (input.seats < (count ?? 0)) throw new ApiError(409, 'Table capacity cannot be lower than its current assignments.');
    }

    const { data, error } = await supabaseAdmin.from('seat_tables').update(input).eq('id', table.id).select().single();
    if (error) fail(error);
    ok(res, data);
  }),
);

eventsRouter.delete(
  '/:id/tables/:tableId',
  asyncHandler(async (req, res) => {
    const table = await tableForStaff(req.params.id, req.params.tableId, req.user);
    const { error } = await supabaseAdmin.from('seat_tables').delete().eq('id', table.id);
    if (error) fail(error);
    ok(res, { deleted: true });
  }),
);

eventsRouter.post(
  '/:id/seating/auto',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const [{ data: tables, error: tablesError }, { data: registrations, error: registrationsError }] = await Promise.all([
      supabaseAdmin.from('seat_tables').select('*').eq('event_id', event.id).order('name'),
      supabaseAdmin
        .from('registrations')
        .select('id,event_id,guest_id,status,rsvp,tier,table_id,guest:rsvp_guests(department)')
        .eq('event_id', event.id)
        .eq('status', 'approved'),
    ]);
    if (tablesError) fail(tablesError);
    if (registrationsError) fail(registrationsError);

    const confirmed = (registrations ?? []).filter((registration) => isConfirmed(registration));
    const waiting = confirmed
      .filter((registration) => !registration.table_id)
      .sort((a, b) => Number(b.tier === 'vip') - Number(a.tier === 'vip') || guestDepartment(a.guest).localeCompare(guestDepartment(b.guest)));
    const available = new Map((tables ?? []).map((table) => [
      table.id,
      table.seats - confirmed.filter((registration) => registration.table_id === table.id).length,
    ]));
    const departments = new Map((registrations ?? []).map((registration) => [registration.id, guestDepartment(registration.guest)]));
    const assignments: { registration_id: string; table_id: string }[] = [];

    for (const registration of waiting) {
      const department = guestDepartment(registration.guest);
      const mates = (tables ?? []).find((table) =>
        (available.get(table.id) ?? 0) > 0 &&
        confirmed.some((other) =>
          other.table_id === table.id && departments.get(other.id) === department,
        ) ||
        (available.get(table.id) ?? 0) > 0 &&
        assignments.some((assignment) =>
          assignment.table_id === table.id && departments.get(assignment.registration_id) === department,
        ),
      );
      const target = mates ?? (tables ?? []).find((table) => (available.get(table.id) ?? 0) > 0);
      if (!target) break;
      assignments.push({ registration_id: registration.id, table_id: target.id });
      available.set(target.id, (available.get(target.id) ?? 0) - 1);
      departments.set(registration.id, department);
    }

    const updates = await Promise.all(assignments.map(({ registration_id, table_id }) =>
      supabaseAdmin.from('registrations').update({ table_id }).eq('id', registration_id),
    ));
    const failed = updates.find((result) => result.error);
    if (failed?.error) fail(failed.error);
    if (assignments.length) await logActivity(req.user!.id, 'event', `auto-seated ${assignments.length} guests for ${event.title}`);
    ok(res, { assignments });
  }),
);

eventsRouter.post(
  '/:id/seating/clear',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const { data, error } = await supabaseAdmin
      .from('registrations')
      .update({ table_id: null })
      .eq('event_id', event.id)
      .not('table_id', 'is', null)
      .select('id');
    if (error) fail(error);
    const count = data?.length ?? 0;
    if (count) await logActivity(req.user!.id, 'event', `cleared the seating plan for ${event.title}`);
    ok(res, { cleared: count });
  }),
);

eventsRouter.get(
  '/:id/sessions',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const { data, error } = await supabaseAdmin
      .from('sessions')
      .select('*, venue:venues(id,name,level)')
      .eq('event_id', event.id)
      .order('date')
      .order('start_time');
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

eventsRouter.post(
  '/:id/sessions',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.id, req.user!);
    const input = parse(sessionSchema, req.body);

    const { data, error } = await supabaseAdmin
      .from('sessions')
      .insert({ ...input, event_id: event.id })
      .select()
      .single();

    if (error) fail(error);
    await logActivity(req.user!.id, 'event', `added session “${data.title}” to ${event.title}`);
    ok(res, data, 201);
  }),
);

eventsRouter.patch(
  '/sessions/:sessionId/headcount',
  asyncHandler(async (req, res) => {
    const session = await sessionForStaff(req.params.sessionId, req.user);
    const input = parse(
      z.object({ attended: z.coerce.number().int().min(0).max(session.capacity) }),
      req.body,
    );
    const { data, error } = await supabaseAdmin
      .from('sessions')
      .update({ attended: input.attended })
      .eq('id', session.id)
      .select('id,attended')
      .single();
    if (error) fail(error);
    await logActivity(req.user!.id, 'attendance', `updated the headcount for “${session.title}”`);
    ok(res, data);
  }),
);

async function sessionForStaff(sessionId: string, user: Express.Request['user']) {
  const { data: session, error } = await supabaseAdmin
    .from('sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle();
  if (error) fail(error);
  if (!session) throw new ApiError(404, 'Session not found.');
  await eventForStaff(session.event_id, user!);
  return session;
}

eventsRouter.patch(
  '/sessions/:sessionId',
  asyncHandler(async (req, res) => {
    const session = await sessionForStaff(req.params.sessionId, req.user);
    const patch = parse(sessionSchema.partial(), req.body);

    const { data, error } = await supabaseAdmin
      .from('sessions')
      .update(patch)
      .eq('id', session.id)
      .select()
      .single();

    if (error) fail(error);
    ok(res, data);
  }),
);

eventsRouter.delete(
  '/sessions/:sessionId',
  asyncHandler(async (req, res) => {
    const session = await sessionForStaff(req.params.sessionId, req.user);
    const { error } = await supabaseAdmin.from('sessions').delete().eq('id', session.id);
    if (error) fail(error);
    ok(res, { deleted: true });
  }),
);
