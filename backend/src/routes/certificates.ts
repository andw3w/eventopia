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
