/**
 * API-first data source for the public site.
 *
 * Every loader returns `null` when the API is unavailable (network failure, 5xx, unexpected payload).
 * Callers then fall back to the persisted local workspace, so the app still works offline / on a
 * projector with no backend. A 404 from the API is a real answer (event or application not found),
 * not a reason to read stale local data.
 *
 * Only aggregate counts cross this boundary — never guest names, emails or application answers.
 */
import { z } from 'zod';
import type { CampusEvent, Interest, Registration, Session, TicketTier, Venue } from '@/types';
import { BackendApiError, backendRequest } from '@/lib/backend';
import { statusOf, type PublicStatus, type StatusView } from '@/lib/publicEvents';
import { normalizeEventCategory } from '@/lib/eventCategories';

/* ------------------------------------------------------------------ row schemas */

const statsSchema = z.object({
  taken: z.number().default(0),
  vip_taken: z.number().default(0),
  attended: z.number().default(0),
});

export const venueRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  building: z.string().default(''),
  location: z.string().default(''),
  type: z.string().default('Hall'),
  capacity: z.coerce.number().default(0),
  facilities: z.array(z.string()).default([]),
  description: z.string().default(''),
  hourly_rate: z.coerce.number().default(0),
  status: z.enum(['available', 'maintenance']).default('available'),
  hue: z.coerce.number().default(0),
  partner: z.boolean().default(false),
  plan: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable().default(null),
  seating: z.string().nullable().default(null),
  level: z.string().nullable().default(null),
}).passthrough();

export const sessionRowSchema = z.object({
  id: z.string(),
  event_id: z.string().default(''),
  venue_id: z.string().default(''),
  title: z.string(),
  track: z.string().default('Main'),
  date: z.string(),
  start_time: z.string(),
  end_time: z.string(),
  speaker: z.string().default(''),
  speaker_role: z.string().nullable().default(null),
  description: z.string().default(''),
  capacity: z.coerce.number().default(0),
  attended: z.coerce.number().default(0),
  kind: z.enum(['keynote', 'talk', 'panel', 'workshop', 'break', 'performance', 'dining']).default('talk'),
}).passthrough();

export const eventRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().default(''),
  category: z.string(),
  poster: z.string().nullable().default(null),
  date: z.string(),
  start_time: z.string(),
  end_time: z.string(),
  venue_id: z.string().default(''),
  organizer_id: z.string().default(''),
  organizer_name: z.string().default('Aurelia House'),
  organizer_contact: z.string().default(''),
  max_participants: z.coerce.number().default(0),
  registration_deadline: z.string().nullable().default(null),
  requirements: z.array(z.string()).default([]),
  slug: z.string(),
  invite_expiry_hours: z.coerce.number().default(168),
  questions: z.array(z.string()).default([]),
  status: z.enum(['draft', 'published', 'cancelled']),
  access: z.enum(['application', 'invite']).default('application'),
  featured: z.boolean().default(false),
  budget: z.coerce.number().default(0),
  budget_plan: z.record(z.coerce.number()).default({}),
  days: z.coerce.number().default(1),
  tags: z.array(z.string()).default([]),
  prices: z.record(z.coerce.number()).default({}),
  vip_seats: z.coerce.number().default(0),
  tagline: z.string().nullable().default(null),
  created_at: z.string().default(''),
  updated_at: z.string().default(''),
  stats: statsSchema.optional(),
  venue: venueRowSchema.nullable().optional(),
  sessions: z.array(sessionRowSchema).optional(),
}).passthrough();

type EventRow = z.infer<typeof eventRowSchema>;
type VenueRow = z.infer<typeof venueRowSchema>;
type SessionRow = z.infer<typeof sessionRowSchema>;
type Stats = z.infer<typeof statsSchema>;

export type PublicStats = Stats;

/* ---------------------------------------------------------------------- mappers */

export function toCampusEvent(row: EventRow): CampusEvent {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: normalizeEventCategory(row.category),
    poster: row.poster,
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    venueId: row.venue_id,
    organizerId: row.organizer_id,
    organizerName: row.organizer_name,
    organizerContact: row.organizer_contact,
    maxParticipants: row.max_participants,
    registrationDeadline: row.registration_deadline ?? '',
    requirements: row.requirements,
    slug: row.slug,
    inviteExpiryHours: row.invite_expiry_hours,
    questions: row.questions,
    status: row.status,
    access: row.access,
    featured: row.featured,
    budget: row.budget,
    budgetPlan: row.budget_plan,
    days: row.days,
    tags: row.tags as Interest[],
    prices: row.prices as Partial<Record<TicketTier, number>>,
    vipSeats: row.vip_seats,
    tagline: row.tagline ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toVenue(row: VenueRow): Venue {
  return {
    id: row.id,
    name: row.name,
    building: row.building,
    location: row.location,
    type: row.type as Venue['type'],
    capacity: row.capacity,
    facilities: row.facilities,
    description: row.description,
    hourlyRate: row.hourly_rate,
    status: row.status,
    hue: row.hue,
    partner: row.partner,
    plan: row.plan ?? undefined,
    seating: (row.seating as Venue['seating']) ?? undefined,
    level: row.level ?? undefined,
  };
}

export function toSession(row: SessionRow, eventId: string): Session {
  return {
    id: row.id,
    eventId: row.event_id || eventId,
    venueId: row.venue_id,
    title: row.title,
    track: row.track,
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    speaker: row.speaker,
    speakerRole: row.speaker_role ?? undefined,
    description: row.description,
    capacity: row.capacity,
    attended: row.attended,
    kind: row.kind,
  };
}

/**
 * The public API exposes counts, not applicant rows. The existing stat helpers accept a registration
 * array, so we build the smallest array that produces the same aggregate numbers. These placeholders
 * live only inside pure calculations — never in the UI or in structured data.
 */
export function statsAsRegistrations(eventId: string, stats: Stats): Registration[] {
  const taken = Math.max(0, stats.taken);
  const attended = Math.min(Math.max(0, stats.attended), taken);
  const vipTaken = Math.min(Math.max(0, stats.vip_taken), taken);
  const vipAttended = Math.min(attended, vipTaken);
  const out: Registration[] = [];

  for (let i = 0; i < taken; i += 1) {
    const vip = i < vipTaken;
    const checkedIn = vip
      ? i < vipAttended
      : i - vipTaken < attended - vipAttended;
    out.push({
      id: `${eventId}:public:${i}`,
      eventId,
      userId: `${eventId}:guest:${i}`,
      status: checkedIn ? 'approved' : 'pending',
      reference: '',
      registeredAt: '',
      ticketCode: '',
      tier: vip ? 'vip' : 'general',
      checkedInAt: checkedIn ? '1970-01-01T00:00:00.000Z' : undefined,
    });
  }
  return out;
}

export interface PublicSnapshot {
  events: CampusEvent[];
  venues: Venue[];
  registrations: Registration[];
  sessions: Session[];
}

export interface PublicEventSnapshot extends PublicSnapshot {
  event?: CampusEvent;
}

/* ---------------------------------------------------------------------- helpers */

function unavailable(error: unknown): null {
  if (import.meta.env.DEV) {
    console.warn('[publicApi] API unavailable, using local workspace data.', error);
  }
  return null;
}

function buildSnapshot(rows: EventRow[]): PublicSnapshot {
  const venues = new Map<string, Venue>();
  const registrations: Registration[] = [];
  const sessions: Session[] = [];
  const events = rows.map((row) => {
    if (row.venue) venues.set(row.venue.id, toVenue(row.venue));
    if (row.stats) registrations.push(...statsAsRegistrations(row.id, row.stats));
    if (row.sessions) sessions.push(...row.sessions.map((s) => toSession(s, row.id)));
    return toCampusEvent(row);
  });
  return { events, venues: [...venues.values()], registrations, sessions };
}

/* ---------------------------------------------------------------------- loaders */

const catalogueSchema = z.object({
  items: z.array(eventRowSchema),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});

/** Published catalogue (aggregates + venue summaries). `null` = API unavailable. */
export async function loadCatalogue(): Promise<PublicSnapshot | null> {
  try {
    const res = await backendRequest('/api/public/events?limit=100', catalogueSchema);
    return buildSnapshot(res.items);
  } catch (error) {
    return unavailable(error);
  }
}

/** One published event + venue + agenda. `null` = API unavailable; `event` undefined = no such slug. */
export async function loadEvent(slug: string): Promise<PublicEventSnapshot | null> {
  try {
    const [row, catalogue] = await Promise.all([
      backendRequest(`/api/public/events/${encodeURIComponent(slug)}`, eventRowSchema),
      loadCatalogue(),
    ]);
    return {
      events: catalogue?.events ?? [],
      venues: mergeVenues(catalogue?.venues ?? [], row.venue ? [toVenue(row.venue)] : []),
      registrations: catalogue?.registrations ?? (row.stats ? statsAsRegistrations(row.id, row.stats) : []),
      sessions: row.sessions ? row.sessions.map((s) => toSession(s, row.id)) : [],
      event: toCampusEvent(row),
    };
  } catch (error) {
    if (error instanceof BackendApiError && error.status === 404) {
      const catalogue = await loadCatalogue();
      return {
        events: catalogue?.events ?? [],
        venues: catalogue?.venues ?? [],
        registrations: catalogue?.registrations ?? [],
        sessions: [],
        event: undefined,
      };
    }
    return unavailable(error);
  }
}

function mergeVenues(...lists: Venue[][]): Venue[] {
  const map = new Map<string, Venue>();
  lists.flat().forEach((v) => map.set(v.id, v));
  return [...map.values()];
}

/* -------------------------------------------------------------- status + withdraw */

const remoteStatusSchema = z.object({
  registration_id: z.string(),
  reference: z.string(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  rsvp: z.enum(['invited', 'accepted', 'declined']).nullable(),
  tier: z.enum(['general', 'vip', 'speaker']).default('general'),
  registered_at: z.string(),
  decided_at: z.string().nullable(),
  checked_in_at: z.string().nullable(),
  guest_first_name: z.string(),
  ticket_code: z.string().nullable(),
  event: z.object({
    id: z.string(),
    title: z.string(),
    slug: z.string(),
    date: z.string(),
    start_time: z.string(),
    end_time: z.string(),
    status: z.enum(['draft', 'published', 'cancelled']),
    venue_id: z.string().default(''),
    venue: z.object({ name: z.string() }).nullable().optional(),
  }),
  invitation: z.object({
    issued_at: z.string(),
    expires_at: z.string(),
    responded_at: z.string().nullable(),
    response: z.enum(['accepted', 'declined']).nullable(),
    revoked_at: z.string().nullable(),
  }).nullable(),
});

export interface RemoteStatus {
  view: StatusView;
  event: Pick<CampusEvent, 'id' | 'title' | 'slug' | 'date' | 'startTime' | 'endTime' | 'status' | 'venueId'>;
  venueName?: string;
}

export type StatusLookup = { found: true; data: RemoteStatus } | { found: false } | null;

export async function loadStatus(reference: string, email: string): Promise<StatusLookup> {
  const path = `/api/public/status/${encodeURIComponent(reference)}?email=${encodeURIComponent(email)}`;
  try {
    const data = await backendRequest(path, remoteStatusSchema);
    const invitation = data.invitation
      ? {
          id: data.registration_id,
          registrationId: data.registration_id,
          eventId: data.event.id,
          guestId: '',
          tokenHash: null,
          issuedAt: data.invitation.issued_at,
          expiresAt: data.invitation.expires_at,
          respondedAt: data.invitation.responded_at ?? undefined,
          response: data.invitation.response ?? undefined,
          revokedAt: data.invitation.revoked_at ?? undefined,
          sendCount: 1,
        }
      : undefined;
    const reg: Registration = {
      id: data.registration_id,
      eventId: data.event.id,
      userId: '',
      status: data.status,
      reference: data.reference,
      registeredAt: data.registered_at,
      decidedAt: data.decided_at ?? undefined,
      checkedInAt: data.checked_in_at ?? undefined,
      ticketCode: data.ticket_code ?? '',
      tier: data.tier,
      rsvp: data.rsvp ?? undefined,
    };
    const status: PublicStatus = statusOf(reg, invitation);
    const view: StatusView = {
      reference: data.reference,
      status,
      eventId: data.event.id,
      firstName: data.guest_first_name,
      tier: data.tier,
      submittedAt: data.registered_at,
      decidedAt: data.decided_at ?? undefined,
      checkedInAt: data.checked_in_at ?? undefined,
      registrationId: data.registration_id,
      invitation: invitation
        ? {
            issuedAt: invitation.issuedAt,
            expiresAt: invitation.expiresAt,
            respondedAt: invitation.respondedAt,
            response: invitation.response,
            revokedAt: invitation.revokedAt,
          }
        : undefined,
    };
    return {
      found: true,
      data: {
        view,
        event: {
          id: data.event.id,
          title: data.event.title,
          slug: data.event.slug,
          date: data.event.date,
          startTime: data.event.start_time,
          endTime: data.event.end_time,
          status: data.event.status,
          venueId: data.event.venue_id,
        },
        venueName: data.event.venue?.name,
      },
    };
  } catch (error) {
    if (error instanceof BackendApiError && error.status === 404) return { found: false };
    return unavailable(error);
  }
}

/** Returns `null` when the API is unavailable so the caller can use the local action. */
export async function withdrawApplication(reference: string, email: string): Promise<boolean | null> {
  try {
    await backendRequest(
      `/api/public/status/${encodeURIComponent(reference)}/withdraw`,
      z.object({ reference: z.string(), status: z.string() }),
      { method: 'POST', body: JSON.stringify({ email }) },
    );
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status === 404) return null; // no server record — try local
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}
