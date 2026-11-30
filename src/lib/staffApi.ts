/**
 * API-first data source for staff tools (applications, attendance, scanner, schedule).
 * As on the public site, every loader returns `null` when the API is unavailable so callers can
 * keep using their persisted local workspace. Mutations do the same: `null` means "try locally".
 */
import { z } from 'zod';
import type { Registration, Reservation, Session, TicketTier, User, Venue } from '@/types';
import type { ScanResult } from '@/store/data';
import { BackendApiError, backendRequest } from '@/lib/backend';
import { eventRowSchema, sessionRowSchema, venueRowSchema, toCampusEvent, toSession, toVenue } from '@/lib/publicApi';

const registrationSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  guest_id: z.string().optional(),
  user_id: z.string().optional(),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  reference: z.string(),
  source: z.string().default('public'),
  answers: z.record(z.string()).default({}),
  needs: z.string().nullable().default(null),
  consent_at: z.string().nullable().default(null),
  registered_at: z.string(),
  decided_at: z.string().nullable().default(null),
  ticket_code: z.string(),
  tier: z.enum(['general', 'vip', 'speaker']).default('general'),
  amount: z.coerce.number().default(0),
  manual: z.boolean().default(false),
  checked_in_at: z.string().nullable().default(null),
  check_in_method: z.enum(['camera', 'simulated', 'manual', 'code']).nullable().default(null),
  note: z.string().nullable().default(null),
  rsvp: z.enum(['invited', 'accepted', 'declined']).nullable().default(null),
  table_id: z.string().nullable().default(null),
  guest: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    department: z.string().default(''),
    job_title: z.string().nullable().default(null),
    phone: z.string().nullable().default(null),
    avatar: z.string().nullable().default(null),
    status: z.string().default('active'),
  }).nullable().optional(),
  table: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
}).passthrough();

const listSchema = z.object({
  items: z.array(registrationSchema),
  total: z.number(),
});

export interface RegistrationSnapshot {
  registrations: Registration[];
  users: User[];
}

type RegistrationRow = z.infer<typeof registrationSchema>;

function toRegistration(row: RegistrationRow): Registration {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.guest_id ?? row.user_id ?? '',
    status: row.status,
    reference: row.reference,
    source: (row.source as Registration['source']) ?? 'public',
    answers: row.answers,
    needs: row.needs ?? undefined,
    consentAt: row.consent_at ?? undefined,
    registeredAt: row.registered_at,
    decidedAt: row.decided_at ?? undefined,
    ticketCode: row.ticket_code,
    tier: row.tier,
    amount: row.amount,
    manual: row.manual,
    checkedInAt: row.checked_in_at ?? undefined,
    checkInMethod: row.check_in_method ?? undefined,
    note: row.note ?? undefined,
    rsvp: row.rsvp ?? undefined,
    tableId: row.table_id ?? undefined,
  };
}

function toUser(row: NonNullable<RegistrationRow['guest']>): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: 'participant',
    department: row.department,
    jobTitle: row.job_title ?? undefined,
    phone: row.phone ?? undefined,
    avatar: row.avatar,
    status: row.status === 'suspended' ? 'suspended' : 'active',
    joinedAt: '',
    lastActiveAt: '',
  };
}

function snapshot(rows: RegistrationRow[]): RegistrationSnapshot {
  const users = new Map<string, User>();
  rows.forEach((row) => { if (row.guest) users.set(row.guest.id, toUser(row.guest)); });
  return { registrations: rows.map(toRegistration), users: [...users.values()] };
}

function unavailable(error: unknown): null {
  if (import.meta.env.DEV) console.warn('[staffApi] API unavailable, using local workspace.', error);
  return null;
}

/* -------------------------------------------------------------------- loaders */

export async function loadRegistrations(eventId: string, status?: Registration['status']): Promise<RegistrationSnapshot | null> {
  try {
    const query = new URLSearchParams({ limit: '200' });
    if (status) query.set('status', status);
    const data = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/registrations?${query}`, listSchema);
    return snapshot(data.items);
  } catch (error) {
    return unavailable(error);
  }
}

export async function loadMyEvents() {
  try {
    const schema = z.object({ items: z.array(eventRowSchema), total: z.number() });
    const data = await backendRequest('/api/events?limit=100', schema);
    return data.items.map(toCampusEvent);
  } catch (error) {
    return unavailable(error);
  }
}

const reservationSchema = z.object({
  id: z.string(),
  venue_id: z.string(),
  event_id: z.string().nullable().optional(),
  requested_by: z.string(),
  title: z.string(),
  date: z.string(),
  start_time: z.string(),
  end_time: z.string(),
  attendees: z.coerce.number().default(0),
  notes: z.string().nullable().default(null),
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']),
  created_at: z.string().default(''),
}).passthrough();

/** Venues + the caller's reservations (admin sees all), both from Supabase. */
export async function loadVenues(): Promise<{ venues: Venue[]; reservations: Reservation[] } | null> {
  try {
    const [rows, resRows] = await Promise.all([
      backendRequest('/api/venues', z.array(venueRowSchema)),
      backendRequest('/api/venues/reservations/list', z.array(reservationSchema)),
    ]);
    return {
      venues: rows.map(toVenue),
      reservations: resRows.map((r) => ({
        id: r.id,
        venueId: r.venue_id,
        eventId: r.event_id ?? undefined,
        requestedBy: r.requested_by,
        title: r.title,
        date: r.date,
        startTime: r.start_time,
        endTime: r.end_time,
        attendees: r.attendees,
        notes: r.notes ?? undefined,
        status: r.status,
        createdAt: r.created_at,
      })),
    };
  } catch (error) {
    return unavailable(error);
  }
}

export async function loadSessions(eventId: string): Promise<Session[] | null> {
  try {
    const rows = await backendRequest(`/api/events/${encodeURIComponent(eventId)}/sessions`, z.array(sessionRowSchema));
    return rows.map((row) => toSession(row, eventId));
  } catch (error) {
    return unavailable(error);
  }
}

/* --------------------------------------------------------------------- schedule */

export async function saveSession(eventId: string, input: {
  id?: string; title: string; track: string; venueId: string; date: string;
  startTime: string; endTime: string; speaker: string; speakerRole?: string;
  description: string; capacity: number; kind?: Session['kind'];
}): Promise<string | null> {
  const body = {
    title: input.title,
    track: input.track,
    venue_id: input.venueId,
    date: input.date,
    start_time: input.startTime,
    end_time: input.endTime,
    speaker: input.speaker,
    speaker_role: input.speakerRole ?? null,
    description: input.description,
    capacity: input.capacity,
    kind: input.kind ?? 'talk',
  };
  try {
    const path = input.id
      ? `/api/events/sessions/${input.id}`
      : `/api/events/${encodeURIComponent(eventId)}/sessions`;
    const row = await backendRequest(path, sessionRowSchema, {
      method: input.id ? 'PATCH' : 'POST',
      body: JSON.stringify(body),
    });
    return row.id;
  } catch (error) {
    return unavailable(error);
  }
}

export async function deleteSession(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/events/sessions/${id}`, z.object({ deleted: z.boolean() }), { method: 'DELETE' });
    return true;
  } catch (error) {
    return unavailable(error);
  }
}

/* ------------------------------------------------------------------- mutations */

/** `null` = API unavailable; `false` = the API rejected the action (caller should not retry locally). */
export async function decideRegistration(id: string, status: 'approved' | 'rejected'): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/decision`, registrationSchema, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

/** Approval is invitation on the backend too: issue the private RSVP link after the decision. */
export async function issueInvitation(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/invitation`, z.object({ link: z.string() }), {
      method: 'POST',
      body: JSON.stringify({ kind: 'invitation' }),
    });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

export async function bulkDecide(ids: string[], status: 'approved' | 'rejected'): Promise<number | null> {
  try {
    const result = await backendRequest('/api/registrations/bulk-decision', z.object({ updated: z.number(), failed: z.array(z.unknown()) }), {
      method: 'POST',
      body: JSON.stringify({ ids, status }),
    });
    return result.updated;
  } catch (error) {
    return unavailable(error);
  }
}

export async function cancelRegistration(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/cancel`, registrationSchema, { method: 'POST' });
    return true;
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

export async function manualRegister(eventId: string, input: { name?: string; email?: string; department?: string; tier?: TicketTier; userId?: string }): Promise<Registration | null | false> {
  try {
    const row = await backendRequest(`/api/events/${eventId}/registrations`, registrationSchema, {
      method: 'POST',
      body: JSON.stringify({
        guest_id: input.userId || undefined,
        name: input.name || undefined,
        email: input.email || undefined,
        department: input.department || undefined,
        tier: input.tier ?? 'general',
      }),
    });
    return toRegistration(row);
  } catch (error) {
    if (error instanceof BackendApiError && error.status >= 400 && error.status < 500) return false;
    return unavailable(error);
  }
}

/* -------------------------------------------------------------------- check-in */

const scanSchema = z.object({
  status: z.enum(['success', 'duplicate', 'not-approved', 'not-confirmed', 'wrong-event', 'invalid']),
  message: z.string().optional(),
  registration: registrationSchema.optional(),
  guest: z.object({
    id: z.string(), name: z.string(), department: z.string().nullable().optional(), job_title: z.string().nullable().optional(), avatar: z.string().nullable().optional(),
  }).nullable().optional(),
  event: z.object({ id: z.string(), title: z.string(), slug: z.string(), date: z.string() }).nullable().optional(),
});

function toScanResult(data: z.infer<typeof scanSchema>): ScanResult {
  if (data.status === 'invalid' || !data.registration) {
    return { status: 'invalid', message: data.message ?? 'This QR code is not a recognized Eventopia ticket.' };
  }
  const reg = toRegistration(data.registration);
  const user: User | undefined = data.guest ? {
    id: data.guest.id,
    name: data.guest.name,
    email: '',
    role: 'participant',
    department: data.guest.department ?? '',
    jobTitle: data.guest.job_title ?? undefined,
    avatar: data.guest.avatar,
    status: 'active',
    joinedAt: '',
    lastActiveAt: '',
  } : undefined;
  // The scanner only renders the title from this event summary; the rest of the CampusEvent shape
  // is irrelevant for a scan result, so keep it as a narrow view.
  const event = data.event ? { ...data.event, startTime: '', endTime: '' } : undefined;
  return { status: data.status, registration: reg, user, event } as ScanResult;
}

export async function checkIn(id: string, method: Registration['checkInMethod']): Promise<ScanResult | null> {
  try {
    const data = await backendRequest(`/api/registrations/${id}/check-in`, scanSchema, {
      method: 'POST',
      body: JSON.stringify({ method }),
    });
    return toScanResult(data);
  } catch (error) {
    return unavailable(error);
  }
}

export async function undoCheckIn(id: string): Promise<boolean | null> {
  try {
    await backendRequest(`/api/registrations/${id}/undo-check-in`, z.object({ undone: z.boolean() }), { method: 'POST' });
    return true;
  } catch (error) {
    return unavailable(error);
  }
}

export async function scanTicket(payload: string, eventId: string | null, method: Registration['checkInMethod']): Promise<ScanResult | null> {
  try {
    const data = await backendRequest('/api/check-in/scan', scanSchema, {
      method: 'POST',
      body: JSON.stringify({ payload, event_id: eventId, method }),
    });
    return toScanResult(data);
  } catch (error) {
    return unavailable(error);
  }
}
