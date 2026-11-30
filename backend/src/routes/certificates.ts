import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { asyncHandler, fail, ok, parse } from '../lib/http';
import { eventForStaff, logActivity, notifyGuest } from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';

export const certificatesRouter = Router();
certificatesRouter.use(authenticate, requireRole('admin', 'organizer'));

const templateSchema = z.object({
  title: z.string().max(160).default('Certificate of Attendance'),
  subtitle: z.string().max(300).default(''),
  body: z.string().max(2000).default(''),
  signatory1: z.string().max(120).default(''),
  signatory1_title: z.string().max(120).default(''),
  signatory2: z.string().max(120).default(''),
  signatory2_title: z.string().max(120).default(''),
  style: z.enum(['classic', 'modern', 'minimal']).default('classic'),
  require_evaluation: z.boolean().default(false),
});

certificatesRouter.get(
  '/events/:eventId/certificate-template',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const { data, error } = await supabaseAdmin
      .from('certificate_templates')
      .select('*')
      .eq('event_id', event.id)
      .maybeSingle();
    if (error) fail(error);
    ok(res, data);
  }),
);

certificatesRouter.put(
  '/events/:eventId/certificate-template',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const input = parse(templateSchema, req.body);

    const { data, error } = await supabaseAdmin
      .from('certificate_templates')
      .upsert({ ...input, event_id: event.id }, { onConflict: 'event_id' })
      .select()
      .single();
    if (error) fail(error);

    await logActivity(req.user!.id, 'certificate', `saved the certificate template for ${event.title}`);
    ok(res, data);
  }),
);

certificatesRouter.get(
  '/certificates/verify/:code',
  asyncHandler(async (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    let offset = 0;
    let match: { id: string; event_id: string; guest_id: string; checked_in_at: string } | null = null;
    while (!match) {
      const { data, error } = await supabaseAdmin
        .from('registrations')
        .select('id,event_id,guest_id,checked_in_at')
        .eq('status', 'approved')
        .not('checked_in_at', 'is', null)
        .range(offset, offset + 999);
      if (error) fail(error);
      const rows = data ?? [];
      match = rows.find((row) => {
        let hash = 0;
        for (const character of row.id + row.event_id) hash = (hash * 33 + character.charCodeAt(0)) >>> 0;
        return `CERT-${hash.toString(36).toUpperCase().padStart(7, '0').slice(0, 7)}` === code;
      }) ?? null;
      if (rows.length < 1000) break;
      offset += rows.length;
    }

    if (!match) return ok(res, { valid: false });
    const [{ data: guest, error: guestError }, { data: event, error: eventError }] = await Promise.all([
      supabaseAdmin.from('rsvp_guests').select('name').eq('id', match.guest_id).maybeSingle(),
      supabaseAdmin.from('events').select('title,date').eq('id', match.event_id).maybeSingle(),
    ]);
    if (guestError) fail(guestError);
    if (eventError) fail(eventError);
    ok(res, {
      valid: Boolean(guest && event),
      guest: guest ? { name: guest.name } : null,
      event: event ? { title: event.title, date: event.date } : null,
      checked_in_at: match.checked_in_at,
    });
  }),
);

certificatesRouter.post(
  '/events/:eventId/certificates/notify',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);

    const { data: template } = await supabaseAdmin
      .from('certificate_templates')
      .select('require_evaluation')
      .eq('event_id', event.id)
      .maybeSingle();

    const { data: attendees, error } = await supabaseAdmin
      .from('registrations')
      .select('id,guest_id')
      .eq('event_id', event.id)
      .eq('status', 'approved')
      .not('checked_in_at', 'is', null);
    if (error) fail(error);

    let eligible = attendees ?? [];

    if (template?.require_evaluation) {
      const { data: responses } = await supabaseAdmin
        .from('evaluation_responses')
        .select('guest_id')
        .eq('event_id', event.id);
      const answered = new Set((responses ?? []).map((r) => r.guest_id));
      eligible = eligible.filter((r) => answered.has(r.guest_id));
    }

    await Promise.all(
      eligible.map((r) =>
        notifyGuest(
          r.guest_id,
          'certificate',
          'Your certificate is ready',
          `Your certificate for “${event.title}” is available to download.`,
          '/guest/hub',
        ),
      ),
    );

    await logActivity(req.user!.id, 'certificate', `notified ${eligible.length} guests about certificates`);
    ok(res, { notified: eligible.length });
  }),
);
