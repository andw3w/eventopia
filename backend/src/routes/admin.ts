import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase';
import { ApiError, asyncHandler, fail, ok, parse } from '../lib/http';
import { logActivity, notify } from '../lib/services';
import { authenticate, requireRole } from '../middleware/auth';

export const adminRouter = Router();
adminRouter.use(authenticate, requireRole('admin'));

type AdminAbility = 'moderate' | 'manageOrganizers' | 'settings' | 'access' | 'communicate';
const ADMIN_ABILITIES: Record<'owner' | 'moderator' | 'analyst', AdminAbility[]> = {
  owner: ['moderate', 'manageOrganizers', 'settings', 'access', 'communicate'],
  moderator: ['moderate', 'manageOrganizers', 'communicate'],
  analyst: [],
};
const requireAdminAbility = (ability: AdminAbility): RequestHandler => (req, _res, next) => {
  const level = req.user?.admin_level ?? 'owner';
  if (!ADMIN_ABILITIES[level].includes(ability)) return next(new ApiError(403, 'Your admin access level cannot perform this action.'));
  next();
};

/* ------------------------------------------------------------------- reports */

adminRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']).optional(),
      }),
      req.query,
    );

    let query = supabaseAdmin
      .from('content_reports')
      .select('*, event:events(id,title,slug), handler:users(id,name)')
      .order('created_at', { ascending: false });
    if (q.status) query = query.eq('status', q.status);

    const { data, error } = await query;
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

adminRouter.patch(
  '/reports/:id',
  requireAdminAbility('moderate'),
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']),
        resolution: z.string().max(2000).optional(),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('content_reports')
      .update({
        status: input.status,
        resolution: input.resolution ?? null,
        handled_by: req.user!.id,
        handled_at: new Date().toISOString(),
      })
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (error) fail(error);
    if (!data) throw new ApiError(404, 'Report not found.');

    await logActivity(req.user!.id, 'system', `moved a content report to ${input.status}`);
    ok(res, data);
  }),
);

adminRouter.patch(
  '/events/:id/status',
  requireAdminAbility('moderate'),
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        status: z.enum(['draft', 'published', 'cancelled']),
        reason: z.string().trim().min(1).max(1000),
      }),
      req.body,
    );
    const { data: event, error: findError } = await supabaseAdmin
      .from('events')
      .select('id,title,organizer_id')
      .eq('id', req.params.id)
      .maybeSingle();
    if (findError) fail(findError);
    if (!event) throw new ApiError(404, 'Event not found.');

    const { data, error } = await supabaseAdmin
      .from('events')
      .update({ status: input.status })
      .eq('id', event.id)
      .select()
      .single();
    if (error) fail(error);

    await notify(
      event.organizer_id,
      'system',
      input.status === 'published' ? 'Event restored' : input.status === 'draft' ? 'Event unpublished by an admin' : 'Event cancelled by an admin',
      `${event.title}: ${input.reason}`,
      `/organizer/events/${event.id}`,
    );
    await logActivity(req.user!.id, 'event', `${input.status === 'published' ? 'restored' : input.status === 'draft' ? 'unpublished' : 'cancelled'} ${event.title} — ${input.reason}`);
    ok(res, data);
  }),
);

/* -------------------------------------------------------------- announcements */

const announcementSchema = z.object({
  title: z.string().trim().min(3).max(160),
  body: z.string().max(5000).default(''),
  audience: z.enum(['all', 'organizers', 'admins']).default('all'),
  status: z.enum(['draft', 'scheduled', 'sent']).default('draft'),
  scheduled_for: z.string().datetime().nullable().optional(),
});

adminRouter.get(
  '/announcements',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabaseAdmin
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

adminRouter.post(
  '/announcements',
  requireAdminAbility('communicate'),
  asyncHandler(async (req, res) => {
    const input = parse(announcementSchema, req.body);
    const { data, error } = await supabaseAdmin
      .from('announcements')
      .insert({ ...input, created_by: req.user!.id })
      .select()
      .single();
    if (error) fail(error);
    ok(res, data, 201);
  }),
);

adminRouter.patch(
  '/announcements/:id',
  requireAdminAbility('communicate'),
  asyncHandler(async (req, res) => {
    const input = parse(announcementSchema.partial(), req.body);
    const { data, error } = await supabaseAdmin
      .from('announcements')
      .update(input)
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (error) fail(error);
    if (!data) throw new ApiError(404, 'Announcement not found.');
    ok(res, data);
  }),
);

adminRouter.delete(
  '/announcements/:id',
  requireAdminAbility('communicate'),
  asyncHandler(async (req, res) => {
    const { error } = await supabaseAdmin.from('announcements').delete().eq('id', req.params.id);
    if (error) fail(error);
    ok(res, { deleted: true });
  }),
);

adminRouter.post(
  '/announcements/:id/send',
  requireAdminAbility('communicate'),
  asyncHandler(async (req, res) => {
    const { data: announcement, error } = await supabaseAdmin
      .from('announcements')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) fail(error);
    if (!announcement) throw new ApiError(404, 'Announcement not found.');

    let recipients = supabaseAdmin.from('users').select('id');
    if (announcement.audience === 'organizers') recipients = recipients.eq('role', 'organizer');
    if (announcement.audience === 'admins') recipients = recipients.eq('role', 'admin');

    const { data: users, error: userError } = await recipients;
    if (userError) fail(userError);

    const rows = (users ?? []).map((u) => ({
      user_id: u.id,
      type: 'announcement',
      title: announcement.title,
      message: announcement.body.slice(0, 300),
      link: '/notifications',
    }));

    if (rows.length) {
      const { error: notifyError } = await supabaseAdmin.from('notifications').insert(rows);
      if (notifyError) fail(notifyError);
    }

    const { data, error: updateError } = await supabaseAdmin
      .from('announcements')
      .update({ status: 'sent', sent_at: new Date().toISOString() })
      .eq('id', announcement.id)
      .select()
      .single();
    if (updateError) fail(updateError);

    await logActivity(req.user!.id, 'system', `sent announcement “${announcement.title}”`);
    ok(res, { announcement: data, delivered: rows.length });
  }),
);

/* ------------------------------------------------------------------ templates */

adminRouter.get(
  '/templates',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabaseAdmin.from('message_templates').select('*').order('kind');
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

adminRouter.put(
  '/templates/:kind',
  requireAdminAbility('communicate'),
  asyncHandler(async (req, res) => {
    const kind = parse(
      z.enum([
        'application_received',
        'decision_approved',
        'decision_rejected',
        'invitation',
        'reminder',
        'link_resent',
        'rsvp_confirmed',
        'announcement',
      ]),
      req.params.kind,
    );

    const input = parse(
      z.object({
        name: z.string().trim().min(2).max(120),
        subject: z.string().trim().min(2).max(200),
        body: z.string().max(10000),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('message_templates')
      .upsert({ ...input, kind }, { onConflict: 'kind' })
      .select()
      .single();
    if (error) fail(error);
    ok(res, data);
  }),
);

/* -------------------------------------------------------------------- tickets */

adminRouter.get(
  '/tickets',
  asyncHandler(async (req, res) => {
    const q = parse(z.object({ status: z.enum(['open', 'pending', 'closed']).optional() }), req.query);
    let query = supabaseAdmin
      .from('support_tickets')
      .select('*')
      .order('created_at', { ascending: false });
    if (q.status) query = query.eq('status', q.status);

    const { data, error } = await query;
    if (error) fail(error);
    ok(res, data ?? []);
  }),
);

adminRouter.patch(
  '/tickets/:id',
  requireAdminAbility('moderate'),
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        status: z.enum(['open', 'pending', 'closed']).optional(),
        priority: z.enum(['low', 'normal', 'high']).optional(),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('support_tickets')
      .update(input)
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (error) fail(error);
    if (!data) throw new ApiError(404, 'Ticket not found.');
    ok(res, data);
  }),
);

adminRouter.post(
  '/tickets/:id/reply',
  requireAdminAbility('moderate'),
  asyncHandler(async (req, res) => {
    const input = parse(z.object({ body: z.string().trim().min(1).max(5000) }), req.body);

    const { data: ticket, error } = await supabaseAdmin
      .from('support_tickets')
      .select('*')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) fail(error);
    if (!ticket) throw new ApiError(404, 'Ticket not found.');

    const replies = [
      ...(Array.isArray(ticket.replies) ? ticket.replies : []),
      { by: req.user!.name, body: input.body, at: new Date().toISOString() },
    ];

    const { data, error: updateError } = await supabaseAdmin
      .from('support_tickets')
      .update({ replies, status: ticket.status === 'open' ? 'pending' : ticket.status })
      .eq('id', ticket.id)
      .select()
      .single();
    if (updateError) fail(updateError);
    ok(res, data);
  }),
);

/* ------------------------------------------------------------------- platform */

adminRouter.get(
  '/platform',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabaseAdmin
      .from('platform_settings')
      .select('*')
      .eq('id', 'platform')
      .maybeSingle();
    if (error) fail(error);
    ok(res, data);
  }),
);

adminRouter.patch(
  '/platform',
  requireAdminAbility('settings'),
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        hero_eyebrow: z.string().max(120).optional(),
        hero_subtitle: z.string().max(300).optional(),
        featured_event_ids: z.array(z.string().uuid()).optional(),
        disabled_categories: z
          .array(z.enum([
            'Conferences & Conventions',
            'Trade Shows & Exhibitions',
            'Workshops & Training',
            'Product Launches',
            'Team-Building & Appreciation Events',
            'Board, Shareholder & Networking Events',
          ]))
          .optional(),
        policies: z.record(z.unknown()).optional(),
        integrations: z.array(z.record(z.unknown())).optional(),
      }),
      req.body,
    );

    const { data, error } = await supabaseAdmin
      .from('platform_settings')
      .upsert({ id: 'platform', ...input }, { onConflict: 'id' })
      .select()
      .single();
    if (error) fail(error);

    await logActivity(req.user!.id, 'system', 'updated platform settings');
    ok(res, data);
  }),
);

/* ---------------------------------------------------------------------- users */

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        role: z.enum(['admin', 'organizer']).optional(),
        status: z.enum(['active', 'suspended']).optional(),
        q: z.string().trim().max(80).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      req.query,
    );

    let query = supabaseAdmin
      .from('users')
      .select(
        'id,name,email,role,department,job_title,status,admin_level,review,suspended_reason,joined_at,last_active_at',
        { count: 'exact' },
      )
      .order('joined_at', { ascending: false })
      .range(q.offset, q.offset + q.limit - 1);

    if (q.role) query = query.eq('role', q.role);
    if (q.status) query = query.eq('status', q.status);
    if (q.q) {
      const term = q.q
        .replace(/[%,()]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .join('%');
      if (term) query = query.or(`name.ilike.%${term}%,email.ilike.%${term}%`);
    }

    const { data, error, count } = await query;
    if (error) fail(error);
    ok(res, { items: data ?? [], total: count ?? 0 });
  }),
);

adminRouter.patch(
  '/users/:id',
  (req, _res, next) => {
    const ability = 'admin_level' in req.body || 'role' in req.body ? 'access' : 'manageOrganizers';
    requireAdminAbility(ability)(req, _res, next);
  },
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        status: z.enum(['active', 'suspended']).optional(),
        suspended_reason: z.string().max(500).nullable().optional(),
        role: z.enum(['admin', 'organizer']).optional(),
        admin_level: z.enum(['owner', 'moderator', 'analyst']).nullable().optional(),
        review: z.enum(['pending', 'approved', 'flagged']).nullable().optional(),
        department: z.string().max(160).optional(),
        job_title: z.string().max(160).nullable().optional(),
      }),
      req.body,
    );

    const update: Record<string, unknown> = { ...input };
    if (input.role && input.role !== 'admin') update.admin_level = null;
    if (input.role && input.role !== 'organizer') update.review = null;
    if (input.status === 'active') update.suspended_reason = null;

    if (input.admin_level !== undefined && input.admin_level !== 'owner') {
      const { count, error: countError } = await supabaseAdmin
        .from('users')
        .select('id', { count: 'exact', head: true })
        .eq('role', 'admin')
        .eq('admin_level', 'owner');
      if (countError) fail(countError);
      if ((count ?? 0) <= 1) {
        const { data: target, error: targetError } = await supabaseAdmin
          .from('users')
          .select('role,admin_level')
          .eq('id', req.params.id)
          .maybeSingle();
        if (targetError) fail(targetError);
        if (target?.role === 'admin' && target.admin_level === 'owner') {
          throw new ApiError(409, 'There must be at least one owner.');
        }
      }
    }

    const { data, error } = await supabaseAdmin
      .from('users')
      .update(update)
      .eq('id', req.params.id)
      .select()
      .maybeSingle();
    if (error) fail(error);
    if (!data) throw new ApiError(404, 'User not found.');

    if (input.review === 'approved') {
      await notify(data.id, 'system', 'Your organizer account is approved', 'You can now publish events on Eventopia.', '/organizer');
    }
    if (input.status === 'suspended') {
      await notify(data.id, 'system', 'Your account was suspended', input.suspended_reason ?? 'Contact the Eventopia administrator for details.', '/login');
    } else if (input.status === 'active') {
      await notify(data.id, 'system', 'Your account was reactivated', 'You can sign in to Eventopia again.', '/login');
    }
    await logActivity(req.user!.id, 'user', `updated account ${data.name}`);
    ok(res, data);
  }),
);

/* ---------------------------------------------------------------------- audit */

adminRouter.get(
  '/audit',
  asyncHandler(async (req, res) => {
    const q = parse(
      z.object({
        type: z.string().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(100),
        offset: z.coerce.number().int().min(0).default(0),
      }),
      req.query,
    );

    let query = supabaseAdmin
      .from('activities')
      .select('*, actor:users(id,name,email,role)', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(q.offset, q.offset + q.limit - 1);
    if (q.type) query = query.eq('type', q.type);

    const { data, error, count } = await query;
    if (error) fail(error);
    ok(res, { items: data ?? [], total: count ?? 0 });
  }),
);

/* ---------------------------------------------------------------------- stats */

adminRouter.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const [users, events, pending, reports, tickets] = await Promise.all([
      supabaseAdmin.from('users').select('id', { count: 'exact', head: true }),
      supabaseAdmin.from('events').select('id', { count: 'exact', head: true }),
      supabaseAdmin.from('registrations').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabaseAdmin.from('content_reports').select('id', { count: 'exact', head: true }).eq('status', 'open'),
      supabaseAdmin.from('support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    ]);

    ok(res, {
      users: users.count ?? 0,
      events: events.count ?? 0,
      pending_applications: pending.count ?? 0,
      open_reports: reports.count ?? 0,
      open_tickets: tickets.count ?? 0,
    });
  }),
);
