import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { eventForStaff, logActivity } from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';

export const evaluationsRouter = Router();
const staffOnly = [authenticate, requireRole('admin', 'organizer')];

const question = z.object({
  id: z.string().min(1),
  type: z.enum(['rating', 'choice', 'text']),
  label: z.string().trim().min(2).max(300),
  options: z.array(z.string()).optional(),
  required: z.boolean().default(false),
});

const formSchema = z.object({
  title: z.string().trim().min(2).max(160),
  intro: z.string().max(2000).default(''),
  questions: z.array(question).max(50).default([]),
  published: z.boolean().default(false),
});

/* ----------------------------------------------------------------- staff forms */

evaluationsRouter.get(
  '/events/:eventId/forms',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const { data, error } = await supabaseAdmin
      .from('evaluation_forms')
      .select('*')
      .eq('event_id', event.id)
      .order('created_at', { ascending: false });
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

evaluationsRouter.post(
  '/events/:eventId/forms',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const input = parse(formSchema, req.body);

    const { data, error } = await supabaseAdmin
      .from('evaluation_forms')
      .insert({ ...input, event_id: event.id })
      .select()
      .single();
    if (error) fail(error);

    await logActivity(req.user!.id, 'evaluation', `created an evaluation form for ${event.title}`);
    ok(res, data, 201);
  }),
);

evaluationsRouter.patch(
  '/forms/:id',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const { data: form, error: findError } = await supabaseAdmin
      .from('evaluation_forms')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (findError) fail(findError);
    if (!form) throw new ApiError(404, 'Evaluation form not found.');
    await eventForStaff(form.event_id, req.user!);

    const input = parse(formSchema.partial(), req.body);
    const { data, error } = await supabaseAdmin
      .from('evaluation_forms')
      .update(input)
      .eq('id', form.id)
      .select()
      .single();
    if (error) fail(error);
    ok(res, data);
  }),
);

evaluationsRouter.delete(
  '/forms/:id',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const { data: form } = await supabaseAdmin
      .from('evaluation_forms')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!form) throw new ApiError(404, 'Evaluation form not found.');
    await eventForStaff(form.event_id, req.user!);

    const { error } = await supabaseAdmin.from('evaluation_forms').delete().eq('id', form.id);
    if (error) fail(error);
    ok(res, { deleted: true });
  }),
);

evaluationsRouter.get(
  '/events/:eventId/responses',
  ...staffOnly,
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const { data, error } = await supabaseAdmin
      .from('evaluation_responses')
      .select('*, form:evaluation_forms(id,title), guest:rsvp_guests(id,name,email)')
      .eq('event_id', event.id)
      .order('submitted_at', { ascending: false });
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

/* ------------------------------------------------------------ guest submission */

evaluationsRouter.post(
  '/forms/:id/responses',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        reference: z.string().trim().min(4).max(20),
        answers: z.record(z.union([z.string(), z.number()])),
      }),
      req.body,
    );

    const { data: form, error: formError } = await supabaseAdmin
      .from('evaluation_forms')
      .select('*')
      .eq('id', req.params.id)
      .eq('published', true)
      .maybeSingle();
    if (formError) fail(formError);
    if (!form) throw new ApiError(404, 'Evaluation form not found or not published.');

    const { data: registration, error: regError } = await supabaseAdmin
      .from('registrations')
      .select('*')
      .eq('event_id', form.event_id)
      .eq('reference', input.reference.toUpperCase())
      .maybeSingle();
    if (regError) fail(regError);
    if (!registration) throw new ApiError(404, 'No registration matches that reference.');
    if (registration.status !== 'approved') {
      throw new ApiError(403, 'Only approved guests can submit an evaluation.');
    }

    const { data, error } = await supabaseAdmin
      .from('evaluation_responses')
      .insert({
        form_id: form.id,
        event_id: form.event_id,
        guest_id: registration.guest_id,
        answers: input.answers,
      })
      .select()
      .single();

    if (error?.code === '23505') throw new ApiError(409, 'You have already submitted this evaluation.');
    if (error) fail(error);
    ok(res, data, 201);
  }),
);
