import type {
  Announcement, CampusEvent, ContentReport, Invitation, MessageTemplate, OutboxMessage, PlatformSettings, Registration, SeatTable, SupportTicket, User,
} from '@/types';
import { DEFAULT_TEMPLATES, renderTemplate, absLink } from '@/lib/mail';
import { invitationExpiry } from '@/lib/invitations';
import { randomToken } from '@/lib/crypto';
import { sha256HexSync } from '@/lib/sha256';
import { fmtDate, fmtTime } from '@/lib/utils';

export interface V6Extras {
  tables: SeatTable[];
  reports: ContentReport[];
  announcements: Announcement[];
  templates: MessageTemplate[];
  tickets: SupportTicket[];
  platform: PlatformSettings[];
}

export const defaultPlatform = (featured: string[] = []): PlatformSettings => ({
  id: 'platform',
  heroEyebrow: 'events this season',
  heroSubtitle: 'Discover and host memorable events — from intimate dinners to community celebrations.',
  featuredEventIds: featured,
  disabledCategories: [],
  policies: { requireOrganizerReview: true, maxCapacity: 1500, allowInviteOnly: true, reportAutoHide: 3, guestDataRetentionDays: 365 },
  integrations: [
    { id: 'email', name: 'Transactional email', description: 'Deliver invitations and RSVP links (simulated: demo inbox).', enabled: true },
    { id: 'calendar', name: 'Calendar files (.ics)', description: 'Let guests add events to their calendar.', enabled: true },
    { id: 'payments', name: 'Payments', description: 'Collect ticket fees at RSVP (not available in the demo).', enabled: false },
    { id: 'sso', name: 'Single sign-on for staff', description: 'Google / Microsoft sign-in for organizers (backend required).', enabled: false },
    { id: 'webhooks', name: 'Webhooks', description: 'Notify external systems when guests RSVP or check in.', enabled: false },
  ],
  updatedAt: new Date().toISOString(),
});

type V5 = { users: User[]; events: CampusEvent[]; registrations: Registration[]; invitations: Invitation[]; outbox: OutboxMessage[] } & Partial<V6Extras>;

export function toV6<T extends V5>(d: T): T & V6Extras {
  let firstAdmin = true;
  const users = d.users.map((u) => {
    if (u.role === 'admin' && !u.adminLevel) { const lvl = firstAdmin ? 'owner' : 'moderator'; firstAdmin = false; return { ...u, adminLevel: lvl } as User; }
    if (u.role === 'admin') firstAdmin = false;
    if (u.role === 'organizer' && !u.review) return { ...u, review: 'approved' } as User;
    return u;
  });
  const events = d.events.map((e) => (e.access ? e : { ...e, access: 'application' } as CampusEvent));
  const now = new Date().toISOString();
  return {
    ...d, users, events,
    tables: d.tables ?? [],
    reports: d.reports ?? [],
    announcements: d.announcements ?? [],
    templates: d.templates ?? DEFAULT_TEMPLATES.map((t) => ({ ...t, updatedAt: now })),
    tickets: d.tickets ?? [],
    platform: d.platform?.length ? d.platform : [defaultPlatform(events.filter((e) => e.featured).map((e) => e.id))],
  };
}

export function makeInvitation(e: CampusEvent, r: Registration, issuedAt: string, extra?: Partial<Invitation>) {
  const token = randomToken();
  const inv: Invitation = {
    id: `inv-${r.id}`, registrationId: r.id, eventId: e.id, guestId: r.userId, tokenHash: sha256HexSync(token),
    issuedAt, expiresAt: invitationExpiry(e, issuedAt), sendCount: 1, ...extra,
  };
  return { token, inv };
}

export function invitationMail(templates: MessageTemplate[], e: CampusEvent, g: User, r: Registration, token: string, inv: Invitation, venue?: string, kind: 'invitation' | 'reminder' | 'link_resent' = 'invitation'): Omit<OutboxMessage, 'id' | 'createdAt'> {
  const link = absLink(`/rsvp/${token}`);
  const { subject, body } = renderTemplate(templates, kind, {
    name: g.name.split(' ')[0], event: e.title, date: fmtDate(e.date, 'EEEE d MMMM'), time: fmtTime(e.startTime), venue: venue ?? 'the venue',
    organizer: e.organizerName, link, reference: r.reference, expires: fmtDate(inv.expiresAt.slice(0, 10), 'd MMM yyyy'),
  });
  return { kind, to: g.email, toName: g.name, guestId: g.id, eventId: e.id, registrationId: r.id, subject, body, link: `/rsvp/${token}` };
}
