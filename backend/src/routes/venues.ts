import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { eventForStaff, logActivity, notify } from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';

export const venuesRouter = Router();
venuesRouter.use(authenticate, requireRole('admin', 'organizer'));

const venueSchema = z.object({
  name: z.string().trim().min(2).max(120),
  building: z.string().trim().max(120).default(''),
  location: z.string().trim().max(160).default(''),
  type: z.enum(['Hall', 'Pavilion', 'Mezzanine', 'Atrium']).default('Hall'),
  capacity: z.coerce.number().int().min(0).default(0),
  facilities: z.array(z.string()).default([]),
  description: z.string().max(2000).default(''),
  hourly_rate: z.coerce.number().min(0).default(0),
  status: z.enum(['available', 'maintenance']).default('available'),
  hue: z.coerce.number().int().default(0),
  partner: z.boolean().default(false),
  plan: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable().optional(),
  seating: z.enum(['Theatre', 'Banquet', 'Cabaret', 'Gallery standing']).nullable().optional(),
  level: z.string().max(40).nullable().optional(),
});

venuesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabaseAdmin.from('venues').select('*').order('name');
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

venuesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parse(venueSchema, req.body);
    const { data, error } = await supabaseAdmin.from('venues').insert(input).select().single();
    if (error) fail(error);
    await logActivity(req.user!.id, 'venue', `added venue ${data.name}`);
    ok(res, data, 201);
  }),
);

venuesRouter.patch(
  '/:id',
  asyncHandler(async (req, res) => {
    const input = parse(venueSchema.partial(), req.body);
    const { data, error } = await supabaseAdmin
      .from('venues')
      .update(input)
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (error) fail(error);
    if (!data) throw new ApiError(404, 'Venue not found.');
    await logActivity(req.user!.id, 'venue', `updated venue ${data.name}`);
    ok(res, data);
  }),
);

venuesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const { data: venue } = await supabaseAdmin
      .from('venues')
      .select('id,name')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!venue) throw new ApiError(404, 'Venue not found.');

    const { error } = await supabaseAdmin.from('venues').delete().eq('id', venue.id);
    if (error?.code === '23503') {
      throw new ApiError(409, 'This venue is used by an event and cannot be deleted.');
    }
    if (error) fail(error);

    await logActivity(req.user!.id, 'venue', `removed venue ${venue.name}`);
    ok(res, { deleted: true });
  }),
);

/* --------------------------------------------------------------- reservations */

const reservationSchema = z.object({
  venue_id: z.string().uuid(),
  event_id: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  attendees: z.coerce.number().int().min(0).default(0),
  notes: z.string().max(2000).optional(),
});

const overlap = (aStart: string, aEnd: string, bStart: string, bEnd: string) =>
  aStart < bEnd && bStart < aEnd;

venuesRouter.get(
  '/reservations/list',
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
        venue_id: z.string().uuid().optional(),
      }),
      req.query,
    );

    let query = supabaseAdmin
      .from('reservations')
      .select('*, venue:venues(id,name,building), event:events(id,title)')
      .order('date', { ascending: true })
      .order('start_time');

    if (req.user!.role !== 'admin') query = query.eq('requested_by', req.user!.id);
    if (q.status) query = query.eq('status', q.status);
    if (q.venue_id) query = query.eq('venue_id', q.venue_id);

    const { data, error } = await query;
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

venuesRouter.post(
  '/reservations',
  asyncHandler(async (req, res) => {
    const input = parse(reservationSchema, req.body);

    if (input.event_id) await eventForStaff(input.event_id, req.user!);

    const { data: sameDay, error } = await supabaseAdmin
      .from('reservations')
      .select('id,event_id,title,start_time,end_time,status')
      .eq('venue_id', input.venue_id)
      .eq('date', input.date)
      .in('status', ['pending', 'approved']);
    if (error) fail(error);

    const conflicts = (sameDay ?? []).filter(
      (r) =>
        (!input.event_id || r.event_id !== input.event_id) &&
        overlap(input.start_time, input.end_time, r.start_time, r.end_time),
    );

    const notes = conflicts.length
      ? `${input.notes ? `${input.notes} · ` : ''}Conflicts with: ${conflicts.map((c) => c.title).join(', ')}`
      : input.notes;

    const { data, error: insertError } = await supabaseAdmin
      .from('reservations')
      .insert({ ...input, notes, requested_by: req.user!.id, status: 'pending' })
      .select('*, venue:venues(id,name)')
      .single();
    if (insertError) fail(insertError);

    const { data: admins } = await supabaseAdmin.from('users').select('id').eq('role', 'admin');
    await Promise.all(
      (admins ?? []).map((admin) =>
        notify(
          admin.id,
          conflicts.length ? 'system' : 'venue',
          conflicts.length ? 'Reservation conflict detected' : 'New reservation request',
          `${input.title} · ${data.venue?.name ?? 'Venue'} · ${input.date}`,
          '/admin/bookings',
        ),
      ),
    );

    await logActivity(req.user!.id, 'venue', `requested a reservation for ${input.title}`);
    ok(res, { reservation: data, conflicts }, 201);
  }),
);

venuesRouter.patch(
  '/reservations/:id/status',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled']) }),
      req.body,
    );

    const { data: reservation, error: findError } = await supabaseAdmin
      .from('reservations')
      .select('id,requested_by')
      .eq('id', req.params.id)
      .maybeSingle();
    if (findError) fail(findError);
    if (!reservation) throw new ApiError(404, 'Reservation not found.');
    if (req.user!.role !== 'admin' && (reservation.requested_by !== req.user!.id || input.status !== 'cancelled')) {
      throw new ApiError(403, 'You may only cancel your own reservation.');
    }

    const { data, error } = await supabaseAdmin
      .from('reservations')
      .update({ status: input.status })
      .eq('id', req.params.id)
      .select('*, venue:venues(id,name)')
      .maybeSingle();
    if (error) fail(error);
    if (!data) throw new ApiError(404, 'Reservation not found.');

    if (data.requested_by) {
      await notify(
        data.requested_by,
        'venue',
        `Reservation ${input.status}`,
        `Your booking for ${data.venue?.name ?? 'a venue'} was ${input.status}.`,
        '/organizer/venues',
      );
    }
    await logActivity(req.user!.id, 'venue', `set a reservation to ${input.status}`);
    ok(res, data);
  }),
);
