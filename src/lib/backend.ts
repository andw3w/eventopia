import { z } from 'zod';
import type { CampusEvent, Invitation, Registration, User, Venue } from '@/types';
import { apiBaseUrl } from './api';

const envelopeSchema = z.object({ data: z.unknown() });
const errorSchema = z.object({ error: z.object({ message: z.string() }) });
const uuid = z.string().uuid();

export class BackendApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
    this.name = 'BackendApiError';
  }
}

export const backendGuestSchema = z.object({
  id: uuid,
  name: z.string(),
  email: z.string().email(),
});

export const backendRegistrationSchema = z.object({
  id: uuid,
  event_id: uuid,
  guest_id: uuid.optional(),
  user_id: uuid.optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  reference: z.string(),
  source: z.enum(['public', 'manual', 'seed', 'migrated']),
  answers: z.record(z.string()).optional(),
  needs: z.string().nullable().optional(),
  consent_at: z.string().nullable().optional(),
  registered_at: z.string(),
  decided_at: z.string().nullable().optional(),
  ticket_code: z.string(),
  tier: z.enum(['general', 'vip', 'speaker']),
  amount: z.coerce.number(),
  manual: z.boolean(),
  checked_in_at: z.string().nullable().optional(),
  check_in_method: z.enum(['camera', 'simulated', 'manual', 'code']).nullable().optional(),
  note: z.string().nullable().optional(),
  rsvp: z.enum(['invited', 'accepted', 'declined']).nullable().optional(),
  table_id: uuid.nullable().optional(),
});

export const backendInvitationSchema = z.object({
  id: uuid,
  registration_id: uuid,
  event_id: uuid,
  guest_id: uuid,
  issued_at: z.string(),
  expires_at: z.string(),
  opened_at: z.string().nullable().optional(),
  response: z.enum(['accepted', 'declined']).nullable().optional(),
  responded_at: z.string().nullable().optional(),
  revoked_at: z.string().nullable().optional(),
  send_count: z.number().int().positive(),
  migrated: z.boolean(),
  direct: z.boolean(),
  link: z.string().url().optional(),
});

export const backendInviteResultSchema = z.object({
  guest: backendGuestSchema,
  registration: backendRegistrationSchema,
  invitation: backendInvitationSchema,
  link: z.string().url(),
});

export function toLocalInvite(result: z.infer<typeof backendInviteResultSchema>) {
  const { guest: remoteGuest, registration: remoteRegistration, invitation: remoteInvitation } = result;
  const timestamp = new Date().toISOString();
  const guest: User = {
    id: remoteGuest.id,
    name: remoteGuest.name,
    email: remoteGuest.email,
    role: 'participant',
    department: 'Invited guest',
    status: 'active',
    joinedAt: timestamp,
    lastActiveAt: timestamp,
  };
  const registration: Registration = {
    id: remoteRegistration.id,
    eventId: remoteRegistration.event_id,
    userId: remoteRegistration.guest_id ?? remoteRegistration.user_id ?? '',
    status: remoteRegistration.status,
    reference: remoteRegistration.reference,
    source: remoteRegistration.source,
    answers: remoteRegistration.answers,
    needs: remoteRegistration.needs ?? undefined,
    consentAt: remoteRegistration.consent_at ?? undefined,
    registeredAt: remoteRegistration.registered_at,
    decidedAt: remoteRegistration.decided_at ?? undefined,
    ticketCode: remoteRegistration.ticket_code,
    tier: remoteRegistration.tier,
    amount: remoteRegistration.amount,
    manual: remoteRegistration.manual,
    checkedInAt: remoteRegistration.checked_in_at ?? undefined,
    checkInMethod: remoteRegistration.check_in_method ?? undefined,
    note: remoteRegistration.note ?? undefined,
    rsvp: remoteRegistration.rsvp ?? undefined,
    tableId: remoteRegistration.table_id ?? undefined,
  };
  const invitation: Invitation = {
    id: remoteInvitation.id,
    registrationId: remoteInvitation.registration_id,
    eventId: remoteInvitation.event_id,
    guestId: remoteInvitation.guest_id,
    tokenHash: null,
    issuedAt: remoteInvitation.issued_at,
    expiresAt: remoteInvitation.expires_at,
    openedAt: remoteInvitation.opened_at ?? undefined,
    response: remoteInvitation.response ?? undefined,
    respondedAt: remoteInvitation.responded_at ?? undefined,
    revokedAt: remoteInvitation.revoked_at ?? undefined,
    sendCount: remoteInvitation.send_count,
    migrated: remoteInvitation.migrated,
    direct: remoteInvitation.direct,
    delivery: 'email',
  };
  return { guest, registration, invitation };
}

export async function backendRequest<S extends z.ZodTypeAny>(
  path: string,
  responseSchema: S,
  options: RequestInit = {},
): Promise<z.output<S>> {
  const init = options;
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');

  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  // Call sites use `/api/...`. When the configured base already ends in `/api` (relative proxy),
  // drop the duplicate prefix so requests don't become `/api/api/...`.
  const suffix = apiBaseUrl === '/api' || apiBaseUrl.endsWith('/api')
    ? (path.startsWith('/api/') ? path.slice(4) : path === '/api' ? '' : path)
    : path;

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}${suffix}`, { ...init, headers, credentials: 'include' });
  } catch (error) {
    throw new Error(`Could not reach the Eventopia API at ${apiBaseUrl}: ${error instanceof Error ? error.message : 'network error'}`);
  }

  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(`The Eventopia API returned invalid JSON (${response.status}).`);
  }

  if (!response.ok) {
    const apiError = errorSchema.safeParse(payload);
    throw new BackendApiError(apiError.success ? apiError.data.error.message : `The Eventopia API returned an error (${response.status}).`, response.status);
  }

  const envelope = envelopeSchema.safeParse(payload);
  if (!envelope.success) throw new Error('The Eventopia API returned an invalid response.');
  const parsed = responseSchema.safeParse(envelope.data.data);
  if (!parsed.success) throw new Error('The Eventopia API returned data in an unexpected format.');
  return parsed.data;
}

export function toBackendVenue(venue: Omit<Venue, 'id'> | Venue) {
  return {
    name: venue.name,
    building: venue.building,
    location: venue.location,
    type: venue.type,
    capacity: venue.capacity,
    facilities: venue.facilities,
    description: venue.description,
    hourly_rate: venue.hourlyRate,
    status: venue.status,
    hue: venue.hue,
    partner: venue.partner ?? false,
    plan: venue.plan ?? null,
    seating: venue.seating ?? null,
    level: venue.level ?? null,
  };
}

export function toBackendEvent(
  event: Omit<CampusEvent, 'id' | 'createdAt' | 'updatedAt' | 'slug'> & { slug?: string },
) {
  return {
    title: event.title,
    description: event.description,
    category: event.category,
    poster: event.poster,
    date: event.date,
    start_time: event.startTime,
    end_time: event.endTime,
    venue_id: event.venueId,
    max_participants: event.maxParticipants,
    registration_deadline: event.registrationDeadline || null,
    requirements: event.requirements,
    slug: event.slug,
    invite_expiry_hours: event.inviteExpiryHours ?? 168,
    questions: event.questions ?? [],
    status: event.status,
    access: event.access ?? 'application',
    featured: event.featured ?? false,
    budget: event.budget,
    budget_plan: event.budgetPlan ?? {},
    days: event.days ?? 1,
    tags: event.tags ?? [],
    prices: event.prices ?? {},
    vip_seats: event.vipSeats ?? 0,
    tagline: event.tagline ?? null,
    organizer_id: event.organizerId,
    organizer_name: event.organizerName,
    organizer_contact: event.organizerContact,
  };
}
