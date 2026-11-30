import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { eventForStaff, logActivity } from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';

export const tasksRouter = Router();
tasksRouter.use(authenticate, requireRole('admin', 'organizer'));

/* ----------------------------------------------------------------------- team */

tasksRouter.get(
  '/team',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabaseAdmin.from('team_members').select('*').order('name');
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

tasksRouter.post(
  '/team',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        role: z.string().trim().max(120).default(''),
        email: z.string().trim().email().optional(),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin.from('team_members').insert(input).select().single();
    if (error) fail(error);
    ok(res, data, 201);
  }),
);

/* ---------------------------------------------------------------------- tasks */

const taskSchema = z.object({
  title: z.string().trim().min(2).max(200),
  description: z.string().max(2000).nullable().optional(),
  assignee_id: z.string().uuid().nullable().optional(),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  status: z.enum(['todo', 'in_progress', 'completed']).default('todo'),
});

async function taskForStaff(id: string, user: Express.Request['user']) {
  const { data, error } = await supabaseAdmin.from('tasks').select('*').eq('id', id).maybeSingle();
  if (error) fail(error);
  if (!data) throw new ApiError(404, 'Task not found.');
  await eventForStaff(data.event_id, user!);
  return data;
}

tasksRouter.get(
  '/events/:eventId/tasks',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const { data, error } = await supabaseAdmin
      .from('tasks')
      .select('*, assignee:team_members(id,name,role,email)')
      .eq('event_id', event.id)
      .order('status')
      .order('deadline');
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

tasksRouter.post(
  '/events/:eventId/tasks',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const input = parse(taskSchema, req.body);

    const { data, error } = await supabaseAdmin
      .from('tasks')
      .insert({ ...input, event_id: event.id })
      .select()
      .single();
    if (error) fail(error);

    await logActivity(req.user!.id, 'task', `added task “${data.title}” to ${event.title}`);
    ok(res, data, 201);
  }),
);

tasksRouter.patch(
  '/tasks/:id',
  asyncHandler(async (req, res) => {
    const task = await taskForStaff(req.params.id, req.user);
    const input = parse(taskSchema.partial(), req.body);

    const { data, error } = await supabaseAdmin
      .from('tasks')
      .update(input)
      .eq('id', task.id)
      .select()
      .single();
    if (error) fail(error);
    ok(res, data);
  }),
);

tasksRouter.delete(
  '/tasks/:id',
  asyncHandler(async (req, res) => {
    const task = await taskForStaff(req.params.id, req.user);
    const { error } = await supabaseAdmin.from('tasks').delete().eq('id', task.id);
    if (error) fail(error);
    ok(res, { deleted: true });
  }),
);
