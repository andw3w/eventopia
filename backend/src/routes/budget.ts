import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { eventForStaff, logActivity } from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';

export const budgetRouter = Router();
budgetRouter.use(authenticate, requireRole('admin', 'organizer'));

const expenseSchema = z.object({
  category: z.enum(['Venue', 'Catering', 'Production/AV', 'Speakers', 'Marketing']),
  description: z.string().max(1000).default(''),
  estimated: z.coerce.number().min(0).default(0),
  amount: z.coerce.number().min(0).default(0),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  vendor: z.string().max(160).nullable().optional(),
  receipt: z.string().nullable().optional(),
});

async function expenseForStaff(id: string, user: Express.Request['user']) {
  const { data, error } = await supabaseAdmin.from('expenses').select('*').eq('id', id).maybeSingle();
  if (error) fail(error);
  if (!data) throw new ApiError(404, 'Expense not found.');
  await eventForStaff(data.event_id, user!);
  return data;
}

budgetRouter.get(
  '/events/:eventId/expenses',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const { data, error } = await supabaseAdmin
      .from('expenses')
      .select('*')
      .eq('event_id', event.id)
      .order('date', { ascending: false });
    if (error) fail(error);

    const spent = (data ?? []).reduce((sum, e) => sum + Number(e.amount), 0);
    ok(res, { items: data ?? [], budget: event.budget, spent, remaining: event.budget - spent });
  }),
);

budgetRouter.post(
  '/events/:eventId/expenses',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const input = parse(expenseSchema, req.body);

    const { data, error } = await supabaseAdmin
      .from('expenses')
      .insert({ ...input, event_id: event.id })
      .select()
      .single();
    if (error) fail(error);

    await logActivity(req.user!.id, 'budget', `added a ${input.category} expense to ${event.title}`);
    ok(res, data, 201);
  }),
);

budgetRouter.patch(
  '/expenses/:id',
  asyncHandler(async (req, res) => {
    const expense = await expenseForStaff(req.params.id, req.user);
    const input = parse(expenseSchema.partial(), req.body);

    const { data, error } = await supabaseAdmin
      .from('expenses')
      .update(input)
      .eq('id', expense.id)
      .select()
      .single();
    if (error) fail(error);
    ok(res, data);
  }),
);

budgetRouter.delete(
  '/expenses/:id',
  asyncHandler(async (req, res) => {
    const expense = await expenseForStaff(req.params.id, req.user);
    const { error } = await supabaseAdmin.from('expenses').delete().eq('id', expense.id);
    if (error) fail(error);
    ok(res, { deleted: true });
  }),
);

budgetRouter.patch(
  '/events/:eventId/budget',
  asyncHandler(async (req, res) => {
    const event = await eventForStaff(req.params.eventId, req.user!);
    const input = parse(
      z.object({
        budget: z.coerce.number().min(0),
        budget_plan: z.record(z.coerce.number()).optional(),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('events')
      .update(input)
      .eq('id', event.id)
      .select()
      .single();
    if (error) fail(error);

    await logActivity(req.user!.id, 'budget', `set the budget for ${event.title}`);
    ok(res, data);
  }),
);
