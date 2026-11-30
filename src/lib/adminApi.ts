import { z } from 'zod';
import type {
  Activity, Announcement, AdminLevel, CampusEvent, ContentReport, MessageTemplate,
  PlatformSettings, SupportTicket, User,
} from '@/types';
import { backendRequest } from '@/lib/backend';

const categorySchema = z.enum([
  'Conferences & Conventions',
  'Trade Shows & Exhibitions',
  'Workshops & Training',
  'Product Launches',
  'Team-Building & Appreciation Events',
  'Board, Shareholder & Networking Events',
]);

const userRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(['admin', 'organizer', 'participant']),
  department: z.string().nullable().optional(),
  job_title: z.string().nullable().optional(),
  status: z.enum(['active', 'suspended']),
  admin_level: z.enum(['owner', 'moderator', 'analyst']).nullable().optional(),
  review: z.enum(['pending', 'approved', 'flagged']).nullable().optional(),
  suspended_reason: z.string().nullable().optional(),
  joined_at: z.string(),
  last_active_at: z.string(),
});

const reportRowSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  reason: z.enum(['misleading', 'inappropriate', 'spam', 'safety', 'other']),
  details: z.string(),
  reporter_email: z.string().nullable().optional(),
  created_at: z.string(),
  status: z.enum(['open', 'reviewing', 'resolved', 'dismissed']),
  resolution: z.string().nullable().optional(),
  handled_by: z.string().nullable().optional(),
  handled_at: z.string().nullable().optional(),
});

const announcementRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  audience: z.enum(['all', 'organizers', 'admins']),
  status: z.enum(['draft', 'scheduled', 'sent']),
  scheduled_for: z.string().nullable().optional(),
  sent_at: z.string().nullable().optional(),
  created_by: z.string(),
  created_at: z.string(),
});

const templateRowSchema = z.object({
  id: z.string().optional(),
  kind: z.enum([
    'application_received', 'decision_approved', 'decision_rejected', 'invitation', 'reminder',
    'link_resent', 'rsvp_confirmed', 'announcement',
  ]),
  name: z.string(),
  subject: z.string(),
  body: z.string(),
  updated_at: z.string().optional(),
});

const ticketRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(['organizer', 'guest']),
  subject: z.string(),
  body: z.string(),
  status: z.enum(['open', 'pending', 'closed']),
  priority: z.enum(['low', 'normal', 'high']),
  created_at: z.string(),
  replies: z.array(z.object({ by: z.string(), body: z.string(), at: z.string() })).default([]),
});

const platformRowSchema = z.object({
  id: z.literal('platform'),
  hero_eyebrow: z.string().default(''),
  hero_subtitle: z.string().default(''),
  featured_event_ids: z.array(z.string()).default([]),
  disabled_categories: z.array(categorySchema).default([]),
  policies: z.object({
    requireOrganizerReview: z.boolean().default(true),
    maxCapacity: z.coerce.number().default(1000),
    allowInviteOnly: z.boolean().default(true),
    reportAutoHide: z.coerce.number().default(0),
    guestDataRetentionDays: z.coerce.number().default(365),
  }).default({}),
  integrations: z.array(z.object({
    id: z.string(), name: z.string(), description: z.string(), enabled: z.boolean(),
  })).default([]),
  updated_at: z.string().optional(),
});

const activityRowSchema = z.object({
  id: z.string(),
  actor_id: z.string().nullable(),
  type: z.enum(['event', 'registration', 'attendance', 'user', 'venue', 'budget', 'task', 'evaluation', 'certificate', 'system']),
  message: z.string(),
  created_at: z.string(),
  actor: z.object({ id: z.string(), name: z.string(), email: z.string(), role: z.enum(['admin', 'organizer', 'participant']) }).nullable().optional(),
});

const eventRowSchema = z.object({
  id: z.string(),
  status: z.enum(['draft', 'published', 'cancelled']),
});

const failed = (error: unknown): null => {
  if (import.meta.env.DEV) console.warn('[adminApi] Request failed.', error);
  return null;
};

const toUser = (row: z.infer<typeof userRowSchema>): User => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  department: row.department ?? '',
  jobTitle: row.job_title ?? undefined,
  status: row.status,
  adminLevel: row.admin_level ?? undefined,
  review: row.review ?? undefined,
  suspendedReason: row.suspended_reason ?? undefined,
  joinedAt: row.joined_at,
  lastActiveAt: row.last_active_at,
});

const toReport = (row: z.infer<typeof reportRowSchema>): ContentReport => ({
  id: row.id,
  eventId: row.event_id,
  reason: row.reason,
  details: row.details,
  reporterEmail: row.reporter_email ?? undefined,
  createdAt: row.created_at,
  status: row.status,
  resolution: row.resolution ?? undefined,
  handledBy: row.handled_by ?? undefined,
  handledAt: row.handled_at ?? undefined,
});

const toAnnouncement = (row: z.infer<typeof announcementRowSchema>): Announcement => ({
  id: row.id,
  title: row.title,
  body: row.body,
  audience: row.audience,
  status: row.status,
  scheduledFor: row.scheduled_for ?? undefined,
  sentAt: row.sent_at ?? undefined,
  createdBy: row.created_by,
  createdAt: row.created_at,
});

const toTemplate = (row: z.infer<typeof templateRowSchema>): MessageTemplate => ({
  id: row.kind,
  kind: row.kind,
  name: row.name,
  subject: row.subject,
  body: row.body,
  updatedAt: row.updated_at ?? new Date(0).toISOString(),
});

const toTicket = (row: z.infer<typeof ticketRowSchema>): SupportTicket => ({
  id: row.id,
  name: row.name,
  email: row.email,
  role: row.role,
  subject: row.subject,
  body: row.body,
  status: row.status,
  priority: row.priority,
  createdAt: row.created_at,
  replies: row.replies,
});

const toPlatform = (row: z.infer<typeof platformRowSchema>): PlatformSettings => ({
  id: 'platform',
  heroEyebrow: row.hero_eyebrow,
  heroSubtitle: row.hero_subtitle,
  featuredEventIds: row.featured_event_ids,
  disabledCategories: row.disabled_categories,
  policies: row.policies,
  integrations: row.integrations,
  updatedAt: row.updated_at ?? new Date(0).toISOString(),
});

export async function loadAdminUsers(): Promise<User[] | null> {
  try {
    const pageSchema = z.object({ items: z.array(userRowSchema) }).passthrough();
    const users: User[] = [];
    for (let offset = 0; ; offset += 200) {
      const page = await backendRequest(`/api/admin/users?limit=200&offset=${offset}`, pageSchema);
      users.push(...page.items.map(toUser));
      if (page.items.length < 200) break;
    }
    return users;
  } catch (error) {
    return failed(error);
  }
}

export async function updateAdminUser(
  id: string,
  patch: { status?: User['status']; suspended_reason?: string | null; review?: User['review']; admin_level?: AdminLevel | null; role?: 'admin' | 'organizer'; department?: string; job_title?: string | null },
): Promise<User | null> {
  try {
    const row = await backendRequest(`/api/admin/users/${encodeURIComponent(id)}`, userRowSchema, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return toUser(row);
  } catch (error) {
    return failed(error);
  }
}

export async function loadAdminReports(): Promise<ContentReport[] | null> {
  try {
    return (await backendRequest('/api/admin/reports', z.array(reportRowSchema))).map(toReport);
  } catch (error) {
    return failed(error);
  }
}

export async function updateAdminReport(
  id: string,
  status: ContentReport['status'],
  resolution?: string,
): Promise<ContentReport | null> {
  try {
    const row = await backendRequest(`/api/admin/reports/${encodeURIComponent(id)}`, reportRowSchema, {
      method: 'PATCH',
      body: JSON.stringify({ status, resolution }),
    });
    return toReport(row);
  } catch (error) {
    return failed(error);
  }
}

export async function setAdminEventStatus(
  id: string,
  status: CampusEvent['status'],
  reason: string,
): Promise<boolean | null> {
  try {
    await backendRequest(`/api/admin/events/${encodeURIComponent(id)}/status`, z.object({ id: z.string(), status: z.enum(['draft', 'published', 'cancelled']) }), {
      method: 'PATCH',
      body: JSON.stringify({ status, reason }),
    });
    return true;
  } catch (error) {
    return failed(error);
  }
}

export async function setAdminEventFeatured(id: string, featured: boolean): Promise<boolean | null> {
  try {
    await backendRequest(`/api/events/${encodeURIComponent(id)}`, z.object({ id: z.string() }).passthrough(), {
      method: 'PATCH',
      body: JSON.stringify({ featured }),
    });
    return true;
  } catch (error) {
    return failed(error);
  }
}

export async function loadAdminAnnouncements(): Promise<Announcement[] | null> {
  try {
    return (await backendRequest('/api/admin/announcements', z.array(announcementRowSchema))).map(toAnnouncement);
  } catch (error) {
    return failed(error);
  }
}

export async function saveAdminAnnouncement(input: {
  id?: string;
  title: string;
  body: string;
  audience: Announcement['audience'];
  status: Announcement['status'];
}): Promise<Announcement | null> {
  try {
    const { id, ...body } = input;
    const row = await backendRequest(id ? `/api/admin/announcements/${encodeURIComponent(id)}` : '/api/admin/announcements', announcementRowSchema, {
      method: id ? 'PATCH' : 'POST',
      body: JSON.stringify(body),
    });
    return toAnnouncement(row);
  } catch (error) {
    return failed(error);
  }
}

export async function sendAdminAnnouncement(id: string): Promise<{ announcement: Announcement; delivered: number } | null> {
  try {
    const result = await backendRequest(`/api/admin/announcements/${encodeURIComponent(id)}/send`, z.object({
      announcement: announcementRowSchema,
      delivered: z.number(),
    }), { method: 'POST' });
    return { announcement: toAnnouncement(result.announcement), delivered: result.delivered };
  } catch (error) {
    return failed(error);
  }
}

export async function deleteAdminAnnouncement(id: string): Promise<boolean | null> {
  try {
    const result = await backendRequest(`/api/admin/announcements/${encodeURIComponent(id)}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
    return result.deleted;
  } catch (error) {
    return failed(error);
  }
}

export async function loadAdminTemplates(): Promise<MessageTemplate[] | null> {
  try {
    return (await backendRequest('/api/admin/templates', z.array(templateRowSchema))).map(toTemplate);
  } catch (error) {
    return failed(error);
  }
}

export async function saveAdminTemplate(template: MessageTemplate): Promise<MessageTemplate | null> {
  try {
    const row = await backendRequest(`/api/admin/templates/${encodeURIComponent(template.kind)}`, templateRowSchema, {
      method: 'PUT',
      body: JSON.stringify({ name: template.name, subject: template.subject, body: template.body }),
    });
    return toTemplate(row);
  } catch (error) {
    return failed(error);
  }
}

export async function loadAdminTickets(): Promise<SupportTicket[] | null> {
  try {
    return (await backendRequest('/api/admin/tickets', z.array(ticketRowSchema))).map(toTicket);
  } catch (error) {
    return failed(error);
  }
}

export async function updateAdminTicket(id: string, patch: { status?: SupportTicket['status']; priority?: SupportTicket['priority'] }): Promise<SupportTicket | null> {
  try {
    return toTicket(await backendRequest(`/api/admin/tickets/${encodeURIComponent(id)}`, ticketRowSchema, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }));
  } catch (error) {
    return failed(error);
  }
}

export async function replyAdminTicket(id: string, body: string): Promise<SupportTicket | null> {
  try {
    return toTicket(await backendRequest(`/api/admin/tickets/${encodeURIComponent(id)}/reply`, ticketRowSchema, {
      method: 'POST',
      body: JSON.stringify({ body }),
    }));
  } catch (error) {
    return failed(error);
  }
}

export async function loadAdminPlatform(): Promise<PlatformSettings | null> {
  try {
    const row = await backendRequest('/api/admin/platform', platformRowSchema.nullable());
    return row ? toPlatform(row) : null;
  } catch (error) {
    return failed(error);
  }
}

export async function saveAdminPlatform(platform: PlatformSettings): Promise<PlatformSettings | null> {
  try {
    const row = await backendRequest('/api/admin/platform', platformRowSchema, {
      method: 'PATCH',
      body: JSON.stringify({
        hero_eyebrow: platform.heroEyebrow,
        hero_subtitle: platform.heroSubtitle,
        featured_event_ids: platform.featuredEventIds,
        disabled_categories: platform.disabledCategories,
        policies: platform.policies,
        integrations: platform.integrations,
      }),
    });
    return toPlatform(row);
  } catch (error) {
    return failed(error);
  }
}

export async function loadAdminAudit(): Promise<{ activities: Activity[]; actors: User[] } | null> {
  try {
    const data = await backendRequest('/api/admin/audit?limit=200', z.object({ items: z.array(activityRowSchema) }).passthrough());
    const actors = new Map<string, User>();
    const activities = data.items.map((row): Activity => {
      if (row.actor) actors.set(row.actor.id, {
        id: row.actor.id, name: row.actor.name, email: row.actor.email, role: row.actor.role,
        department: '', status: 'active', joinedAt: row.created_at, lastActiveAt: row.created_at,
      });
      return { id: row.id, actorId: row.actor_id ?? '', type: row.type, message: row.message, createdAt: row.created_at };
    });
    return { activities, actors: [...actors.values()] };
  } catch (error) {
    return failed(error);
  }
}

export async function setAdminLevel(id: string, admin_level: AdminLevel): Promise<User | null> {
  return updateAdminUser(id, { admin_level });
}

export async function getAdminStats(): Promise<{ users: number; events: number; pending_applications: number; open_reports: number; open_tickets: number } | null> {
  try {
    return await backendRequest('/api/admin/stats', z.object({
      users: z.number(), events: z.number(), pending_applications: z.number(), open_reports: z.number(), open_tickets: z.number(),
    }));
  } catch (error) {
    return failed(error);
  }
}

