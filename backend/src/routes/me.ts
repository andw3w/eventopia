import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { asyncHandler, fail, ok, parse } from '../lib/http';
import { authenticate } from '../middleware/auth';

export const meRouter = Router();
meRouter.use(authenticate);

meRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const { count: unread } = await supabaseAdmin
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', req.user!.id)
      .eq('read', false);

    ok(res, { ...req.user, unread_notifications: unread ?? 0 });
  }),
);

meRouter.patch(
  '/',
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        name: z.string().trim().min(2).max(120).optional(),
        department: z.string().trim().max(160).optional(),
        job_title: z.string().trim().max(160).nullable().optional(),
        phone: z.string().trim().max(40).nullable().optional(),
        bio: z.string().max(2000).nullable().optional(),
        avatar: z.string().nullable().optional(),
        interests: z.array(z.enum(['Design', 'Sustainability', 'AI & Tech', 'Executive'])).optional(),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('users')
      .update({ ...input, last_active_at: new Date().toISOString() })
      .eq('id', req.user!.id)
      .select()
      .single();
    if (error) fail(error);
    ok(res, data);
  }),
);
